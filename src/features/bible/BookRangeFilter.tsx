import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import { TANGLISH_MAP } from "@/lib/bible/tanglish-map";
import type { BibleLang } from "@/lib/bible/loader";
import { cn } from "@/lib/utils";

interface BookSelectProps {
  value?: number;
  placeholder: string;
  lang: BibleLang;
  align?: "left" | "right";
  onChange: (bookIndex?: number) => void;
}

function CustomBookSelect({ value, placeholder, lang, align = "left", onChange }: BookSelectProps) {
  const [open, setOpen] = useState(false);
  const [filterText, setFilterText] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  const selected = value != null ? BIBLE_BOOKS[value] : undefined;
  const label = selected ? (lang === "ta" ? selected.nameTa : selected.name) : placeholder;

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  const filtered = filterText.trim()
    ? BIBLE_BOOKS.filter((b) => {
        const norm = filterText.toLowerCase().trim();
        if (b.name.toLowerCase().includes(norm) || b.nameTa.toLowerCase().includes(norm)) {
          return true;
        }
        if (b.aliases.some((a) => a.includes(norm))) return true;
        const mapped = TANGLISH_MAP[norm];
        if (mapped && (b.nameTa.includes(mapped) || mapped.includes(b.nameTa))) return true;
        for (const [k, v] of Object.entries(TANGLISH_MAP)) {
          if (k.startsWith(norm) && (v === b.nameTa || b.nameTa.includes(v))) return true;
        }
        return false;
      })
    : BIBLE_BOOKS;

  return (
    <div ref={ref} className="relative min-w-[120px] flex-1">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setFilterText("");
        }}
        className={cn(
          "flex h-7 w-full cursor-pointer items-center justify-between gap-1 rounded-md border px-2 text-[11px] transition",
          open || value != null
            ? "border-primary/50 bg-primary/10 text-foreground font-medium"
            : "border-border bg-background text-muted-foreground hover:bg-accent",
        )}
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          className={cn("h-3 w-3 shrink-0 opacity-70 transition-transform", open && "rotate-180")}
        />
      </button>

      {open && (
        <div
          className={cn(
            "absolute top-full z-50 mt-1 w-52 rounded-lg border border-border bg-popover p-1 shadow-xl",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <input
            type="text"
            autoFocus
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={lang === "ta" ? "புத்தகம் / Tanglish…" : "Book / Tanglish…"}
            className="mb-1 h-7 w-full rounded border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
          />
          <div className="max-h-48 overflow-y-auto space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onChange(undefined);
                setOpen(false);
              }}
              className="flex w-full cursor-pointer items-center rounded px-2 py-1 text-left text-[11px] text-muted-foreground hover:bg-accent"
            >
              {placeholder}
            </button>
            {filtered.map((b) => {
              const isSel = b.index === value;
              return (
                <button
                  key={b.index}
                  type="button"
                  onClick={() => {
                    onChange(b.index);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left text-[11px] hover:bg-accent",
                    isSel && "bg-primary/10 text-primary font-medium",
                  )}
                >
                  <span className="truncate">
                    {lang === "ta" ? b.nameTa : b.name}
                    <span className="ml-1 text-[9px] text-muted-foreground">
                      {lang === "ta" ? b.name : b.nameTa}
                    </span>
                  </span>
                  {isSel && <Check className="h-3 w-3 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function BookRangeFilter({
  lang,
  fromBook,
  toBook,
  onChange,
  onClear,
}: {
  lang: BibleLang;
  fromBook?: number;
  toBook?: number;
  onChange: (from?: number, to?: number) => void;
  onClear: () => void;
}) {
  const presets: { label: string; from: number; to: number }[] = [
    { label: "Gospels", from: 39, to: 42 },
    { label: "Psalms", from: 18, to: 18 },
    { label: "Letters", from: 44, to: 64 },
    { label: "OT", from: 0, to: 38 },
    { label: "NT", from: 39, to: 65 },
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/30 px-2 py-1.5">
      <CustomBookSelect
        value={fromBook}
        placeholder={lang === "ta" ? "முதல் புத்தகம்" : "From book"}
        lang={lang}
        onChange={(f) => onChange(f, toBook)}
      />
      <span className="text-[10px] text-muted-foreground">→</span>
      <CustomBookSelect
        value={toBook}
        placeholder={lang === "ta" ? "கடைசி புத்தகம்" : "To book"}
        lang={lang}
        align="right"
        onChange={(t) => onChange(fromBook, t)}
      />
      <div className="flex flex-wrap items-center gap-1">
        {presets.map((p) => {
          const active = fromBook === p.from && toBook === p.to;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange(p.from, p.to)}
              className={cn(
                "cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          );
        })}
        {(fromBook != null || toBook != null) && (
          <button
            type="button"
            onClick={onClear}
            title="Clear book range"
            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
