/**
 * Live Viewer Page for Mobile & Public Viewers.
 *
 * True live mirror of the church projector preview:
 * - Direct 16:9 proportional stage rendering (identical to desktop preview)
 * - Identical fonts, sizes, weights, shadows, colors, and background themes
 * - Aspect-preserving direct media projection (object-fit: contain, full resolution)
 * - Instant blackout screen synchronization
 * - Strictly view-only (no operator controls, no database searching, no editing)
 * - Completely removes legacy card UI containers and slide badges
 */
import { useEffect, useState, useRef } from "react";
import { useViewerLiveQr } from "../live-qr-client.store";
import { ProjectionRenderer } from "@/components/ProjectionRenderer";
import type { TextOverlay } from "@/lib/broadcast";
import {
  Radio,
  WifiOff,
  Clock,
  Maximize2,
  Minimize2,
  Loader2,
  Smartphone,
  Monitor,
  Copy,
  Check,
} from "lucide-react";

interface LiveViewerPageProps {
  tokenFromQuery?: string;
}

export function LiveViewerPage({ tokenFromQuery }: LiveViewerPageProps) {
  const { token, connectionStatus, liveState, errorMessage, connect, disconnect } =
    useViewerLiveQr();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fontScale, setFontScale] = useState(1);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [copied, setCopied] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fitMode, setFitMode] = useState<"fill" | "stage">(() => {
    if (typeof window !== "undefined") {
      const isMobile = window.innerWidth < 768 || window.innerHeight > window.innerWidth;
      return isMobile ? "fill" : "stage";
    }
    return "fill";
  });
  const mountedRef = useRef(false);

  // Extract token from prop or URL search param (?t=TOKEN)
  const activeToken =
    tokenFromQuery ||
    (typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("t") || ""
      : "");

  useEffect(() => {
    if (activeToken) {
      void connect(activeToken);
    }
  }, [activeToken, connect]);

  // Clean disconnect only when component leaves DOM
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/live")) {
        void disconnect();
      }
    };
  }, [disconnect]);

  // Track fullscreen changes
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  };

  // ── EXPIRED OR INVALID SESSION ──────────────────────────────────────────────
  if (connectionStatus === "expired" || connectionStatus === "invalid") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-black px-4 text-center text-white select-none">
        <div className="w-full max-w-sm rounded-2xl border border-red-500/20 bg-neutral-900/90 p-8 backdrop-blur-md shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400">
            <Clock className="h-7 w-7" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-white">Live Link Expired</h1>
          <p className="mt-2 text-xs text-neutral-400 leading-relaxed">
            {errorMessage ||
              "This live projection link is no longer active. Please scan a fresh QR code from the projection operator."}
          </p>
        </div>
      </div>
    );
  }

  // ── MISSING TOKEN STATE ────────────────────────────────────────────────────
  if (!activeToken) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-black px-4 text-center text-white select-none">
        <div className="w-full max-w-sm rounded-2xl border border-neutral-800 bg-neutral-900/90 p-8 backdrop-blur-md shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/15 border border-sky-500/30 text-sky-400">
            <Radio className="h-7 w-7 animate-pulse" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-white">VersoLyn Live</h1>
          <p className="mt-2 text-xs text-neutral-400">
            Please scan a valid Live Projection QR code to watch the livestream mirror.
          </p>
        </div>
      </div>
    );
  }

  // ── SYNTHESIZE TEXT OVERLAY (FALLBACK FOR LEGACY OR PARTIAL PAYLOADS) ───────
  const rawOverlay = liveState?.textOverlay;
  let textOverlay: TextOverlay | null = null;

  if (rawOverlay && (rawOverlay.text || rawOverlay.textTa || rawOverlay.textEn || rawOverlay.reference)) {
    const rawText = rawOverlay.text || rawOverlay.textTa || rawOverlay.textEn || "";
    textOverlay = {
      ...rawOverlay,
      text: rawOverlay.text || rawText,
      textTa: rawOverlay.textTa || (rawOverlay.mode === "ta" || !rawOverlay.mode ? rawText : undefined),
      textEn: rawOverlay.textEn || (rawOverlay.mode === "en" ? rawText : undefined),
    };
  } else if (liveState?.type === "song_slide" && liveState.lines && liveState.lines.length > 0) {
    const joined = liveState.lines.join("\n");
    textOverlay = {
      reference: "",
      referenceEn: "",
      referenceTa: "",
      text: joined,
      textEn: "",
      textTa: joined,
      translation: "",
      mode: "ta",
      kind: "song_slide",
    };
  } else if (liveState?.type === "bible_verse" && (liveState.verseText || liveState.textContent)) {
    const vt = liveState.verseText || liveState.textContent || "";
    textOverlay = {
      reference: liveState.reference || liveState.title,
      text: vt,
      textTa: vt,
      translation: liveState.translation || "Bible",
      kind: "bible_verse",
    };
  } else if (liveState?.textContent) {
    textOverlay = {
      reference: liveState.title,
      text: liveState.textContent,
      textTa: liveState.textContent,
      kind: liveState.type as any,
    };
  }

  const mediaUrl = liveState?.mediaUrl || liveState?.imageDataUrl || null;
  const isBlack = Boolean(liveState?.blackScreen);

  // Screen Wake Lock: Keep phone screen awake during live service
  useEffect(() => {
    let wakeLock: any = null;
    const requestWakeLock = async () => {
      try {
        if ("wakeLock" in navigator) {
          wakeLock = await (navigator as any).wakeLock.request("screen");
        }
      } catch {
        // Ignore
      }
    };
    void requestWakeLock();
    return () => {
      wakeLock?.release?.().catch(() => {});
    };
  }, []);

  const revealControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setControlsVisible(false), 3500);
  };

  useEffect(() => {
    revealControls();
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  const copyVerse = () => {
    if (!textOverlay?.text) return;
    const payload = textOverlay.reference
      ? `${textOverlay.reference}\n${textOverlay.text}`
      : textOverlay.text;
    void navigator.clipboard?.writeText(payload).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div
      onMouseMove={revealControls}
      onTouchStart={revealControls}
      onClick={revealControls}
      className="relative h-screen w-screen bg-black text-white select-none overflow-hidden flex items-center justify-center"
    >
      {/* ── LIVE PROJECTION MIRROR CANVAS (EDGE-TO-EDGE, TRUE 1:1 PROJECTION MIRROR) ───────── */}
      <div
        className="h-full w-full flex items-center justify-center transition-transform duration-150"
        style={fontScale !== 1 ? { zoom: fontScale } : undefined}
      >
        <ProjectionRenderer
          textOverlay={textOverlay}
          textStyle={liveState?.textStyle}
          groupedStyles={liveState?.groupedStyles}
          logo={liveState?.logo}
          mediaUrl={mediaUrl}
          mediaType={liveState?.mediaType}
          black={isBlack}
          scalingMode={liveState?.scalingMode ?? "auto"}
          fitMode={fitMode}
          idleMessage="VersoLyn"
          className="h-full w-full"
        />
      </div>

      {/* ── SUBTLE STATUS BADGE ──────────────────────────────────────────────────────── */}
      {connectionStatus === "connected" && (
        <div
          className={`absolute top-3 left-3 z-50 pointer-events-none flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-semibold tracking-wider text-emerald-400 border border-emerald-500/20 backdrop-blur-md transition-opacity duration-300 select-none shadow-lg ${
            controlsVisible ? "opacity-90" : "opacity-25"
          }`}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
          LIVE
        </div>
      )}
      {connectionStatus === "connecting" && (
        <div className="absolute top-3 left-3 z-50 pointer-events-none flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-medium tracking-wide text-sky-400 border border-sky-500/20 backdrop-blur-md opacity-80 transition-opacity select-none shadow-lg">
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          Connecting...
        </div>
      )}

      {/* ── MINIMAL FLOATING CONTROLS (AUTO-HIDE AFTER 3.5S) ────────── */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-3 right-3 z-50 flex items-center gap-1.5 transition-opacity duration-300 ${
          controlsVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
      >
        {/* Personal reading scale A-/A+ (phone only, never affects projector) */}
        <div className="flex items-center rounded-full bg-black/60 border border-white/15 backdrop-blur-md overflow-hidden shadow-xl">
          <button
            type="button"
            onClick={() => setFontScale((s) => Math.max(0.85, Number((s - 0.1).toFixed(2))))}
            className="px-2.5 py-1.5 text-[11px] font-bold text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
            title="Smaller text on your phone"
            aria-label="Decrease text size"
          >
            A-
          </button>
          <button
            type="button"
            onClick={() => setFontScale((s) => Math.min(1.4, Number((s + 0.1).toFixed(2))))}
            className="px-2.5 py-1.5 text-[11px] font-bold text-white/80 hover:bg-white/10 hover:text-white border-l border-white/10 cursor-pointer"
            title="Larger text on your phone"
            aria-label="Increase text size"
          >
            A+
          </button>
        </div>

        {/* 1-tap Copy Verse / Slide */}
        {textOverlay?.text && (
          <button
            type="button"
            onClick={copyVerse}
            className="h-8 w-8 rounded-full bg-black/60 hover:bg-black/85 border border-white/15 text-white/80 hover:text-white backdrop-blur-md flex items-center justify-center transition cursor-pointer shadow-xl"
            title="Copy current verse / text"
            aria-label="Copy current text"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        {/* Toggle between Phone Full Screen Fit and 16:9 Stage Mirror */}
        <button
          type="button"
          onClick={() => setFitMode((m) => (m === "fill" ? "stage" : "fill"))}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 hover:bg-black/85 border border-white/15 text-[11px] font-medium text-white/80 hover:text-white backdrop-blur-md transition-all shadow-xl active:scale-95 cursor-pointer"
          title={fitMode === "fill" ? "Switch to 16:9 Projector Mirror" : "Switch to Phone Full Screen"}
        >
          {fitMode === "fill" ? (
            <>
              <Smartphone className="h-3.5 w-3.5 text-sky-400" />
              <span>Phone Fit</span>
            </>
          ) : (
            <>
              <Monitor className="h-3.5 w-3.5 text-amber-400" />
              <span>16:9 Stage</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          className="h-8 w-8 rounded-full bg-black/60 hover:bg-black/85 border border-white/15 text-white/70 hover:text-white backdrop-blur-md flex items-center justify-center transition-all cursor-pointer shadow-xl active:scale-95"
          title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
          aria-label="Toggle fullscreen"
        >
          {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}
