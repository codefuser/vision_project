import { useRef, useState } from "react";
import { Cloud, CloudDownload, CloudUpload, Copy, Download, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  applySyncSnapshot,
  buildSyncSnapshot,
  pullSnapshotFromCloud,
  pushSnapshotToCloud,
  SYNC_TABLE_SQL,
  type SyncSnapshot,
} from "@/lib/sync/cloud-sync";
import { toast } from "sonner";

export function CloudSyncDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [showSql, setShowSql] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const exportJson = () => {
    const snap = buildSyncSnapshot();
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `versolyn-sync-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Exported sync snapshot JSON");
  };

  const importJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const snap = JSON.parse(await file.text()) as SyncSnapshot;
      applySyncSnapshot(snap);
      toast.success("Imported favorites, song notes & run sheets!");
    } catch (err) {
      toast.error(`Import failed: ${(err as Error).message}`);
    } finally {
      e.target.value = "";
    }
  };

  const handlePush = async () => {
    setBusy(true);
    const res = await pushSnapshotToCloud();
    setBusy(false);
    if (res.ok) {
      toast.success("Synced to cloud!");
    } else {
      if (res.needsTable) setShowSql(true);
      toast.error(res.error || "Cloud push failed");
    }
  };

  const handlePull = async () => {
    setBusy(true);
    const res = await pullSnapshotFromCloud();
    setBusy(false);
    if (res.ok && res.snapshot) {
      applySyncSnapshot(res.snapshot);
      toast.success("Restored latest cloud snapshot!");
    } else {
      if (res.needsTable) setShowSql(true);
      toast.error(res.error || "Cloud pull failed");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Cloud className="h-4 w-4 text-primary" />
            Cloud Sync & Team Backup
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <p className="text-muted-foreground">
            Sync Bible & song favorites, key/capo/BPM notes, saved Run Sheets, and preferences between church laptops.
          </p>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePush()}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-primary px-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              <CloudUpload className="h-4 w-4" /> Push to Cloud
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePull()}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 font-semibold hover:bg-accent disabled:opacity-50"
            >
              <CloudDownload className="h-4 w-4" /> Pull from Cloud
            </button>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Offline File Sync (USB / WhatsApp)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={exportJson}
                className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2 font-medium hover:bg-accent"
              >
                <Download className="h-3.5 w-3.5" /> Export JSON
              </button>
              <input ref={fileRef} type="file" accept=".json" hidden onChange={importJson} />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2 font-medium hover:bg-accent"
              >
                <Upload className="h-3.5 w-3.5" /> Import JSON
              </button>
            </div>
          </div>

          {showSql && (
            <div className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-amber-400">One-time Supabase Table Setup</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(SYNC_TABLE_SQL);
                    toast.success("Copied SQL to clipboard");
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded bg-background px-1.5 py-0.5 text-[10px]"
                >
                  <Copy className="h-3 w-3" /> Copy SQL
                </button>
              </div>
              <pre className="max-h-28 overflow-auto rounded bg-background/80 p-2 text-[10px]">
                {SYNC_TABLE_SQL}
              </pre>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
