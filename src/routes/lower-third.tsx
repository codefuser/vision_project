import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useProjection } from "@/stores/projection.store";
import {
  initLiveExtrasChannel,
  useLiveExtras,
  type LowerThirdBgMode,
} from "@/stores/live-extras.store";
import { useStageRelayViewer } from "@/lib/sync/stage-relay";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/lower-third")({
  head: () => ({
    meta: [
      { title: "OBS Lower-Third — VersoLyn" },
      {
        name: "description",
        content: "Transparent / chroma-key lower-third lyric and scripture overlay for OBS & YouTube Live.",
      },
    ],
  }),
  component: LowerThirdPage,
});

const BG_STYLES: Record<LowerThirdBgMode, string> = {
  transparent: "transparent",
  green: "#00b140",
  blue: "#0047bb",
  dark: "#080c16",
};

function LowerThirdPage() {
  const initProjection = useProjection((s) => s.init);
  const state = useProjection((s) => s.state);
  const localBgMode = useLiveExtras((s) => s.lowerThirdBg);
  const setBgMode = useLiveExtras((s) => s.setLowerThirdBg);
  const localTransition = useLiveExtras((s) => s.transition);
  const [showControls, setShowControls] = useState(false);
  const [token] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("t");
  });
  const relay = useStageRelayViewer(token);

  const bgMode = token && relay.remote ? relay.remote.lowerThirdBg : localBgMode;
  const transition = token && relay.remote ? relay.remote.transition : localTransition;

  useEffect(() => {
    initProjection();
    initLiveExtrasChannel();
    document.body.style.background = "transparent";
    document.documentElement.style.background = "transparent";
    return () => {
      document.body.style.background = "";
      document.documentElement.style.background = "";
    };
  }, [initProjection]);

  const isBlack = token && relay.remote ? relay.remote.black : Boolean(state?.black);
  const rawOverlay = token && relay.remote ? relay.remote.overlay : (state?.textOverlay ?? null);
  const overlay = isBlack ? null : rawOverlay;
  const ref = overlay?.reference || overlay?.referenceEn || overlay?.referenceTa || "";
  const primary = overlay?.textTa || overlay?.text || overlay?.textEn || "";
  const secondary =
    overlay?.mode === "both" && overlay?.textEn && overlay?.textTa ? overlay.textEn : "";

  const animClass =
    transition === "fade"
      ? "vp-slide-fade"
      : transition === "slide"
        ? "vp-slide-up"
        : transition === "blur"
          ? "vp-slide-blur"
          : "";

  const contentKey = `${ref}::${primary}::${secondary}`;

  return (
    <div
      className="relative flex h-screen w-screen flex-col justify-end overflow-hidden p-8"
      style={{ backgroundColor: BG_STYLES[bgMode] }}
      onMouseEnter={() => setShowControls(true)}
      onMouseLeave={() => setShowControls(false)}
    >
      {/* Subtle hover controls (invisible during OBS capture when cursor is outside) */}
      <div
        className={cn(
          "fixed right-4 top-4 z-50 flex items-center gap-1 rounded-lg border border-white/20 bg-black/75 p-1 text-xs text-white backdrop-blur transition-opacity",
          showControls ? "opacity-100" : "opacity-0 pointer-events-none",
        )}
      >
        {(
          [
            { id: "transparent", label: "Transparent" },
            { id: "green", label: "Green Key" },
            { id: "blue", label: "Blue Key" },
            { id: "dark", label: "Dark" },
          ] as { id: LowerThirdBgMode; label: string }[]
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setBgMode(opt.id)}
            className={cn(
              "cursor-pointer rounded px-2 py-1 text-[11px] font-medium transition",
              bgMode === opt.id ? "bg-primary text-primary-foreground" : "hover:bg-white/10",
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Lower-Third Banner */}
      {overlay && (primary || secondary) && (
        <div
          key={contentKey}
          className={cn(
            "mx-auto w-full max-w-5xl rounded-2xl border border-white/15 bg-gradient-to-r from-[#0b1224]/92 via-[#101a33]/92 to-[#0b1224]/92 px-8 py-5 shadow-2xl backdrop-blur-md",
            animClass,
          )}
        >
          {ref && (
            <div className="mb-1.5 inline-flex items-center gap-2 rounded-full bg-amber-400/20 px-3 py-0.5 text-sm font-bold tracking-wide text-amber-300">
              {ref}
            </div>
          )}
          <div className="whitespace-pre-wrap text-center text-3xl font-bold leading-snug text-white drop-shadow">
            {primary}
          </div>
          {secondary && (
            <div className="mt-2 whitespace-pre-wrap border-t border-white/15 pt-2 text-center text-xl font-medium leading-snug text-slate-200">
              {secondary}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
