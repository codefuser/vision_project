import type { BibleData } from "./loader";
import { BIBLE_BOOKS } from "./books";
import { TANGLISH_MAP, normalizeUnicodeNFC } from "./tanglish-map";

export type SuggestionKind = "tanglish" | "book" | "word";

export interface BibleSuggestion {
  value: string;
  label: string;
  sublabel?: string;
  kind: SuggestionKind;
}

interface IndexedWord {
  word: string;
  lower: string;
  count: number;
}

const wordPrefixMap = new Map<string, IndexedWord[]>();
let indexedWords: IndexedWord[] = [];
let indexedEnRef: BibleData | null = null;
let indexedTaRef: BibleData | null = null;
let isBuilding = false;

/**
 * Build frequency-sorted Bible word prefix index (inspired by Bible_my_gift's csvBibleService).
 * Runs in idle callback so UI never stutters.
 */
export function ensureWordIndex(enData: BibleData | null, taData: BibleData | null): void {
  if (isBuilding) return;
  if (enData === indexedEnRef && taData === indexedTaRef && indexedWords.length > 0) return;
  if (!enData && !taData) return;

  isBuilding = true;
  const run = () => {
    try {
      const counts = new Map<string, number>();

      const addFromData = (data: BibleData | null, isTamil: boolean) => {
        if (!data) return;
        for (let b = 0; b < data.length; b++) {
          const chapters = data[b];
          if (!chapters) continue;
          for (let c = 0; c < chapters.length; c++) {
            const verses = chapters[c];
            if (!verses) continue;
            for (let v = 0; v < verses.length; v++) {
              const raw = verses[v];
              if (!raw) continue;
              const cleaned = isTamil
                ? normalizeUnicodeNFC(raw).replace(/[.,!?:;""''()\[\]\-«»—‘’“”]/g, " ")
                : raw.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
              const parts = cleaned.split(/\s+/);
              for (let i = 0; i < parts.length; i++) {
                const w = parts[i];
                if (w.length < 2) continue;
                counts.set(w, (counts.get(w) ?? 0) + 1);
              }
            }
          }
        }
      };

      addFromData(enData, false);
      addFromData(taData, true);

      // Keep top 18,000 most frequent words for fast prefix autocomplete
      indexedWords = Array.from(counts.entries())
        .map(([word, count]) => ({ word, lower: word.toLowerCase(), count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 18000);

      wordPrefixMap.clear();
      for (const item of indexedWords) {
        const ch = item.lower[0];
        if (!ch) continue;
        let bucket = wordPrefixMap.get(ch);
        if (!bucket) {
          bucket = [];
          wordPrefixMap.set(ch, bucket);
        }
        bucket.push(item);
      }
      indexedEnRef = enData;
      indexedTaRef = taData;
    } finally {
      isBuilding = false;
    }
  };

  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback(
      run,
      { timeout: 2500 },
    );
  } else {
    setTimeout(run, 40);
  }
}

const TANGLISH_ENTRIES = Object.entries(TANGLISH_MAP);

/**
 * Returns instant multi-tier suggestions while typing:
 *  1) Tanglish / English → Tamil dictionary matches (e.g. "an" → "anbu → அன்பு")
 *  2) Bible Book name / Tanglish alias matches (e.g. "yo" → "யோவான் · John")
 *  3) Frequency-sorted Bible word prefix matches from all 31,102 verses
 */
export function getBibleSuggestions(
  query: string,
  enData: BibleData | null,
  taData: BibleData | null,
  limit = 14,
): BibleSuggestion[] {
  const norm = normalizeUnicodeNFC(query);
  if (!norm) return [];
  ensureWordIndex(enData, taData);

  const lower = norm.toLowerCase();
  const lastWord = lower.split(/\s+/).pop() ?? lower;
  const out: BibleSuggestion[] = [];
  const seen = new Set<string>();

  const pushUnique = (s: BibleSuggestion) => {
    const key = `${s.kind}:${s.value.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(s);
  };

  // Tier 1: Tanglish dictionary hits (great visual feedback when typing Tanglish!)
  const isLatin = /^[a-z]+$/.test(lastWord);
  if (isLatin) {
    let tCount = 0;
    const seenTaTarget = new Set<string>();
    // Exact first
    const exactTa = TANGLISH_MAP[lastWord];
    if (exactTa) {
      pushUnique({
        value: lastWord,
        label: lastWord,
        sublabel: exactTa,
        kind: "tanglish",
      });
      seenTaTarget.add(exactTa);
      tCount++;
    }
    // Prefix matches
    for (const [k, v] of TANGLISH_ENTRIES) {
      if (tCount >= 6) break;
      if (k === lastWord) continue;
      if (k.startsWith(lastWord) && !seenTaTarget.has(v)) {
        seenTaTarget.add(v);
        pushUnique({
          value: k,
          label: k,
          sublabel: v,
          kind: "tanglish",
        });
        tCount++;
      }
    }
  }

  // Tier 2: Bible book matches (shows "John 1" / "யோவான்")
  let bCount = 0;
  for (const b of BIBLE_BOOKS) {
    if (bCount >= 4) break;
    const matchEn = b.name.toLowerCase().startsWith(lower);
    const matchTa = b.nameTa.startsWith(norm);
    const matchAlias = b.aliases.some((a) => a.startsWith(lower) && a.length >= lower.length);
    if (matchEn || matchTa || matchAlias) {
      pushUnique({
        value: `${b.name} 1`,
        label: `${b.name} (${b.nameTa})`,
        sublabel: `${b.chapters} ch`,
        kind: "book",
      });
      bCount++;
    }
  }

  // Tier 3: Frequency-sorted Bible word prefix matches
  if (lastWord.length >= 1 && indexedWords.length > 0) {
    const bucket = wordPrefixMap.get(lastWord[0]) ?? indexedWords;
    const prefixPrefix = norm.includes(" ") ? norm.slice(0, norm.lastIndexOf(" ") + 1) : "";
    let wCount = 0;
    for (const item of bucket) {
      if (out.length >= limit || wCount >= 10) break;
      if (item.lower.startsWith(lastWord) || item.word.startsWith(lastWord)) {
        const fullValue = `${prefixPrefix}${item.word}`;
        pushUnique({
          value: fullValue,
          label: item.word,
          sublabel: `${item.count}`,
          kind: "word",
        });
        wCount++;
      }
    }
  }

  return out.slice(0, limit);
}
