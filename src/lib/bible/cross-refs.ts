import { BIBLE_BOOKS } from "./books";

export interface CrossRefItem {
  book: number;
  chapter: number;
  verse: number;
  label: string;
}

/**
 * Curated cross-references for commonly projected church verses.
 * Key format: `${bookIndex}:${chapter}:${verse}` (0-based book index).
 */
const CROSS_REF_MAP: Record<string, string[]> = {
  // Genesis 1:1
  "0:1:1": ["42:1:1", "57:11:3", "18:33:6"],
  // Psalm 23:1
  "18:23:1": ["42:10:11", "59:2:25", "57:13:20", "22:40:11"],
  // Psalm 91:1
  "18:91:1": ["18:27:1", "18:46:1", "19:18:10"],
  // Psalm 119:105
  "18:119:105": ["19:6:23", "60:1:19", "42:8:12"],
  // Proverbs 3:5
  "19:3:5": ["18:37:5", "23:17:7", "49:4:6"],
  // Isaiah 40:31
  "22:40:31": ["18:27:14", "49:4:13", "46:12:9"],
  // Isaiah 41:10
  "22:41:10": ["4:31:6", "5:1:9", "44:8:31"],
  // Isaiah 53:5
  "22:53:5": ["59:2:24", "44:5:8", "45:5:21"],
  // Jeremiah 29:11
  "23:29:11": ["44:8:28", "48:2:10", "19:19:21"],
  // Matthew 5:14
  "39:5:14": ["42:8:12", "49:2:15", "48:5:8"],
  // Matthew 6:33
  "39:6:33": ["18:37:4", "41:12:31", "44:8:32"],
  // Matthew 11:28
  "39:11:28": ["18:55:22", "59:5:7", "42:14:27"],
  // Matthew 28:19
  "39:28:19": ["40:16:15", "43:1:8", "44:10:14"],
  // John 1:1
  "42:1:1": ["0:1:1", "42:1:14", "61:1:1"],
  // John 3:16
  "42:3:16": ["44:5:8", "61:4:9", "44:6:23", "48:2:4"],
  // John 10:10
  "42:10:10": ["42:14:6", "44:8:2", "46:5:17"],
  // John 14:6
  "42:14:6": ["43:4:12", "53:2:5", "42:11:25"],
  // John 14:27
  "42:14:27": ["49:4:7", "22:26:3", "50:3:15"],
  // Acts 1:8
  "43:1:8": ["41:24:49", "43:2:4", "54:1:7"],
  // Romans 8:28
  "44:8:28": ["23:29:11", "0:50:20", "48:1:11"],
  // Romans 8:31
  "44:8:31": ["18:118:6", "22:41:10", "57:13:6"],
  // 2 Corinthians 5:17
  "46:5:17": ["44:6:4", "47:2:20", "65:21:5"],
  // Galatians 5:22
  "47:5:22": ["48:5:9", "50:3:12", "44:14:17"],
  // Philippians 4:6
  "49:4:6": ["39:6:25", "59:5:7", "18:55:22"],
  // Philippians 4:13
  "49:4:13": ["22:40:31", "46:12:9", "48:6:10"],
  // Hebrews 11:1
  "57:11:1": ["44:10:17", "46:5:7", "57:11:6"],
  // 1 John 4:8
  "61:4:8": ["61:4:16", "42:3:16", "44:5:8"],
};

export function getCrossReferences(
  book: number,
  chapter: number,
  verse: number,
  lang: "en" | "ta",
): CrossRefItem[] {
  const key = `${book}:${chapter}:${verse}`;
  const refs = CROSS_REF_MAP[key];
  if (!refs || refs.length === 0) return [];
  const out: CrossRefItem[] = [];
  for (const r of refs) {
    const [bStr, cStr, vStr] = r.split(":");
    const bIdx = Number(bStr);
    const ch = Number(cStr);
    const v = Number(vStr);
    const meta = BIBLE_BOOKS[bIdx];
    if (!meta) continue;
    out.push({
      book: bIdx,
      chapter: ch,
      verse: v,
      label: `${lang === "ta" ? meta.nameTa : meta.name} ${ch}:${v}`,
    });
  }
  return out;
}
