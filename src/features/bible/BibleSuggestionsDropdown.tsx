import { useEffect, useRef } from "react";
import { ArrowUpLeft, BookOpen, Clock, Languages, Search, X } from "lucide-react";
import type { BibleSuggestion } from "@/lib/bible/suggestions";
import { cn } from "@/lib/utils";

interface Props {
  query: string;
  suggestions: BibleSuggestion[];
  history: string[];
  highlightIdx: number;
  onSelect: (value: string, kind: "history" | BibleSuggestion["kind"]) => void;
  onDeleteHistory: (term: string) => void;
  onClearHistory: () => void;
}

export function BibleSuggestionsDropdown({
  query,
  suggestions,
  history,
  highlightIdx,
  onSelect,
  onDeleteHistory,
  onClearHistory,
}: Props) {
  const isEmpty = !query.trim();
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (highlightIdx < 0 || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-sug-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [highlightIdx]);

  if (isEmpty && history.length === 0) {
    return (
      <div className="absolute left-0 right-0 top-full z-50 mt-1 rounded-lg border border-border bg-popover p-3 text-center text-xs text-muted-foreground shadow-xl">
        Type in English, Tamil, or Tanglish (e.g. <span className="text-foreground">anbu</span>,{" "}
        <span className="text-foreground">yesu</span>, <span className="text-foreground">John 3:16</span>)
      </div>
    );
  }

  if (!isEmpty && suggestions.length === 0) return null;

  return (
    <div
      ref={listRef}
      role="listbox"
      className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-2xl"
    >
      {isEmpty ? (
        <>
          <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> Recent Searches
            </span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClearHistory();
              }}
              className="cursor-pointer text-[10px] font-medium normal-case text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          </div>
          {history.map((term, idx) => (
            <div
              key={term}
              data-sug-idx={idx}
              role="option"
              aria-selected={idx === highlightIdx}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(term, "history");
              }}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs transition",
                idx === highlightIdx
                  ? "bg-primary/15 text-foreground"
                  : "text-foreground/90 hover:bg-accent",
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Clock className="h-3 w-3 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium">{term}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  title="Remove from history"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDeleteHistory(term);
                  }}
                  className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
                <ArrowUpLeft className="h-3 w-3 text-muted-foreground" />
              </span>
            </div>
          ))}
        </>
      ) : (
        suggestions.map((sug, idx) => (
          <div
            key={`${sug.kind}:${sug.value}`}
            data-sug-idx={idx}
            role="option"
            aria-selected={idx === highlightIdx}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(sug.value, sug.kind);
            }}
            className={cn(
              "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs transition",
              idx === highlightIdx
                ? "bg-primary/15 text-foreground"
                : "text-foreground/90 hover:bg-accent",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              {sug.kind === "tanglish" ? (
                <Languages className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              ) : sug.kind === "book" ? (
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              ) : (
                <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate font-medium">{sug.label}</span>
              {sug.sublabel && (
                <span
                  className={cn(
                    "shrink-0 rounded px-1.5 py-0.5 text-[10px]",
                    sug.kind === "tanglish"
                      ? "bg-sky-500/15 font-semibold text-sky-300"
                      : sug.kind === "book"
                        ? "bg-amber-500/15 text-amber-300"
                        : "text-muted-foreground",
                  )}
                >
                  {sug.kind === "tanglish" ? `→ ${sug.sublabel}` : sug.sublabel}
                </span>
              )}
            </span>
            <ArrowUpLeft className="h-3 w-3 shrink-0 text-muted-foreground" />
          </div>
        ))
      )}
    </div>
  );
}
