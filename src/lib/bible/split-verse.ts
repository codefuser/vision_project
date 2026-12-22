/**
 * Auto-split long Bible verses into balanced projection-friendly slides
 * at natural sentence / clause boundaries so font size stays readable.
 */
export function splitLongVerse(text: string, maxChars = 220): string[] {
  const clean = text.trim();
  if (!clean || clean.length <= maxChars) return [clean];

  // Try sentence boundaries first
  const segments = clean
    .split(/(?<=[.!?;:।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const parts: string[] = [];
  let buf = "";

  const flushBuf = () => {
    if (buf.trim()) parts.push(buf.trim());
    buf = "";
  };

  for (const seg of segments) {
    if (buf && `${buf} ${seg}`.length > maxChars) {
      flushBuf();
    }
    if (seg.length <= maxChars) {
      buf = buf ? `${buf} ${seg}` : seg;
    } else {
      // Fallback: split on comma or word boundaries
      const words = seg.split(/\s+/);
      for (const w of words) {
        if (buf && `${buf} ${w}`.length > maxChars) {
          flushBuf();
        }
        buf = buf ? `${buf} ${w}` : w;
      }
    }
  }
  flushBuf();
  return parts.length > 0 ? parts : [clean];
}
