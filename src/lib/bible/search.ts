import { BIBLE_BOOKS, type BibleBookMeta } from "./books";
import type { BibleData, BibleLang } from "./loader";
import { TANGLISH_MAP, normalizeUnicodeNFC } from "./tanglish-map";

export { TANGLISH_MAP, normalizeUnicodeNFC };

export interface VerseHit {
  book: number;
  bookName: string;
  bookNameLocal: string;
  chapter: number;
  verse: number;
  text: string;
  score: number;
  /** Tokens that matched (for in-card highlighting). */
  matched?: string[];
  /** Which language dataset triggered the match. */
  matchedLang?: "en" | "ta" | "both";
}

export interface BibleSearchOptions {
  testament?: "OT" | "NT";
  /** 0-based inclusive book index. */
  fromBook?: number;
  /** 0-based inclusive book index. */
  toBook?: number;
}

export interface BibleSearchResponse {
  hits: VerseHit[];
  totalMatches: number;
  otCount: number;
  ntCount: number;
  searchMs: number;
}

export interface ParsedRef {
  book: BibleBookMeta;
  chapter?: number;
  verse?: number;
  verseEnd?: number;
}

/* ───────── Tanglish + Tamil normalization (Phase 4) ───────── */

/**
 * Collapse common Tanglish spelling variants so "yesu", "yesuvae",
 * "yessu", "yasu", "esu" all reduce to a stable stem ("esu") that we
 * also generate for the reference word "yesu". Aggressive but stable.
 */
export function normalizeTanglish(s: string): string {
  let t = s.toLowerCase();
  t = t
    .replace(/aa+/g, "a")
    .replace(/ee+/g, "e")
    .replace(/oo+/g, "u")
    .replace(/uu+/g, "u")
    .replace(/ii+/g, "i")
    .replace(/dh/g, "d")
    .replace(/th/g, "t")
    .replace(/zh/g, "l")
    .replace(/sh/g, "s")
    .replace(/ph/g, "f")
    .replace(/v([aeiou])/g, "$1") // y'v'esu → yesu
    .replace(/([bcdfghjklmnpqrstvwxyz])\1+/g, "$1")
    .replace(/(ae|ai|ay)$/g, "")
    .replace(/[^a-z\s]/g, "")
    .replace(/^y/, "") // yesu → esu, yovan → ovan (helps cross-spell)
    .trim();
  return t;
}

/** Strip Tamil vowel signs + virama so different transliterations collapse. */
export function normalizeTamil(s: string): string {
  return s
    .replace(/[\u0BBE-\u0BD7]/g, "") // vowel signs / au-length / virama
    .replace(/\s+/g, " ")
    .trim();
}

/** Mixed normalizer: returns BOTH romanization and tamil-only variants. */
export function normalizeForSearch(s: string): string {
  if (/[\u0B80-\u0BFF]/.test(s)) return normalizeTamil(s);
  return normalizeTanglish(s);
}

/* ───────── Reference parser (unchanged behavior + alias-fuzz) ───────── */

export function parseReference(input: string): ParsedRef | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const tailMatch = lower.match(
    /^(.*?)(?:[\s:]*?)(\d+)(?:\s*[:.\s-]\s*(\d+))?(?:\s*-\s*(\d+))?\s*$/,
  );
  let bookToken = lower;
  let chapter: number | undefined;
  let verse: number | undefined;
  let verseEnd: number | undefined;
  if (tailMatch && tailMatch[1].trim().length > 0) {
    bookToken = tailMatch[1].trim();
    chapter = Number(tailMatch[2]);
    verse = tailMatch[3] ? Number(tailMatch[3]) : undefined;
    verseEnd = tailMatch[4] ? Number(tailMatch[4]) : undefined;
  }
  if (chapter == null) {
    const glued = bookToken.match(/^([\p{L}\s]+?)(\d+)(?:[:.\s-](\d+))?(?:-(\d+))?$/u);
    if (glued) {
      bookToken = glued[1].trim();
      chapter = Number(glued[2]);
      verse = glued[3] ? Number(glued[3]) : undefined;
      verseEnd = glued[4] ? Number(glued[4]) : undefined;
    }
  }
  const book = matchBook(bookToken);
  if (!book) return null;
  return { book, chapter, verse, verseEnd };
}

function matchBook(token: string): BibleBookMeta | null {
  const t = normalizeUnicodeNFC(token).toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return null;
  const tNoSpace = t.replace(/\s+/g, "");
  for (const b of BIBLE_BOOKS) if (b.aliases.includes(t) || b.aliases.includes(tNoSpace)) return b;

  // Check Bible_my_gift Tanglish phonetic book map (e.g. aathi, aathiyahamam, sangitham, yovan)
  const mappedTa = TANGLISH_MAP[tNoSpace] || TANGLISH_MAP[t];
  if (mappedTa) {
    const byMap = BIBLE_BOOKS.find(
      (b) =>
        b.nameTa === mappedTa ||
        b.nameTa.includes(mappedTa) ||
        mappedTa.includes(b.nameTa),
    );
    if (byMap) return byMap;
  }

  let best: { b: BibleBookMeta; len: number } | null = null;
  for (const b of BIBLE_BOOKS)
    for (const a of b.aliases) {
      if (a.length < t.length) continue;
      if (a.startsWith(t) || a.startsWith(tNoSpace)) {
        if (!best || a.length < best.len) best = { b, len: a.length };
      }
    }
  if (best) return best.b;
  if (t.length >= 3)
    for (const b of BIBLE_BOOKS)
      for (const a of b.aliases) {
        if (a.includes(t) || a.includes(tNoSpace)) return b;
      }
  let fuzzy: { b: BibleBookMeta; d: number } | null = null;
  for (const b of BIBLE_BOOKS)
    for (const a of b.aliases) {
      if (Math.abs(a.length - t.length) > 2) continue;
      const d = editDistance(a, t);
      const max = a.length >= 6 ? 2 : 1;
      if (d <= max && (!fuzzy || d < fuzzy.d)) fuzzy = { b, d };
    }
  // Tanglish fuzz fallback
  const nt = normalizeTanglish(t);
  if (!fuzzy && nt.length >= 2) {
    for (const b of BIBLE_BOOKS)
      for (const a of b.aliases) {
        const na = normalizeTanglish(a);
        if (!na) continue;
        if (na === nt || na.startsWith(nt) || nt.startsWith(na)) return b;
      }
  }
  return fuzzy?.b ?? null;
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const al = a.length,
    bl = b.length;
  if (Math.abs(al - bl) > 3) return 4;
  const dp: number[] = new Array(bl + 1);
  for (let j = 0; j <= bl; j++) dp[j] = j;
  for (let i = 1; i <= al; i++) {
    let prev = dp[0];
    dp[0] = i;
    let rowMin = dp[0];
    for (let j = 1; j <= bl; j++) {
      const tmp = dp[j];
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > 3) return 4;
  }
  return dp[bl];
}

const LANG_NAME = (lang: BibleLang, b: BibleBookMeta) => (lang === "ta" ? b.nameTa : b.name);

export function search(query: string, data: BibleData, lang: BibleLang, limit = 80): VerseHit[] {
  const q = query.trim();
  if (!q) return [];
  const ref = parseReference(q);
  if (ref) return resolveReference(ref, data, lang);
  return fullTextSearch(q, data, lang, limit);
}

export function getChapterVerses(
  book: number,
  chapter: number,
  data: BibleData,
  lang: BibleLang,
): VerseHit[] {
  const meta = BIBLE_BOOKS[book];
  if (!meta) return [];
  const ch = data[book]?.[chapter - 1];
  if (!ch) return [];
  const out: VerseHit[] = [];
  for (let i = 0; i < ch.length; i++) {
    if (ch[i]) out.push(verseHit(meta, chapter, i + 1, ch[i], lang, 100));
  }
  return out;
}

function resolveReference(ref: ParsedRef, data: BibleData, lang: BibleLang): VerseHit[] {
  const { book } = ref;
  const chapters = data[book.index];
  if (!chapters) return [];
  if (ref.chapter == null) {
    const verses = chapters[0] ?? [];
    return verses.map((text, i) => verseHit(book, 1, i + 1, text, lang, 100));
  }
  const ch = chapters[ref.chapter - 1];
  if (!ch) return [];
  if (ref.verse == null) {
    const out: VerseHit[] = [];
    for (let i = 0; i < ch.length; i++) {
      if (ch[i]) out.push(verseHit(book, ref.chapter!, i + 1, ch[i], lang, 100));
    }
    return out;
  }
  const start = ref.verse;
  const end = ref.verseEnd ?? start;
  const out: VerseHit[] = [];
  for (let v = start; v <= end; v++) {
    const text = ch[v - 1];
    if (text) out.push(verseHit(book, ref.chapter, v, text, lang, 200));
  }
  return out;
}

function verseHit(
  book: BibleBookMeta,
  chapter: number,
  verse: number,
  text: string,
  lang: BibleLang,
  score: number,
  matched?: string[],
  matchedLang?: "en" | "ta" | "both",
): VerseHit {
  return {
    book: book.index,
    bookName: book.name,
    bookNameLocal: LANG_NAME(lang, book),
    chapter,
    verse,
    text,
    score,
    matched,
    matchedLang,
  };
}

/* ───────── Separate per-language caches (prevents cross-language cache poisoning) ───────── */

const enLowerCache = new Map<string, string>();
const taNfcCache = new Map<string, string>();

function getEnLower(text: string): string {
  let cached = enLowerCache.get(text);
  if (cached === undefined) {
    cached = text.toLowerCase();
    enLowerCache.set(text, cached);
  }
  return cached;
}

function getTaNfc(text: string): string {
  let cached = taNfcCache.get(text);
  if (cached === undefined) {
    cached = normalizeUnicodeNFC(text);
    taNfcCache.set(text, cached);
  }
  return cached;
}

/* ───────── Full-text search across ALL 31,102 verses (Bible_my_gift-style) ───────── */

export function fullTextSearch(
  query: string,
  data: BibleData,
  lang: BibleLang,
  limit = 120,
  dataOther?: BibleData | null,
  langOther?: BibleLang | null,
  options?: BibleSearchOptions,
): VerseHit[] {
  return fullTextSearchWithMeta(query, data, lang, limit, dataOther, langOther, options).hits;
}

export function fullTextSearchWithMeta(
  query: string,
  data: BibleData,
  lang: BibleLang,
  limit = 200,
  dataOther?: BibleData | null,
  langOther?: BibleLang | null,
  options?: BibleSearchOptions,
): BibleSearchResponse {
  const start = typeof performance !== "undefined" ? performance.now() : Date.now();
  const normQuery = normalizeUnicodeNFC(query);
  if (!normQuery) {
    return { hits: [], totalMatches: 0, otCount: 0, ntCount: 0, searchMs: 0 };
  }
  const qLower = normQuery.toLowerCase();
  const isTamilQuery = /[\u0B80-\u0BFF]/.test(normQuery);

  const tokensRaw = qLower.split(/\s+/).filter(Boolean);
  const tokenInfo = tokensRaw.map((tok) => {
    const nfcTok = normalizeUnicodeNFC(tok);
    const mappedTa = TANGLISH_MAP[tok] ?? null;
    const tamilStem = isTamilQuery ? normalizeTamil(nfcTok) : null;
    return { tok, nfcTok, mappedTa, tamilStem };
  });

  const singleMappedTa = tokensRaw.length === 1 ? (TANGLISH_MAP[tokensRaw[0]] ?? null) : null;

  // Determine which dataset holds English and which holds Tamil
  const taData = lang === "ta" ? data : langOther === "ta" ? dataOther : null;
  const enData = lang === "en" ? data : langOther === "en" ? dataOther : null;

  const testamentFilter = options?.testament;
  const fromBook = options?.fromBook;
  const toBook = options?.toBook;

  const hits: VerseHit[] = [];
  let otCount = 0;
  let ntCount = 0;

  for (let b = 0; b < data.length; b++) {
    const book = BIBLE_BOOKS[b];
    if (!book) continue;
    if (testamentFilter && book.testament !== testamentFilter) continue;
    if (fromBook != null && b < fromBook) continue;
    if (toBook != null && b > toBook) continue;

    const chapters = data[b];
    if (!chapters) continue;

    for (let c = 0; c < chapters.length; c++) {
      const verses = chapters[c];
      if (!verses) continue;

      for (let v = 0; v < verses.length; v++) {
        const primaryText = verses[v];
        if (!primaryText) continue;

        const enTextRaw = enData?.[b]?.[c]?.[v] ?? (lang === "en" ? primaryText : "");
        const taTextRaw = taData?.[b]?.[c]?.[v] ?? (lang === "ta" ? primaryText : "");

        const enLower = enTextRaw ? getEnLower(enTextRaw) : "";
        const taNfc = taTextRaw ? getTaNfc(taTextRaw) : "";

        // Tier 1: Direct full phrase matches
        const directTaPhrase = Boolean(taNfc && isTamilQuery && taNfc.includes(normQuery));
        const directEnPhrase = Boolean(enLower && !isTamilQuery && enLower.includes(qLower));
        const directSingleTanglish = Boolean(singleMappedTa && taNfc && taNfc.includes(singleMappedTa));

        // Tier 2: Multi-word token matching (each token matches Tamil, English, or Tanglish map)
        let exactCount = 0;
        let mappedCount = 0;
        let matchedEnAny = directEnPhrase;
        let matchedTaAny = directTaPhrase || directSingleTanglish;
        let allTokensMatched = true;
        const matched: string[] = [];

        for (let i = 0; i < tokenInfo.length; i++) {
          const { tok, nfcTok, mappedTa } = tokenInfo[i];
          const hitTaDirect = Boolean(taNfc && taNfc.includes(nfcTok));
          const hitEnDirect = Boolean(enLower && enLower.includes(tok));
          const hitTaMapped = Boolean(mappedTa && taNfc && taNfc.includes(mappedTa));

          if (hitTaDirect || hitEnDirect) {
            exactCount++;
            if (hitTaDirect) {
              matched.push(nfcTok);
              matchedTaAny = true;
            }
            if (hitEnDirect) {
              matched.push(tok);
              matchedEnAny = true;
            }
            if (hitTaMapped && mappedTa) {
              matched.push(mappedTa);
              matchedTaAny = true;
            }
          } else if (hitTaMapped && mappedTa) {
            mappedCount++;
            matched.push(mappedTa);
            matchedTaAny = true;
          } else {
            allTokensMatched = false;
            break;
          }
        }

        if (!directTaPhrase && !directEnPhrase && !directSingleTanglish && !allTokensMatched) {
          continue;
        }

        if (book.testament === "OT") otCount++;
        else ntCount++;

        // Scoring: rank across ENTIRE Bible (Genesis -> Revelation)
        let score = exactCount * 60 + mappedCount * 50;
        if (directTaPhrase) score += 300;
        if (directEnPhrase) score += 300;
        if (directSingleTanglish) score += 220;

        // Word-boundary / starts-with bonus for cleaner relevance
        if (enLower && !isTamilQuery) {
          const idx = enLower.indexOf(qLower);
          if (idx === 0) score += 60;
          else if (idx > 0 && !/[a-z]/.test(enLower[idx - 1])) score += 35;
        } else if (taNfc && isTamilQuery) {
          const idx = taNfc.indexOf(normQuery);
          if (idx === 0) score += 60;
          else if (idx > 0 && /\s/.test(taNfc[idx - 1])) score += 35;
        }

        // Mild preference for concise verses (great for church projection)
        score -= Math.floor(primaryText.length / 90);

        const uniqueMatched =
          matched.length > 0
            ? Array.from(new Set(matched))
            : singleMappedTa
              ? [singleMappedTa]
              : [normQuery];

        const matchedLang: "en" | "ta" | "both" =
          matchedEnAny && matchedTaAny ? "both" : matchedTaAny ? "ta" : "en";

        hits.push(
          verseHit(book, c + 1, v + 1, primaryText, lang, score, uniqueMatched, matchedLang),
        );
      }
    }
  }

  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.book !== b.book) return a.book - b.book;
    if (a.chapter !== b.chapter) return a.chapter - b.chapter;
    return a.verse - b.verse;
  });

  const end = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    hits: hits.slice(0, limit),
    totalMatches: hits.length,
    otCount,
    ntCount,
    searchMs: Math.max(0, end - start),
  };
}
