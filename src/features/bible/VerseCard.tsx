import { memo } from "react";
import { Check, Plus, Send, Star } from "lucide-react";
import type { BibleLang } from "@/lib/bible/loader";
import type { VerseHit } from "@/lib/bible/search";
import { cn } from "@/lib/utils";

export interface VerseDisplayHit {
  hit: VerseHit;
  pair?: VerseHit;
}

const REGEX_CACHE_LIMIT = 50;
const highlightRegexCache = new Map<string, { regex: RegExp; lowered: Set<string> }>();

function getHighlightMatcher(terms: string[]): { regex: RegExp; lowered: Set<string> } | null {
  const clean = Array.from(
    new Set(terms.map((t) => t.normalize("NFC").trim()).filter((t) => t.length >= 1)),
  );
  if (clean.length === 0) return null;
  clean.sort((a, b) => b.length - a.length);
  const key = clean.join("\u0000").toLowerCase();
  const cached = highlightRegexCache.get(key);
  if (cached) return cached;
  try {
    const escaped = clean.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const entry = {
      regex: new RegExp(`(${escaped})`, "gi"),
      lowered: new Set(clean.map((t) => t.toLowerCase())),
    };
    if (highlightRegexCache.size >= REGEX_CACHE_LIMIT) {
      const oldest = highlightRegexCache.keys().next().value;
      if (oldest !== undefined) highlightRegexCache.delete(oldest);
    }
    highlightRegexCache.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export function HighlightedVerseText({
  text,
  terms,
  isTamil,
}: {
  text: string;
  terms?: string[];
  isTamil?: boolean;
}) {
  if (!terms || terms.length === 0) return <>{text}</>;
  const matcher = getHighlightMatcher(terms);
  if (!matcher) return <>{text}</>;
  const parts = text.split(matcher.regex);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) => {
        const isMatch = i % 2 === 1 && matcher.lowered.has(part.toLowerCase());
        return isMatch ? (
          <mark
            key={i}
            className={cn(
              "rounded-sm px-0.5 font-semibold text-foreground",
              isTamil ? "bg-sky-400/30" : "bg-amber-400/35",
            )}
          >
            {part}
          </mark>
        ) : (
          part
        );
      })}
    </>
  );
}

export const VerseCard = memo(function VerseCard({
  dh,
  isFav,
  isQueued,
  isRangeSelected,
  refPrimary,
  refSecondary,
  isProjected,
  isActive,
  primaryLang,
  onSelect,
  onProject,
  onToggleQueue,
  onToggleFav,
}: {
  dh: VerseDisplayHit;
  isFav: boolean;
  isQueued: boolean;
  isRangeSelected: boolean;
  refPrimary: string;
  refSecondary: string | null;
  isProjected: boolean;
  isActive: boolean;
  primaryLang: BibleLang;
  onSelect: (shift: boolean) => void;
  onProject: () => void;
  onToggleQueue: () => void;
  onToggleFav: () => void;
}) {
  const h = dh.hit;
  const pair = dh.pair;
  const oppositeMatchBadge =
    h.matchedLang && h.matchedLang !== "both" && h.matchedLang !== primaryLang
      ? h.matchedLang === "ta"
        ? "TA match"
        : "EN match"
      : null;

  return (
    <div
      onClick={(e) => {
        if (e.shiftKey) {
          onSelect(true);
          return;
        }
        onSelect(false);
        onProject();
      }}
      className={cn(
        "group relative flex h-full cursor-pointer flex-col rounded-lg border bg-card transition-colors duration-100",
        "hover:border-primary/70 hover:bg-card",
        isProjected
          ? "border-2 border-primary ring-1 ring-primary/40"
          : isRangeSelected
            ? "border-2 border-sky-400 ring-1 ring-sky-400/30"
            : isActive
              ? "border-primary bg-primary/[0.06] ring-1 ring-primary/40"
              : "border-border/60",
      )}
    >
      <div className="flex items-center gap-1.5 rounded-t-[inherit] border-b border-border/60 bg-muted/40 px-2 py-1">
        <span className="truncate text-[11px] font-bold tracking-tight text-primary">
          {refSecondary ? `${refPrimary} / ${refSecondary}` : refPrimary}
        </span>
        {oppositeMatchBadge && (
          <span
            className={cn(
              "shrink-0 rounded px-1 py-px text-[9px] font-semibold",
              h.matchedLang === "ta"
                ? "bg-sky-500/15 text-sky-400"
                : "bg-amber-500/15 text-amber-400",
            )}
          >
            {oppositeMatchBadge}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {isFav && <Star className="h-3 w-3 fill-amber-500 text-amber-500" />}
          {isProjected && (
            <span className="inline-flex items-center gap-1 rounded bg-primary px-1 py-px text-[9px] font-bold uppercase text-primary-foreground">
              <span className="h-1 w-1 animate-pulse rounded-full bg-primary-foreground" />
              Live
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-1.5 px-2.5 py-2.5">
        <p className="whitespace-pre-wrap text-[13.5px] leading-[1.6] text-foreground/95">
          <HighlightedVerseText
            text={h.text}
            terms={h.matched}
            isTamil={primaryLang === "ta"}
          />
        </p>
        {pair && (
          <div className="border-t border-dashed border-border/50 pt-1.5">
            <p className="whitespace-pre-wrap text-[12.5px] leading-[1.55] text-muted-foreground">
              <HighlightedVerseText
                text={pair.text}
                terms={h.matched}
                isTamil={primaryLang !== "ta"}
              />
            </p>
          </div>
        )}
      </div>

      <div className="mt-auto flex items-center gap-0.5 rounded-b-[inherit] border-t border-border/40 bg-muted/20 px-1.5 py-1">
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleFav();
          }}
          className={cn(
            "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition",
            isFav
              ? "text-amber-500 hover:bg-amber-500/10"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
          title={isFav ? "Remove favorite" : "Add favorite"}
        >
          <Star className={cn("h-3.5 w-3.5", isFav && "fill-current")} />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleQueue();
          }}
          className={cn(
            "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition",
            isQueued
              ? "text-emerald-500 hover:bg-emerald-500/10"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
          title={isQueued ? "Remove from queue" : "Add to Queue & Run Sheet"}
        >
          {isQueued ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onSelect(false);
            onProject();
          }}
          className={cn(
            "ml-auto inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold transition",
            isProjected
              ? "bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground"
              : "bg-primary/15 text-primary opacity-0 hover:bg-primary hover:text-primary-foreground group-hover:opacity-100 focus:opacity-100",
          )}
          title="Project verse (Enter)"
        >
          <Send className="h-3 w-3" /> Project
        </button>
      </div>
    </div>
  );
});
