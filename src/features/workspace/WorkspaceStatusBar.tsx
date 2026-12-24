import { useEffect, useState } from "react";
import {
  Cloud,
  History,
  ListOrdered,
  Monitor,
  Radio,
  Smartphone,
  Sparkles,
  Timer,
} from "lucide-react";
import { useProjection } from "@/stores/projection.store";
import { useHostRemote } from "@/features/remote/remote-host.store";
import { useHostLiveQr } from "@/features/live-qr/live-qr-host.store";
import { useRunSheet } from "@/stores/run-sheet.store";
import { formatCountdown, useLiveExtras } from "@/stores/live-extras.store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface Props {
  runSheetOpen: boolean;
  onToggleRunSheet: () => void;
  onOpenStageControls: () => void;
  onOpenSermonNotes: () => void;
  onOpenCloudSync: () => void;
}

export function WorkspaceStatusBar({
  runSheetOpen,
  onToggleRunSheet,
  onOpenStageControls,
  onOpenSermonNotes,
  onOpenCloudSync,
}: Props) {
  const projectorOpen = useProjection((s) => s.projectorOpen);
  const activeOverlay = useProjection((s) => s.state?.textOverlay ?? null);
  const send = useProjection((s) => s.send);
  const remoteCount = useHostRemote((s) => s.session?.connectedDevices.length ?? 0);
  const liveQrActive = useHostLiveQr((s) => Boolean(s.session && !s.isExpired));
  const runSheetCount = useRunSheet((s) => s.items.length);
  const recallHistory = useLiveExtras((s) => s.recallHistory);
  const transition = useLiveExtras((s) => s.transition);
  const countdown = useLiveExtras((s) => s.countdown);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!countdown.running) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [countdown.running]);

  void tick;
  const remaining =
    countdown.running && countdown.targetTs
      ? Math.max(0, Math.ceil((countdown.targetTs - Date.now()) / 1000))
      : countdown.remainingSec;

  const recallPrevious = () => {
    const prev = recallHistory[1] ?? recallHistory[0];
    if (!prev) {
      toast.info("No previous slide to recall yet");
      return;
    }
    send({ type: "LOAD_TEXT", overlay: prev.overlay });
    toast.success(`Recalled: ${prev.label}`);
  };

  const liveSummary = activeOverlay
    ? activeOverlay.reference?.trim() ||
      activeOverlay.text?.split("\n")[0]?.slice(0, 32)?.trim() ||
      ""
    : "";

  return (
    <footer className="flex h-8 shrink-0 items-center justify-between gap-2 border-t border-border bg-muted/40 px-3 text-[11px] text-muted-foreground select-none overflow-x-auto">
      {/* Left: Live Status Indicators */}
      <div className="flex min-w-0 shrink-0 items-center gap-2.5">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 font-medium",
            projectorOpen ? "text-emerald-400" : "text-foreground/70",
          )}
        >
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              projectorOpen ? "bg-emerald-400 animate-pulse" : "bg-muted-foreground/50",
            )}
          />
          {projectorOpen ? "Projector Live" : "Standby"}
        </span>
        {liveSummary && (
          <span
            className="hidden max-w-[200px] truncate rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary md:inline"
            title={liveSummary}
          >
            Live: {liveSummary}
          </span>
        )}
        {remoteCount > 0 && (
          <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
            <Smartphone className="h-3 w-3" /> Remote: {remoteCount}
          </span>
        )}
        {liveQrActive && (
          <span className="inline-flex items-center gap-1 font-medium text-sky-400">
            <Radio className="h-3 w-3" /> Live QR
          </span>
        )}
        {countdown.running && (
          <button
            type="button"
            onClick={onOpenStageControls}
            className="inline-flex cursor-pointer items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 font-mono font-bold text-rose-400"
          >
            <Timer className="h-3 w-3" /> {formatCountdown(remaining)}
          </button>
        )}
        <span className="hidden 2xl:inline text-[10px] opacity-60">
          1–4 Tabs · Alt+1–4 Search · Alt+Z Recall · F9 Projector · B Black
        </span>
      </div>

      {/* Right: Quick Action Buttons */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={recallPrevious}
          title="Recall previous projected slide (Alt+Z)"
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 hover:bg-accent hover:text-foreground"
        >
          <History className="h-3.5 w-3.5" /> Recall
        </button>
        <button
          type="button"
          onClick={onOpenSermonNotes}
          title="Paste sermon outline & auto-extract Bible references"
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 hover:bg-accent hover:text-foreground"
        >
          <Sparkles className="h-3.5 w-3.5" /> Notes
        </button>
        <button
          type="button"
          onClick={onToggleRunSheet}
          title="Toggle unified Sunday Service Run Sheet"
          className={cn(
            "inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 transition",
            runSheetOpen
              ? "bg-primary/15 text-primary font-semibold"
              : "hover:bg-accent hover:text-foreground",
          )}
        >
          <ListOrdered className="h-3.5 w-3.5" />
          Run Sheet{runSheetCount > 0 ? ` (${runSheetCount})` : ""}
        </button>
        <button
          type="button"
          onClick={onOpenStageControls}
          title="Stage Monitor, OBS Lower-Third, Alerts, Countdown & Transitions"
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 hover:bg-accent hover:text-foreground"
        >
          <Monitor className="h-3.5 w-3.5" /> Stage/OBS
          <span className="hidden sm:inline text-[10px] opacity-65 capitalize">({transition})</span>
        </button>
        <button
          type="button"
          onClick={onOpenCloudSync}
          title="Cloud Sync & Team Backup"
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 hover:bg-accent hover:text-foreground"
        >
          <Cloud className="h-3.5 w-3.5" /> Sync
        </button>
      </div>
    </footer>
  );
}
