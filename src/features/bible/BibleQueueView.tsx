import { ArrowDown, ArrowUp, ListMusic, ListPlus, Send, Trash2 } from "lucide-react";
import type { QueuedVerse } from "@/stores/bible-search-queue.store";
import { useRunSheet } from "@/stores/run-sheet.store";
import type { DisplayMode } from "@/lib/bible/store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface Props {
  queue: QueuedVerse[];
  displayMode: DisplayMode;
  projectedRef: string | null;
  onProject: (item: QueuedVerse) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

export function BibleQueueView({
  queue,
  displayMode,
  projectedRef,
  onProject,
  onMove,
  onRemove,
  onClear,
}: Props) {
  const addRunSheetItem = useRunSheet((s) => s.addItem);

  if (queue.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-4 py-10 text-center text-xs text-muted-foreground">
        <ListMusic className="h-7 w-7 opacity-40" />
        <p className="font-medium text-foreground/80">Verse queue is empty</p>
        <p className="max-w-xs text-[11px]">
          Click the <span className="font-semibold text-foreground">+</span> button on any verse card to queue scriptures for your service.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2 p-2">
      <div className="flex items-center justify-between px-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Service Verse Queue · {queue.length}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              for (const q of queue) {
                addRunSheetItem({
                  kind: "bible",
                  title: q.refEn,
                  subtitle: q.refTa,
                  payload: { book: q.book, chapter: q.chapter, verse: q.verse },
                });
              }
              toast.success(`Copied ${queue.length} verse(s) to Run Sheet`);
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
          >
            <ListPlus className="h-3 w-3" /> Send to Run Sheet
          </button>
          <button
            type="button"
            onClick={onClear}
            className="cursor-pointer rounded px-2 py-0.5 text-[10px] font-medium text-destructive hover:bg-destructive/10"
          >
            Clear Queue
          </button>
        </div>
      </div>
      <div className="space-y-1.5">
        {queue.map((item, idx) => {
          const primaryRef = displayMode === "ta" ? item.refTa : item.refEn;
          const secondaryRef = displayMode === "both" ? item.refTa : null;
          const primaryText = displayMode === "ta" ? item.textTa || item.textEn : item.textEn || item.textTa;
          const secondaryText = displayMode === "both" ? item.textTa : null;
          const isLive = Boolean(
            projectedRef && (projectedRef.includes(item.refEn) || projectedRef.includes(item.refTa)),
          );
          return (
            <div
              key={item.id}
              onClick={() => onProject(item)}
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-lg border bg-card px-2.5 py-2 transition hover:border-primary/60",
                isLive ? "border-primary ring-1 ring-primary/40" : "border-border",
              )}
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-bold text-muted-foreground">
                {idx + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[11px] font-bold text-primary">
                    {secondaryRef ? `${primaryRef} / ${secondaryRef}` : primaryRef}
                  </span>
                  {isLive && (
                    <span className="rounded bg-primary px-1 py-px text-[9px] font-bold uppercase text-primary-foreground">
                      Live
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 text-[11.5px] leading-snug text-foreground/90">
                  {primaryText}
                </p>
                {secondaryText && (
                  <p className="line-clamp-1 text-[11px] text-muted-foreground">{secondaryText}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  title="Move up"
                  disabled={idx === 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMove(idx, idx - 1);
                  }}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Move down"
                  disabled={idx === queue.length - 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMove(idx, idx + 1);
                  }}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Remove from queue"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemove(item.id);
                  }}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Project verse"
                  onClick={(e) => {
                    e.stopPropagation();
                    onProject(item);
                  }}
                  className="ml-0.5 inline-flex h-6 items-center gap-1 rounded bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground hover:opacity-90"
                >
                  <Send className="h-2.5 w-2.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
