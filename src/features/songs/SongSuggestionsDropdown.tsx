import { useEffect, useRef } from "react";
import { ArrowUpLeft, Clock, Languages, Music, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SongSuggestionItem {
  value: string;
  label: string;
  sublabel?: string;
  kind: "tanglish" | "title";
}

interface Props {
  query: string;
  suggestions: SongSuggestionItem[];
  history: string[];
  highlightIdx: number;
  onSelect: (value: string) => void;
  onDeleteHistory: (term: string) => void;
  onClearHistory: () => void;
}

export function SongSuggestionsDropdown({
  query,
  suggestions,
  history,
  highlightIdx,
  onSelect,
  onDeleteHistory,
  onClearHistory,
}: Props) {
  const isEmpty = !query.trim();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (highlightIdx < 0 || !ref.current) return;
    ref.current.querySelector(`[data-song-sug="${highlightIdx}"]`)?.scrollIntoView({
      block: "nearest",
    });
  }, [highlightIdx]);

  if (isEmpty && history.length === 0) return null;
  if (!isEmpty && suggestions.length === 0) return null;

  return (
    <div
      ref={ref}
      role="listbox"
      className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-2xl"
    >
      {isEmpty ? (
        <>
          <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> Recent Song Searches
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
              data-song-sug={idx}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(term);
              }}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs transition",
                idx === highlightIdx ? "bg-primary/15 text-foreground" : "hover:bg-accent",
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Clock className="h-3 w-3 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium">{term}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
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
            data-song-sug={idx}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(sug.value);
            }}
            className={cn(
              "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs transition",
              idx === highlightIdx ? "bg-primary/15 text-foreground" : "hover:bg-accent",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              {sug.kind === "tanglish" ? (
                <Languages className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              ) : (
                <Music className="h-3.5 w-3.5 shrink-0 text-primary" />
              )}
              <span className="truncate font-medium">{sug.label}</span>
              {sug.sublabel && (
                <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                  → {sug.sublabel}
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
