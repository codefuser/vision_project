import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import type { BibleLang } from "@/lib/bible/loader";
import { cn } from "@/lib/utils";

interface Props {
  lang: BibleLang;
  currentBook: number;
  currentChapter: number;
  onSelect: (bookName: string, chapter: number) => void;
}

export function BibleBookChapterPopover({
  lang,
  currentBook,
  currentChapter,
  onSelect,
}: Props) {
  const [open, setOpen] = useState(false);
  const [testament, setTestament] = useState<"OT" | "NT">(
    () => BIBLE_BOOKS[currentBook]?.testament ?? "OT",
  );
  const [pickedBook, setPickedBook] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setPickedBook(null);
    setTestament(BIBLE_BOOKS[currentBook]?.testament ?? "OT");
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open, currentBook]);

  const meta = BIBLE_BOOKS[currentBook];
  const books = BIBLE_BOOKS.filter((b) => b.testament === testament);
  const pickedMeta = pickedBook != null ? BIBLE_BOOKS[pickedBook] : null;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Pick book & chapter"
        className="inline-flex cursor-pointer items-center gap-0.5 truncate rounded px-1 py-0.5 font-semibold text-foreground/90 transition hover:bg-accent hover:text-foreground"
      >
        <span className="truncate">
          {meta ? (lang === "ta" ? meta.nameTa : meta.name) : "Book"} {currentChapter}
        </span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-[320px] rounded-xl border border-border bg-popover p-2.5 shadow-2xl">
          {!pickedMeta ? (
            <>
              <div className="mb-2 flex items-center gap-1 rounded-md border border-border bg-background/60 p-0.5">
                {(["OT", "NT"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTestament(t)}
                    className={cn(
                      "flex-1 cursor-pointer rounded py-1 text-[10px] font-semibold transition",
                      testament === t
                        ? "bg-primary/15 text-primary ring-1 ring-primary/35"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {t === "OT" ? "Old Testament (39)" : "New Testament (27)"}
                  </button>
                ))}
              </div>
              <div className="grid max-h-64 grid-cols-3 gap-1 overflow-y-auto pr-0.5">
                {books.map((b) => (
                  <button
                    key={b.index}
                    type="button"
                    onClick={() => setPickedBook(b.index)}
                    className={cn(
                      "truncate rounded-md border px-2 py-1.5 text-left text-[11px] font-medium cursor-pointer transition",
                      b.index === currentBook
                        ? "border-primary/50 bg-primary/15 text-primary"
                        : "border-border/50 bg-card text-foreground/85 hover:border-primary/40 hover:bg-accent",
                    )}
                    title={`${b.name} · ${b.nameTa}`}
                  >
                    {lang === "ta" ? b.nameTa : b.name}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="mb-2 flex items-center gap-1.5 border-b border-border/60 pb-1.5">
                <button
                  type="button"
                  onClick={() => setPickedBook(null)}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded hover:bg-accent"
                  title="Back to books"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="truncate text-xs font-semibold text-foreground">
                  {lang === "ta" ? pickedMeta.nameTa : pickedMeta.name}
                </span>
                <span className="ml-auto text-[10px] text-muted-foreground">
                  {pickedMeta.chapters} ch
                </span>
              </div>
              <div className="grid max-h-60 grid-cols-7 gap-1 overflow-y-auto pr-0.5">
                {Array.from({ length: pickedMeta.chapters }, (_, i) => i + 1).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      onSelect(pickedMeta.name, ch);
                      setOpen(false);
                    }}
                    className={cn(
                      "h-7 cursor-pointer rounded text-[11px] font-medium tabular-nums transition",
                      pickedMeta.index === currentBook && ch === currentChapter
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/50 text-foreground hover:bg-primary/20 hover:text-primary",
                    )}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
