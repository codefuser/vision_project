export type SlideTagKind = "verse" | "chorus" | "bridge" | "prechorus" | "outro" | "intro";

export interface SlideTagInfo {
  short: string;
  label: string;
  kind: SlideTagKind;
  pillClass: string;
}

/**
 * Parse worship section tags (English & Tamil headers) for color-coded quick-jump pills.
 */
export function detectSlideTag(slideText: string, index: number): SlideTagInfo {
  const firstLine = (slideText.split("\n")[0] ?? "").trim().toLowerCase();

  if (
    /^\[?\s*(chorus|c|refrain|பல்லவி|பல்ல)\b/i.test(firstLine)
  ) {
    return {
      short: "C",
      label: "Chorus",
      kind: "chorus",
      pillClass: "border-amber-500/40 bg-amber-500/15 text-amber-400 hover:bg-amber-500/25",
    };
  }
  if (/^\[?\s*(pre[- ]?chorus|pc|அனுபல்லவி)\b/i.test(firstLine)) {
    return {
      short: "PC",
      label: "Pre-Chorus",
      kind: "prechorus",
      pillClass: "border-purple-500/40 bg-purple-500/15 text-purple-400 hover:bg-purple-500/25",
    };
  }
  if (/^\[?\s*(bridge|b|பாலம்)\b/i.test(firstLine)) {
    return {
      short: "B",
      label: "Bridge",
      kind: "bridge",
      pillClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25",
    };
  }
  if (/^\[?\s*(outro|ending|tag|முடிவு)\b/i.test(firstLine)) {
    return {
      short: "O",
      label: "Outro",
      kind: "outro",
      pillClass: "border-rose-500/40 bg-rose-500/15 text-rose-400 hover:bg-rose-500/25",
    };
  }
  if (/^\[?\s*(intro|ஆரம்பம்)\b/i.test(firstLine)) {
    return {
      short: "I",
      label: "Intro",
      kind: "intro",
      pillClass: "border-cyan-500/40 bg-cyan-500/15 text-cyan-400 hover:bg-cyan-500/25",
    };
  }
  const verseNumMatch = firstLine.match(/^\[?\s*(?:verse|v|சரணம்)\s*(\d+)/i);
  const num = verseNumMatch ? verseNumMatch[1] : String(index + 1);
  return {
    short: `V${num}`,
    label: `Verse ${num}`,
    kind: "verse",
    pillClass: "border-sky-500/40 bg-sky-500/15 text-sky-400 hover:bg-sky-500/25",
  };
}
