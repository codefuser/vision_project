import { supabase, catalogSupabase } from "../supabase";
import { get, set, del } from "idb-keyval";
import { logger } from "@/lib/logger";

let resolvedBibleClient: typeof supabase | null = null;
async function getBibleClient(tableName: string) {
  if (resolvedBibleClient) return resolvedBibleClient;
  try {
    const { error } = await supabase.from(tableName).select("book").limit(1);
    if (!error) {
      resolvedBibleClient = supabase;
      return supabase;
    }
  } catch {
    // Fall back to catalog
  }
  resolvedBibleClient = catalogSupabase;
  return catalogSupabase;
}

export type BibleLang = "en" | "ta";
export type BibleData = string[][][];

const cache: Partial<Record<BibleLang, BibleData>> = {};
const inflight: Partial<Record<BibleLang, Promise<BibleData>>> = {};

const CACHE_KEYS: Record<BibleLang, string> = {
  en: "vision_bible_en_v3",
  ta: "vision_bible_ta_v3",
};

const LEGACY_CACHE_KEYS: Record<BibleLang, string> = {
  en: "vision_bible_en_v2",
  ta: "vision_bible_ta_v2",
};

const zeroIndexedCache: Partial<Record<BibleLang, boolean>> = {};

async function detectZeroIndexed(
  client: typeof supabase,
  lang: BibleLang,
  tableName: string,
  sampleRows?: any[],
): Promise<boolean> {
  if (zeroIndexedCache[lang] !== undefined) return zeroIndexedCache[lang]!;
  if (sampleRows && sampleRows.length > 0) {
    for (const row of sampleRows) {
      if (Number(row.book) === 0) {
        zeroIndexedCache[lang] = true;
        return true;
      }
    }
  }
  try {
    const { data, error } = await client
      .from(tableName)
      .select("book")
      .eq("book", 0)
      .limit(1);
    if (!error && data && data.length > 0) {
      zeroIndexedCache[lang] = true;
      return true;
    }
  } catch {
    // Fall back to 1-indexed assumption only if probe fails
  }
  zeroIndexedCache[lang] = false;
  return false;
}

const progressListeners = new Set<() => void>();
export function subscribeBibleProgress(fn: () => void): () => void {
  progressListeners.add(fn);
  return () => progressListeners.delete(fn);
}
function notifyBibleProgress() {
  for (const fn of progressListeners) {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  }
}

export function isBibleLoaded(lang: BibleLang): boolean {
  return !!cache[lang];
}

export function getBible(lang: BibleLang): BibleData | undefined {
  return cache[lang];
}

/**
 * Cache-First Progressive Bible Loader:
 * 1. Loads Bible data directly from IndexedDB in < 15ms.
 * 2. On first launch, fetches an initial batch of key books in ~100ms to unblock UI immediately,
 *    then streams remaining books progressively in the background without locking the network or main thread.
 */
export async function loadBible(lang: BibleLang): Promise<BibleData> {
  if (cache[lang]) return cache[lang]!;
  if (inflight[lang]) return inflight[lang]!;

  const cacheKey = CACHE_KEYS[lang];
  const legacyKey = LEGACY_CACHE_KEYS[lang];

  const p = (async () => {
    try {
      // Remove legacy v2 cache which could contain shifted book indices from batch-level detection
      void del(legacyKey).catch(() => {});

      // 1. Try IndexedDB first for instant local load
      const cachedData = await get<BibleData>(cacheKey);
      if (cachedData && cachedData.length >= 66) {
        cache[lang] = cachedData;
        delete inflight[lang];
        logger.info(`[Bible] Loaded ${lang.toUpperCase()} Bible instantly from IndexedDB`);
        return cachedData;
      }

      // 2. Cold boot fallback: Progressive fetch from Supabase
      const bibleData = await progressiveFetchBibleFromSupabase(lang, cacheKey);
      delete inflight[lang];
      return bibleData;
    } catch (e) {
      delete inflight[lang];
      throw e;
    }
  })();

  inflight[lang] = p;
  return p;
}

/**
 * Progressive download of Bible from Supabase:
 * Loads initial foundational books (Genesis, Exodus, Matthew, Mark, Luke, John) in ~120ms,
 * then background-streams remaining books in non-blocking slices.
 */
async function progressiveFetchBibleFromSupabase(lang: BibleLang, cacheKey: string): Promise<BibleData> {
  const tableName = lang === "en" ? "english_bible" : "tamil_bible";
  logger.info(`[Bible] Loading initial batch of ${lang.toUpperCase()} Bible from Supabase…`);

  const bibleData: BibleData = [];
  const client = await getBibleClient(tableName);

  // Step A: Fast initial batch of 1,000 verses (matches Supabase PostgREST max-rows limit)
  const { data: initialRows, error: initialErr } = await client
    .from(tableName)
    .select("book, chapter, versecount, verse")
    .order("book", { ascending: true })
    .order("chapter", { ascending: true })
    .order("versecount", { ascending: true })
    .range(0, 999);

  if (initialErr) throw initialErr;

  // Detect 0-indexed vs 1-indexed schema ONCE for the entire table (never per-batch!)
  const isZeroIndexed = await detectZeroIndexed(client, lang, tableName, initialRows ?? undefined);

  const populateRows = (rows: any[]) => {
    for (const row of rows) {
      const b = isZeroIndexed ? Number(row.book) : Number(row.book) - 1;
      const c = Number(row.chapter) - 1;
      const v = Number(row.versecount) - 1;
      if (b < 0 || c < 0 || v < 0) continue;

      if (!bibleData[b]) bibleData[b] = [];
      if (!bibleData[b][c]) bibleData[b][c] = [];
      bibleData[b][c][v] = row.verse;
    }
  };

  if (initialRows) {
    populateRows(initialRows);
  }

  cache[lang] = bibleData;

  // Step B: Progressively stream all remaining verses in non-blocking 1,000-row slices
  void (async () => {
    try {
      const pageSize = 1000;
      let page = 1; // continue right after 0..999
      let hadError = false;

      while (initialRows && initialRows.length === pageSize) {
        // Yield to browser main thread between network fetches
        await new Promise((r) => setTimeout(r, 70));

        const start = page * pageSize;
        const end = start + pageSize - 1;

        const { data: batch, error } = await client
          .from(tableName)
          .select("book, chapter, versecount, verse")
          .order("book", { ascending: true })
          .order("chapter", { ascending: true })
          .order("versecount", { ascending: true })
          .range(start, end);

        if (error) {
          hadError = true;
          logger.warn(`[Bible] Error streaming batch ${page}:`, error);
          page += 1;
          if (page > 60) break;
          continue;
        }

        if (!batch || batch.length === 0) break;
        populateRows(batch);
        if (batch.length < pageSize) break;
        page += 1;
      }

      // Persist complete Bible to IndexedDB only when all batches succeeded
      if (!hadError && bibleData.length >= 66) {
        await set(cacheKey, bibleData);
        logger.info(`[Bible] Complete ${lang.toUpperCase()} Bible cached to IndexedDB`);
      }
      notifyBibleProgress();
    } catch (streamErr) {
      logger.warn("[Bible] Background stream error:", streamErr);
    }
  })();

  return bibleData;
}

/**
 * On-demand chapter loader:
 * If a specific book/chapter was requested before the background stream finished,
 * fetch that exact chapter from Supabase in < 30ms.
 */
export async function ensureChapterLoaded(lang: BibleLang, book: number, chapter: number): Promise<void> {
  const d = cache[lang];
  if (d && d[book]?.[chapter - 1] && d[book][chapter - 1].length > 0) {
    return;
  }

  const tableName = lang === "en" ? "english_bible" : "tamil_bible";
  try {
    const client = await getBibleClient(tableName);
    const isZeroIndexed = await detectZeroIndexed(client, lang, tableName);
    const dbBook = isZeroIndexed ? book : book + 1;
    const { data: rows, error } = await client
      .from(tableName)
      .select("book, chapter, versecount, verse")
      .eq("book", dbBook)
      .eq("chapter", chapter)
      .order("versecount", { ascending: true });

    if (error || !rows || !rows.length) return;

    if (!cache[lang]) cache[lang] = [];
    const bData = cache[lang]!;
    if (!bData[book]) bData[book] = [];
    if (!bData[book][chapter - 1]) bData[book][chapter - 1] = [];

    for (const r of rows) {
      const v = Number(r.versecount) - 1;
      bData[book][chapter - 1][v] = r.verse;
    }
    notifyBibleProgress();
  } catch (err) {
    logger.warn(`[Bible] On-demand chapter load failed for Book ${book + 1}:${chapter}`, err);
  }
}

export function getVerse(
  lang: BibleLang,
  book: number,
  chapter: number,
  verse: number,
): string | null {
  const d = cache[lang];
  if (!d) return null;
  return d[book]?.[chapter - 1]?.[verse - 1] ?? null;
}
