import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Bell, Clock, Maximize2, Minimize2, Minus, Plus, Timer, Wifi, X } from "lucide-react";
import { useProjection } from "@/stores/projection.store";
import {
  formatCountdown,
  initLiveExtrasChannel,
  useLiveExtras,
} from "@/stores/live-extras.store";
import { useStageRelayViewer } from "@/lib/sync/stage-relay";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/stage")({
  head: () => ({
    meta: [
      { title: "Stage Monitor — VersoLyn" },
      { name: "description", content: "Confidence monitor for pastors and worship team." },
    ],
  }),
  component: StageMonitorPage,
});

function StageMonitorPage() {
  const initProjection = useProjection((s) => s.init);
  const state = useProjection((s) => s.state);
  const localStageAlert = useLiveExtras((s) => s.stageAlert);
  const clearStageAlert = useLiveExtras((s) => s.clearStageAlert);
  const localNextSlidePreview = useLiveExtras((s) => s.nextSlidePreview);
  const localCountdown = useLiveExtras((s) => s.countdown);

  const [token] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("t");
  });
  const relay = useStageRelayViewer(token);

  const stageAlert = token && relay.remote ? relay.remote.stageAlert : localStageAlert;
  const nextSlidePreview =
    token && relay.remote ? relay.remote.nextSlidePreview : localNextSlidePreview;
  const countdown = token && relay.remote ? relay.remote.countdown : localCountdown;

  const [now, setNow] = useState(() => new Date());
  const [fontScale, setFontScale] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    initProjection();
    initLiveExtrasChannel();
  }, [initProjection]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 500);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

  const overlay = token && relay.remote ? relay.remote.overlay : (state?.textOverlay ?? null);
  const isBlack = token && relay.remote ? relay.remote.black : Boolean(state?.black);

  const remainingSec =
    countdown.running && countdown.targetTs
      ? Math.max(0, Math.ceil((countdown.targetTs - now.getTime()) / 1000))
      : countdown.remainingSec;
  const showCountdown = countdown.running || (remainingSec > 0 && remainingSec < countdown.durationSec);
  const isUrgent = showCountdown && remainingSec <= 60;

  const currentRef =
    overlay?.reference || overlay?.referenceEn || overlay?.referenceTa || "";
  const currentBodyPrimary =
    overlay?.textTa || overlay?.text || overlay?.textEn || "";
  const currentBodySecondary =
    overlay?.mode === "both" && overlay?.textEn && overlay?.textTa ? overlay.textEn : "";

  const timeStr = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#05070c] text-white select-none">
      {/* Top Status Strip */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-[#0b0f19] px-5">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider",
              isBlack
                ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                : overlay
                  ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                  : "bg-slate-800 text-slate-400 border border-slate-700",
            )}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                isBlack ? "bg-rose-400" : overlay ? "bg-emerald-400 animate-pulse" : "bg-slate-500",
              )}
            />
            {isBlack ? "Black Screen" : overlay ? "Live" : "Standby"}
          </span>

          {token && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                relay.connected
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/15 text-amber-300",
              )}
            >
              <Wifi className="h-3 w-3" />
              {relay.connected ? "Wi-Fi Live" : "Connecting"}
            </span>
          )}

          {currentRef && (
            <span className="truncate text-lg font-bold text-amber-300">{currentRef}</span>
          )}
        </div>

        <div className="flex items-center gap-4">
          {showCountdown && (
            <div
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-3 py-1 font-mono text-2xl font-extrabold",
                isUrgent
                  ? "animate-pulse border-rose-500/60 bg-rose-500/20 text-rose-300"
                  : "border-sky-500/40 bg-sky-500/15 text-sky-300",
              )}
            >
              <Timer className="h-5 w-5" />
              {formatCountdown(remainingSec)}
            </div>
          )}

          <div className="inline-flex items-center gap-2 font-mono text-2xl font-bold text-slate-200">
            <Clock className="h-5 w-5 text-slate-400" />
            {timeStr}
          </div>

          <div className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 p-0.5">
            <button
              type="button"
              onClick={() => setFontScale((s) => Math.max(0.6, +(s - 0.1).toFixed(1)))}
              title="Smaller text"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded hover:bg-white/10"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setFontScale((s) => Math.min(1.8, +(s + 0.1).toFixed(1)))}
              title="Larger text"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded hover:bg-white/10"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Toggle fullscreen"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded hover:bg-white/10"
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Stage / Nursery Alert Banner */}
      {stageAlert && (
        <div
          className={cn(
            "flex shrink-0 items-center justify-between gap-4 px-6 py-3 text-xl font-bold tracking-wide",
            stageAlert.kind === "nursery"
              ? "bg-amber-500 text-black"
              : stageAlert.kind === "warning"
                ? "bg-rose-600 text-white"
                : "bg-sky-600 text-white",
          )}
        >
          <div className="flex items-center gap-3">
            <Bell className="h-6 w-6 shrink-0" />
            <span>
              {stageAlert.kind === "nursery" ? "NURSERY ALERT: " : ""}
              {stageAlert.message}
            </span>
          </div>
          <button
            type="button"
            onClick={clearStageAlert}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-black/20 hover:bg-black/40"
            title="Dismiss alert"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Main Current Slide Area */}
      <main className="flex min-h-0 flex-1 flex-col justify-center px-10 py-6">
        {currentBodyPrimary ? (
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 text-center">
            <p
              className="whitespace-pre-wrap font-semibold leading-snug text-white"
              style={{ fontSize: `${Math.round(52 * fontScale)}px` }}
            >
              {currentBodyPrimary}
            </p>
            {currentBodySecondary && (
              <p
                className="whitespace-pre-wrap border-t border-white/15 pt-4 font-medium leading-snug text-amber-200/90"
                style={{ fontSize: `${Math.round(36 * fontScale)}px` }}
              >
                {currentBodySecondary}
              </p>
            )}
          </div>
        ) : (
          <div className="text-center text-3xl font-medium text-slate-600">
            Waiting for projection…
          </div>
        )}
      </main>

      {/* Next Slide Preview Strip */}
      <footer className="shrink-0 border-t border-white/10 bg-[#0b0f19] px-6 py-4">
        <div className="mx-auto flex max-w-6xl items-start gap-4">
          <span className="mt-1 shrink-0 rounded bg-emerald-500/20 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-400">
            Next
          </span>
          {nextSlidePreview ? (
            <div className="min-w-0 flex-1">
              {nextSlidePreview.label && (
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  {nextSlidePreview.label}
                </div>
              )}
              <p className="line-clamp-2 whitespace-pre-wrap text-2xl font-medium text-slate-300">
                {nextSlidePreview.text}
              </p>
            </div>
          ) : (
            <span className="text-lg text-slate-600">No upcoming slide queued</span>
          )}
        </div>
      </footer>
    </div>
  );
}
