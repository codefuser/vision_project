import { useRef, useState } from "react";
import { BookOpen, Check, Trash2, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parseBibleFile, useBibleVersions } from "@/stores/bible-versions.store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export function BibleVersionsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const versions = useBibleVersions((s) => s.versions);
  const activeCustomId = useBibleVersions((s) => s.activeCustomId);
  const setActiveCustomId = useBibleVersions((s) => s.setActiveCustomId);
  const importVersion = useBibleVersions((s) => s.importVersion);
  const removeVersion = useBibleVersions((s) => s.removeVersion);

  const [name, setName] = useState("");
  const [lang, setLang] = useState<"en" | "ta">("en");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const data = parseBibleFile(text, file.name);
      const label = name.trim() || file.name.replace(/\.(json|csv)$/i, "");
      const meta = await importVersion(label, lang, data);
      toast.success(`Imported "${meta.name}" (${meta.verseCount.toLocaleString()} verses)`);
      setName("");
    } catch (err) {
      toast.error(`Import failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <BookOpen className="h-4 w-4 text-primary" />
            Offline Multi-Version Bibles
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Built-in Versions
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-border bg-muted/20 p-2">
                <div className="font-semibold">KJV (English)</div>
                <div className="text-[10px] text-muted-foreground">31,102 verses · Offline</div>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-2">
                <div className="font-semibold">BSI தமிழ்</div>
                <div className="text-[10px] text-muted-foreground">31,102 verses · Offline</div>
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border p-3">
            <div className="font-semibold">Import Translation (JSON / CSV)</div>
            <p className="text-[10px] text-muted-foreground">
              Supports CSV (<code>book,chapter,verse,text</code>) or JSON (3D array or array of verse objects). Stored offline in IndexedDB.
            </p>
            <div className="flex gap-1.5">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Version name (e.g. NIV, ESV, IRV)"
                className="h-8 flex-1 rounded border border-border bg-background px-2 text-xs"
              />
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value as "en" | "ta")}
                className="h-8 rounded border border-border bg-background px-2 text-xs"
              >
                <option value="en">EN</option>
                <option value="ta">TA</option>
              </select>
            </div>
            <input ref={fileRef} type="file" accept=".json,.csv" hidden onChange={handleFile} />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded bg-primary text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" /> {busy ? "Importing…" : "Choose JSON or CSV File"}
            </button>
          </div>

          {versions.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Imported Versions ({versions.length})
              </div>
              {versions.map((v) => {
                const isActive = activeCustomId === v.id;
                return (
                  <div
                    key={v.id}
                    className={cn(
                      "flex items-center justify-between rounded-lg border px-2.5 py-2",
                      isActive ? "border-primary bg-primary/10" : "border-border bg-card",
                    )}
                  >
                    <div>
                      <div className="font-semibold">
                        {v.name}{" "}
                        <span className="ml-1 rounded bg-muted px-1 text-[9px] uppercase">
                          {v.lang}
                        </span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {v.verseCount.toLocaleString()} verses
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setActiveCustomId(isActive ? null : v.id)}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[10px] font-medium",
                          isActive
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-background hover:bg-accent",
                        )}
                      >
                        {isActive && <Check className="h-3 w-3" />}
                        {isActive ? "Active" : "Use"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeVersion(v.id)}
                        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
