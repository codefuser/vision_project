import { BIBLE_BOOKS } from "./books";
import { parseReference } from "./search";

export interface ExtractedRef {
  raw: string;
  book: number;
  chapter: number;
  verse?: number;
  verseEnd?: number;
  labelEn: string;
  labelTa: string;
}

/**
 * Extract Bible references from pasted sermon notes/outlines in English, Tamil, or Tanglish.
 * Handles e.g. "John 3:16", "Rom 8:28", "1 Cor 13:4-7", "சங்கீதம் 23:1", "aathi 1:1", "Ps 23".
 */
export function extractBibleRefs(text: string): ExtractedRef[] {
  if (!text.trim()) return [];

  // Match candidate reference patterns: optional digit prefix + letters/Tamil + chapter + optional :verse(-end)
  const regex =
    /\b((?:[1-3]\s*)?[\p{L}][\p{L}.]{1,22}\s+\d{1,3}(?:\s*[:.]\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?)?)/gu;

  const found: ExtractedRef[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;

  while ((m = regex.exec(text)) !== null) {
    const raw = m[1].trim().replace(/–/g, "-");
    const parsed = parseReference(raw);
    if (!parsed || parsed.chapter == null) continue;
    if (parsed.chapter < 1 || parsed.chapter > parsed.book.chapters) continue;

    // Require strong match: avoid matching plain short English words like "in 2" or "at 3"
    const bookWord = raw.replace(/\s+\d.*$/, "").toLowerCase().replace(/\./g, "").trim();
    if (bookWord.length < 2) continue;
    const isExactOrPrefixAlias = parsed.book.aliases.some(
      (a) => a === bookWord || (bookWord.length >= 3 && a.startsWith(bookWord)),
    );
    if (!isExactOrPrefixAlias && bookWord.length < 4) continue;

    const meta = BIBLE_BOOKS[parsed.book.index];
    if (!meta) continue;

    const key = `${meta.index}:${parsed.chapter}:${parsed.verse ?? ""}:${parsed.verseEnd ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const suffix =
      parsed.verse != null
        ? parsed.verseEnd != null
          ? `:${parsed.verse}-${parsed.verseEnd}`
          : `:${parsed.verse}`
        : "";

    found.push({
      raw,
      book: meta.index,
      chapter: parsed.chapter,
      verse: parsed.verse,
      verseEnd: parsed.verseEnd,
      labelEn: `${meta.name} ${parsed.chapter}${suffix}`,
      labelTa: `${meta.nameTa} ${parsed.chapter}${suffix}`,
    });
  }

  return found;
}
