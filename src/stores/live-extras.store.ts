import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { TextOverlay } from "@/lib/broadcast";
import { createDebouncedStorage } from "@/lib/storage/debounced-storage";

export type SlideTransitionMode = "none" | "fade" | "slide" | "blur";
export type LowerThirdBgMode = "transparent" | "green" | "blue" | "dark";
export type StageAlertKind = "info" | "warning" | "nursery";
export type UiAccent = "default" | "blue" | "indigo" | "emerald" | "amber" | "rose";
export type UiDensity = "comfortable" | "compact";

export interface StageAlert {
  message: string;
  kind: StageAlertKind;
  ts: number;
}

export interface NextSlidePreview {
  label: string;
  text: string;
}

export interface CountdownState {
  label: string;
  durationSec: number;
  targetTs: number | null;
  remainingSec: number;
  running: boolean;
  projectToMain: boolean;
}

export interface RecallEntry {
  overlay: TextOverlay;
  label: string;
  ts: number;
}

interface LiveExtrasData {
  stageAlert: StageAlert | null;
  nextSlidePreview: NextSlidePreview | null;
  countdown: CountdownState;
  transition: SlideTransitionMode;
  autoSplitLongVerses: boolean;
  lowerThirdBg: LowerThirdBgMode;
  recallHistory: RecallEntry[];
  uiAccent: UiAccent;
  uiDensity: UiDensity;
  relayToken: string | null;
  relayActive: boolean;
}

interface LiveExtrasStore extends LiveExtrasData {
  setStageAlert: (message: string, kind?: StageAlertKind) => void;
  clearStageAlert: () => void;
  setNextSlidePreview: (preview: NextSlidePreview | null) => void;
  startCountdown: (durationSec: number, label?: string, projectToMain?: boolean) => void;
  pauseCountdown: () => void;
  resetCountdown: () => void;
  setCountdownProjectToMain: (v: boolean) => void;
  setTransition: (t: SlideTransitionMode) => void;
  setAutoSplitLongVerses: (v: boolean) => void;
  setLowerThirdBg: (bg: LowerThirdBgMode) => void;
  setUiAccent: (accent: UiAccent) => void;
  setUiDensity: (density: UiDensity) => void;
  setRelayState: (active: boolean, token?: string | null) => void;
  pushRecall: (overlay: TextOverlay) => void;
  clearRecall: () => void;
  _applyRemote: (patch: Partial<LiveExtrasData>) => void;
}

const CHANNEL_NAME = "versolyn-live-extras";
let bc: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!bc) {
    try {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = (e: MessageEvent<Partial<LiveExtrasData>>) => {
        if (e.data && typeof e.data === "object") {
          useLiveExtras.getState()._applyRemote(e.data);
        }
      };
    } catch {
      return null;
    }
  }
  return bc;
}

function broadcastPatch(patch: Partial<LiveExtrasData>) {
  try {
    getChannel()?.postMessage(patch);
  } catch {
    /* ignore */
  }
}

export function initLiveExtrasChannel() {
  getChannel();
}

const DEFAULT_COUNTDOWN: CountdownState = {
  label: "Service starts in",
  durationSec: 300,
  targetTs: null,
  remainingSec: 300,
  running: false,
  projectToMain: false,
};

export const useLiveExtras = create<LiveExtrasStore>()(
  persist(
    (set, get) => ({
      stageAlert: null,
      nextSlidePreview: null,
      countdown: { ...DEFAULT_COUNTDOWN },
      transition: "fade",
      autoSplitLongVerses: false,
      lowerThirdBg: "transparent",
      recallHistory: [],
      uiAccent: "default",
      uiDensity: "comfortable",
      relayToken: null,
      relayActive: false,

      setStageAlert: (message, kind = "info") => {
        const clean = message.trim();
        const alert: StageAlert | null = clean ? { message: clean, kind, ts: Date.now() } : null;
        set({ stageAlert: alert });
        broadcastPatch({ stageAlert: alert });
      },

      clearStageAlert: () => {
        set({ stageAlert: null });
        broadcastPatch({ stageAlert: null });
      },

      setNextSlidePreview: (preview) => {
        set({ nextSlidePreview: preview });
        broadcastPatch({ nextSlidePreview: preview });
      },

      startCountdown: (durationSec, label, projectToMain) => {
        const cur = get().countdown;
        const nextDur = Math.max(10, Math.round(durationSec));
        const next: CountdownState = {
          label: label ?? cur.label,
          durationSec: nextDur,
          remainingSec: nextDur,
          targetTs: Date.now() + nextDur * 1000,
          running: true,
          projectToMain: projectToMain ?? cur.projectToMain,
        };
        set({ countdown: next });
        broadcastPatch({ countdown: next });
      },

      pauseCountdown: () => {
        const cur = get().countdown;
        const remaining =
          cur.running && cur.targetTs
            ? Math.max(0, Math.ceil((cur.targetTs - Date.now()) / 1000))
            : cur.remainingSec;
        const next: CountdownState = {
          ...cur,
          running: false,
          targetTs: null,
          remainingSec: remaining,
        };
        set({ countdown: next });
        broadcastPatch({ countdown: next });
      },

      resetCountdown: () => {
        const cur = get().countdown;
        const next: CountdownState = {
          ...cur,
          running: false,
          targetTs: null,
          remainingSec: cur.durationSec,
        };
        set({ countdown: next });
        broadcastPatch({ countdown: next });
      },

      setCountdownProjectToMain: (v) => {
        const next = { ...get().countdown, projectToMain: v };
        set({ countdown: next });
        broadcastPatch({ countdown: next });
      },

      setTransition: (t) => {
        set({ transition: t });
        broadcastPatch({ transition: t });
      },

      setAutoSplitLongVerses: (v) => {
        set({ autoSplitLongVerses: v });
        broadcastPatch({ autoSplitLongVerses: v });
      },

      setLowerThirdBg: (bg) => {
        set({ lowerThirdBg: bg });
        broadcastPatch({ lowerThirdBg: bg });
      },

      setUiAccent: (accent) => set({ uiAccent: accent }),
      setUiDensity: (density) => set({ uiDensity: density }),
      setRelayState: (active, token) =>
        set((s) => ({
          relayActive: active,
          relayToken: token !== undefined ? token : s.relayToken,
        })),

      pushRecall: (overlay) => {
        if (!overlay?.text && !overlay?.textEn && !overlay?.textTa) return;
        const label =
          overlay.reference ||
          overlay.referenceEn ||
          overlay.referenceTa ||
          (overlay.text || overlay.textTa || overlay.textEn || "").slice(0, 36);
        const cur = get().recallHistory;
        // Avoid pushing consecutive exact duplicates
        const top = cur[0];
        if (
          top &&
          top.overlay.reference === overlay.reference &&
          top.overlay.text === overlay.text &&
          top.overlay.textTa === overlay.textTa
        ) {
          return;
        }
        const next: RecallEntry[] = [{ overlay, label, ts: Date.now() }, ...cur].slice(0, 12);
        set({ recallHistory: next });
      },

      clearRecall: () => set({ recallHistory: [] }),

      _applyRemote: (patch) => set(patch),
    }),
    {
      name: "vision-live-extras",
      storage: createJSONStorage(() => createDebouncedStorage(300)),
      version: 1,
      partialize: (s) => ({
        transition: s.transition,
        autoSplitLongVerses: s.autoSplitLongVerses,
        lowerThirdBg: s.lowerThirdBg,
        recallHistory: s.recallHistory,
        uiAccent: s.uiAccent,
        uiDensity: s.uiDensity,
        relayToken: s.relayToken,
        relayActive: s.relayActive,
      }),
    },
  ),
);

export function formatCountdown(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
