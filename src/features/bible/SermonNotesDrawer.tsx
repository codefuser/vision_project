import { useMemo, useState } from "react";
import { BookOpen, ListPlus, Send, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { extractBibleRefs } from "@/lib/bible/extract-refs";
import { projectVerseAt } from "@/lib/bible/project-ref";
import { useRunSheet } from "@/stores/run-sheet.store";
import { toast } from "sonner";

export function SermonNotesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [notes, setNotes] = useState("");
  const addItem = useRunSheet((s) => s.addItem);
  const refs = useMemo(() => extractBibleRefs(notes), [notes]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" />
            Sermon Notes — Auto-Extract Bible References
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={6}
            placeholder="Paste sermon outline here… e.g. Opening: Psalm 23:1, Main text: John 3:16-17, Tamil: சங்கீதம் 91:1, Rom 8:28, aathi 1:1"
            className="w-full rounded-lg border border-border bg-background p-2.5 text-xs outline-none focus:border-primary"
          />

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">
                Detected References ({refs.length})
              </span>
              {refs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    for (const r of refs) {
                      addItem({
                        kind: "bible",
                        title: r.labelEn,
                        subtitle: r.labelTa,
                        payload: {
                          book: r.book,
                          chapter: r.chapter,
                          verse: r.verse ?? 1,
                        },
                      });
                    }
                    toast.success(`Added ${refs.length} verses to Run Sheet`);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground"
                >
                  <ListPlus className="h-3 w-3" /> Add All to Run Sheet
                </button>
              )}
            </div>

            {refs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border py-5 text-center text-muted-foreground">
                No Bible references detected yet. Paste text containing English, Tamil, or Tanglish references.
              </div>
            ) : (
              <div className="flex max-h-52 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-border bg-muted/15 p-2.5">
                {refs.map((r) => (
                  <div
                    key={`${r.book}:${r.chapter}:${r.verse ?? ""}:${r.verseEnd ?? ""}`}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-card pl-2.5 pr-1 py-1"
                  >
                    <BookOpen className="h-3 w-3 text-primary" />
                    <span className="font-semibold">{r.labelEn}</span>
                    <span className="text-[10px] text-muted-foreground">({r.labelTa})</span>
                    <button
                      type="button"
                      title="Add to Run Sheet"
                      onClick={() => {
                        addItem({
                          kind: "bible",
                          title: r.labelEn,
                          subtitle: r.labelTa,
                          payload: { book: r.book, chapter: r.chapter, verse: r.verse ?? 1 },
                        });
                        toast.success(`Queued ${r.labelEn}`);
                      }}
                      className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <ListPlus className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Project now"
                      onClick={() => {
                        void projectVerseAt({
                          book: r.book,
                          chapter: r.chapter,
                          verse: r.verse ?? 1,
                        });
                        toast.success(`Projecting ${r.labelEn}`);
                      }}
                      className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground hover:opacity-90"
                    >
                      <Send className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
