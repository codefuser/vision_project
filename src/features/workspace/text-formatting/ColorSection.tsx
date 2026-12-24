import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useTextFormat, type StyleGroup } from "@/lib/text-format/store";
import { Field, Row, ColorInput } from "./shared";
import { cn } from "@/lib/utils";

interface Props {
  active: StyleGroup;
}

function parseHexColor(input?: string | null): [number, number, number] | null {
  if (!input) return null;
  const m = input.match(/#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/);
  if (!m) return null;
  const hex =
    m[1].length === 3
      ? m[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : m[1];
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const ch = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrastRatio(fgHex?: string | null, bgSource?: string | null): number | null {
  const fg = parseHexColor(fgHex);
  const bg = parseHexColor(bgSource);
  if (!fg || !bg) return null;
  const l1 = relLuminance(fg);
  const l2 = relLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function ColorSection({ active }: Props) {
  const groups = useTextFormat((s) => s.groups);
  const setField = useTextFormat((s) => s.setField);
  const style = groups[active];

  const effectiveBg =
    style.bgOpacity >= 0.35 && style.background
      ? style.background
      : groups.background.gradient || groups.background.color || "#000000";
  const ratio = contrastRatio(style.color, effectiveBg);
  const lowContrast = ratio != null && ratio < 4.5;
  const highContrast = ratio != null && ratio >= 7;

  return (
    <div className="space-y-2.5">
      <Field label="Text Color">
        <ColorInput value={style.color} onChange={(v) => setField(active, "color", v)} />
      </Field>

      {ratio != null && (
        <div
          className={cn(
            "flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium",
            lowContrast
              ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
              : highContrast
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                : "border-sky-500/30 bg-sky-500/10 text-sky-400",
          )}
        >
          {lowContrast ? (
            <AlertTriangle className="h-3 w-3 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3 w-3 shrink-0" />
          )}
          <span>
            Contrast {ratio.toFixed(1)}:1 ·{" "}
            {lowContrast
              ? "Low for back row — brighten text or darken BG"
              : highContrast
                ? "Excellent readability"
                : "Readable"}
          </span>
        </div>
      )}

      <Row>
        <Field label="BG Tint Color">
          <ColorInput
            value={style.background}
            onChange={(v) => setField(active, "background", v)}
          />
        </Field>
        <Field label="BG Tint Opacity">
          <div className="flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs">
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(style.bgOpacity * 100)}
              onChange={(e) => setField(active, "bgOpacity", Number(e.target.value) / 100)}
              className="flex-1 accent-primary"
            />
            <span className="w-6 text-right text-[10px] text-muted-foreground">
              {Math.round(style.bgOpacity * 100)}%
            </span>
          </div>
        </Field>
      </Row>

      {style.background && style.background !== "#000000" && (
        <div className="flex items-center gap-2 rounded-md border border-primary/20 bg-primary/5 px-2.5 py-1.5">
          <span
            className="inline-block h-4 w-8 rounded border border-border"
            style={{ background: style.background, opacity: style.bgOpacity }}
          />
          <span className="text-[10px] text-muted-foreground">Background tint active</span>
        </div>
      )}
    </div>
  );
}
