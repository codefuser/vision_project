import { useEffect, useState } from "react";
import {
  Bell,
  Copy,
  ExternalLink,
  Monitor,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Timer,
  Tv,
  Wifi,
} from "lucide-react";
import QRCode from "qrcode";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  formatCountdown,
  useLiveExtras,
  type SlideTransitionMode,
  type StageAlertKind,
} from "@/stores/live-extras.store";
import {
  regenerateStageRelayToken,
  startStageRelay,
  stopStageRelay,
} from "@/lib/sync/stage-relay";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export function StageAndCountdownDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const stageAlert = useLiveExtras((s) => s.stageAlert);
  const setStageAlert = useLiveExtras((s) => s.setStageAlert);
  const clearStageAlert = useLiveExtras((s) => s.clearStageAlert);
  const countdown = useLiveExtras((s) => s.countdown);
  const startCountdown = useLiveExtras((s) => s.startCountdown);
  const pauseCountdown = useLiveExtras((s) => s.pauseCountdown);
  const resetCountdown = useLiveExtras((s) => s.resetCountdown);
  const setCountdownProjectToMain = useLiveExtras((s) => s.setCountdownProjectToMain);
  const transition = useLiveExtras((s) => s.transition);
  const setTransition = useLiveExtras((s) => s.setTransition);
  const autoSplitLongVerses = useLiveExtras((s) => s.autoSplitLongVerses);
  const setAutoSplitLongVerses = useLiveExtras((s) => s.setAutoSplitLongVerses);
  const relayActive = useLiveExtras((s) => s.relayActive);
  const relayToken = useLiveExtras((s) => s.relayToken);

  const [alertText, setAlertText] = useState("");
  const [alertKind, setAlertKind] = useState<StageAlertKind>("info");
  const [timerLabel, setTimerLabel] = useState(countdown.label);
  const [customMins, setCustomMins] = useState(5);
  const [tick, setTick] = useState(0);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);

  const stagePath = relayActive && relayToken ? `/stage?t=${relayToken}` : "/stage";
  const lowerThirdPath =
    relayActive && relayToken ? `/lower-third?t=${relayToken}` : "/lower-third";

  useEffect(() => {
    if (!showQr || !relayActive || !relayToken || typeof window === "undefined") {
      setQrUrl(null);
      return;
    }
    const url = `${window.location.origin}/stage?t=${relayToken}`;
    void QRCode.toDataURL(url, { width: 160, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(null));
  }, [showQr, relayActive, relayToken]);

  useEffect(() => {
    if (!open || !countdown.running) return;
    const id = setInterval(() => setTick((t) => t + 1), 500);
    return () => clearInterval(id);
  }, [open, countdown.running]);

  void tick;
  const remaining =
    countdown.running && countdown.targetTs
      ? Math.max(0, Math.ceil((countdown.targetTs - Date.now()) / 1000))
      : countdown.remainingSec;

  const openRoute = (path: string) => {
    window.open(path, "_blank", "noopener,noreferrer");
  };
  const copyRoute = async (path: string) => {
    const url = `${window.location.origin}${path}`;
    await navigator.clipboard.writeText(url);
    toast.success(`Copied ${url}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Monitor className="h-4 w-4 text-primary" />
            Stage Monitor, OBS Lower-Third & Live Controls
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {/* Output Windows */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-border bg-muted/20 p-2.5">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <Monitor className="h-3.5 w-3.5 text-emerald-400" /> Stage Monitor
              </div>
              <p className="mb-2 text-[10px] text-muted-foreground">
                Current/next slide, clock, timer & alerts for pastors.
              </p>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => openRoute(stagePath)}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground"
                >
                  <ExternalLink className="h-3 w-3" /> Open
                </button>
                <button
                  type="button"
                  onClick={() => void copyRoute(stagePath)}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-border bg-background hover:bg-accent"
                  title="Copy Stage Monitor URL"
                >
                  <Copy className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/20 p-2.5">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <Tv className="h-3.5 w-3.5 text-sky-400" /> OBS Lower-Third
              </div>
              <p className="mb-2 text-[10px] text-muted-foreground">
                Transparent / chroma-key overlay for YouTube Live.
              </p>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => openRoute(lowerThirdPath)}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground"
                >
                  <ExternalLink className="h-3 w-3" /> Open
                </button>
                <button
                  type="button"
                  onClick={() => void copyRoute(lowerThirdPath)}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-border bg-background hover:bg-accent"
                  title="Copy Lower-Third URL"
                >
                  <Copy className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>

          {/* Wireless Cross-Device Relay (Wi-Fi iPad / Separate OBS PC) */}
          <div className="space-y-2 rounded-lg border border-border bg-muted/15 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Wifi className={cn("h-3.5 w-3.5", relayActive ? "text-emerald-400" : "text-muted-foreground")} />
                <span className="font-semibold">Wireless Wi-Fi Relay</span>
                <span className="text-[10px] text-muted-foreground">
                  {relayActive ? "(iPad / OBS PC active)" : "(same laptop only)"}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {relayActive && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowQr((v) => !v)}
                      title="Show Stage Monitor QR code"
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-border bg-background hover:bg-accent"
                    >
                      <QrCode className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        regenerateStageRelayToken();
                        toast.success("Generated new wireless link token");
                      }}
                      title="Rotate link token"
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-border bg-background hover:bg-accent"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (relayActive) {
                      stopStageRelay();
                      toast.info("Wireless relay stopped");
                    } else {
                      startStageRelay();
                      setShowQr(true);
                      toast.success("Wireless relay enabled for /stage & /lower-third");
                    }
                  }}
                  className={cn(
                    "cursor-pointer rounded px-2.5 py-1 text-[10px] font-semibold transition",
                    relayActive
                      ? "bg-destructive/15 text-destructive hover:bg-destructive/25"
                      : "bg-emerald-500 text-black hover:bg-emerald-400",
                  )}
                >
                  {relayActive ? "Stop" : "Enable"}
                </button>
              </div>
            </div>
            {relayActive && showQr && qrUrl && (
              <div className="flex items-center gap-3 rounded-md border border-border bg-background p-2">
                <img src={qrUrl} alt="Stage Monitor QR" className="h-24 w-24 rounded bg-white p-1" />
                <div className="min-w-0 flex-1 space-y-1 text-[10px] text-muted-foreground">
                  <div className="font-semibold text-foreground">Scan on Pastor/Stage Phone or iPad</div>
                  <div className="truncate font-mono text-primary">{stagePath}</div>
                  <div className="truncate font-mono">{lowerThirdPath}</div>
                </div>
              </div>
            )}
          </div>

          {/* Stage Alert / Nursery Alert */}
          <div className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Bell className="h-3.5 w-3.5 text-amber-400" /> Stage / Nursery Alert
              </span>
              {stageAlert && (
                <button
                  type="button"
                  onClick={clearStageAlert}
                  className="cursor-pointer text-[10px] text-destructive hover:underline"
                >
                  Clear Active Alert
                </button>
              )}
            </div>
            <div className="flex gap-1">
              {(["info", "warning", "nursery"] as StageAlertKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setAlertKind(k)}
                  className={cn(
                    "cursor-pointer rounded border px-2 py-0.5 text-[10px] font-medium capitalize",
                    alertKind === k
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-accent",
                  )}
                >
                  {k === "nursery" ? "Nursery" : k === "warning" ? "Urgent" : "Message"}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <input
                value={alertText}
                onChange={(e) => setAlertText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && alertText.trim()) {
                    setStageAlert(alertText, alertKind);
                    toast.success("Sent to Stage Monitor");
                  }
                }}
                placeholder="e.g. Mic 2 battery low / Parent needed in Room B"
                className="h-8 flex-1 rounded border border-border bg-background px-2 text-xs outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={() => {
                  if (!alertText.trim()) return;
                  setStageAlert(alertText, alertKind);
                  toast.success("Sent to Stage Monitor");
                }}
                className="cursor-pointer rounded bg-primary px-3 text-xs font-semibold text-primary-foreground"
              >
                Send
              </button>
            </div>
          </div>

          {/* Countdown Timer */}
          <div className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Timer className="h-3.5 w-3.5 text-rose-400" /> Countdown Timer
              </span>
              <span className="font-mono text-lg font-extrabold text-primary">
                {formatCountdown(remaining)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[5, 10, 15].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setCustomMins(m);
                    startCountdown(m * 60, timerLabel, countdown.projectToMain);
                  }}
                  className="cursor-pointer rounded border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:bg-accent"
                >
                  {m} min
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={180}
                value={customMins}
                onChange={(e) => setCustomMins(Number(e.target.value))}
                className="h-7 w-14 rounded border border-border bg-background px-2 text-[11px]"
              />
              <button
                type="button"
                onClick={() =>
                  countdown.running
                    ? pauseCountdown()
                    : startCountdown(
                        remaining > 0 ? remaining : customMins * 60,
                        timerLabel,
                        countdown.projectToMain,
                      )
                }
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground"
              >
                {countdown.running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {countdown.running ? "Pause" : "Start"}
              </button>
              <button
                type="button"
                onClick={resetCountdown}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-border bg-background hover:bg-accent"
                title="Reset timer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={timerLabel}
                onChange={(e) => setTimerLabel(e.target.value)}
                placeholder="Label (e.g. Service starts in)"
                className="h-7 flex-1 rounded border border-border bg-background px-2 text-[11px]"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={countdown.projectToMain}
                  onChange={(e) => setCountdownProjectToMain(e.target.checked)}
                />
                Show on projector
              </label>
            </div>
          </div>

          {/* Slide Transition & Auto-Split */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 font-semibold">
                <Sparkles className="h-3.5 w-3.5 text-primary" /> Slide Transition
              </div>
              <div className="flex gap-1">
                {(["none", "fade", "slide", "blur"] as SlideTransitionMode[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTransition(t)}
                    className={cn(
                      "cursor-pointer rounded border px-2 py-0.5 text-[10px] font-medium capitalize",
                      transition === t
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-accent",
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px]">
              <input
                type="checkbox"
                checked={autoSplitLongVerses}
                onChange={(e) => setAutoSplitLongVerses(e.target.checked)}
              />
              Auto-split long Bible verses
            </label>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
