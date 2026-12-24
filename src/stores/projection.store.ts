import { createElement } from "react";
import { create } from "zustand";
import {
  DEFAULT_GROUPED_STYLES,
  getChannel,
  type ProjectionCommand,
  type ProjectionState,
} from "@/lib/broadcast";
import {
  buildPopupFeatures,
  getCachedProjectorScreen,
  getDisplayDiagnostics,
  moveWindowToScreen,
  pickProjectorScreen,
  requestScreenDetails,
  type ScreenInfo,
} from "@/lib/display/screen-manager";
import { logger } from "@/lib/logger";
import { toast } from "sonner";

const PREFERRED_SCREEN_KEY = "projector.preferredScreenId";
let closePollTimer: ReturnType<typeof setInterval> | null = null;

export interface OpenProjectorResult {
  ok: boolean;
  window: Window | null;
  screen: ScreenInfo | null;
  reason?: "popup-blocked" | "no-screens" | "permission-denied" | "unsupported" | "already-open";
  message?: string;
}

interface ProjectionStore {
  projectorOpen: boolean;
  windowRef: Window | null;
  channel: BroadcastChannel | null;
  state: ProjectionState | null;
  lastScreen: ScreenInfo | null;
  init: () => void;
  openProjector: (preferredScreenId?: string | null) => Promise<OpenProjectorResult>;
  closeProjector: () => void;
  send: (cmd: ProjectionCommand) => void;
}

export const useProjection = create<ProjectionStore>((set, get) => ({
  projectorOpen: false,
  windowRef: null,
  channel: null,
  state: null,
  lastScreen: null,
  init: () => {
    if (get().channel) return;
    const ch = getChannel();
    ch.onmessage = (ev) => {
      const data = ev.data;
      if (data?.type === "STATE") set({ state: data as ProjectionState });
      if (data?.type === "PROJECTOR_OPEN") {
        toast.dismiss("projector-popup-blocked");
        set({ projectorOpen: true });
      }
      if (data?.type === "PROJECTOR_CLOSED")
        set({ projectorOpen: false, windowRef: null, state: null });
    };
    set({ channel: ch });
  },
  openProjector: async (preferredScreenId?: string | null): Promise<OpenProjectorResult> => {
    if (typeof window === "undefined") {
      return { ok: false, window: null, screen: null, reason: "unsupported" };
    }

    const existing = get().windowRef;
    if (existing && !existing.closed) {
      existing.focus();
      return { ok: true, window: existing, screen: get().lastScreen, reason: "already-open" };
    }

    const explicitPreferred = typeof preferredScreenId === "string" ? preferredScreenId : null;
    const preferred =
      explicitPreferred ??
      (typeof localStorage !== "undefined" ? localStorage.getItem(PREFERRED_SCREEN_KEY) : null);

    // 1. Open the popup SYNCHRONOUSLY inside the user click gesture (zero awaits
    //    before window.open). On hosted HTTPS origins where window-management
    //    permission has not been granted yet, awaiting getScreenDetails() or
    //    permissions.query() first expires transient activation and causes
    //    browsers to silently block the popup.
    const cachedScreen = getCachedProjectorScreen(preferred);
    const features = buildPopupFeatures(cachedScreen);
    const popupUrl = `${window.location.origin}/project?projector=1`;
    let w: Window | null = null;
    try {
      w = window.open(popupUrl, "church-projector", features);
    } catch (e) {
      logger.error("window.open threw for projector popup", e);
    }
    // Some browsers/extensions block sized `popup=yes` windows while allowing
    // a plain tab opened via window.open(url, name).
    if (!w || w.closed) {
      logger.warn("Sized projector popup blocked; retrying as standard tab", {
        returnedNull: w === null,
        immediatelyClosed: Boolean(w?.closed),
      });
      try {
        w = window.open(popupUrl, "church-projector");
      } catch (e) {
        logger.error("window.open tab fallback threw for projector", e);
      }
    }
    if (!w || w.closed) {
      const message =
        "Projector popup was blocked. Allow popups in Site Settings (left of the URL) or open the projector in a new tab.";
      logger.error("Projector popup blocked by browser", {
        url: popupUrl,
        returnedNull: w === null,
        immediatelyClosed: Boolean(w?.closed),
      });
      toast.error("Projector popup was blocked", {
        id: "projector-popup-blocked",
        duration: 15000,
        description: createElement(
          "div",
          { className: "mt-1 flex flex-col gap-2 text-xs leading-snug" },
          createElement(
            "span",
            null,
            "Your browser or an extension blocked window.open(). Allow popups in Site Settings (icon left of URL), or click below to open it directly in a tab:",
          ),
          createElement(
            "a",
            {
              href: popupUrl,
              target: "church-projector",
              rel: "noopener",
              className:
                "inline-flex w-fit items-center rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-90",
              onClick: () => toast.dismiss("projector-popup-blocked"),
            },
            "Open Projector in New Tab",
          ),
        ),
      });
      return {
        ok: false,
        window: null,
        screen: cachedScreen,
        reason: "popup-blocked",
        message,
      };
    }

    toast.dismiss("projector-popup-blocked");
    set({ windowRef: w, projectorOpen: true, lastScreen: cachedScreen });
    logger.info("Projector opened", {
      screen: cachedScreen?.label ?? "default",
      isPrimary: cachedScreen?.isPrimary,
      size: cachedScreen ? `${cachedScreen.availWidth}x${cachedScreen.availHeight}` : "default",
    });

    // 2. Request/refresh Window Management details in the same user gesture
    //    WITHOUT blocking popup creation, then move the popup onto any
    //    external display once resolved.
    let detailsPromise: Promise<unknown>;
    try {
      detailsPromise = requestScreenDetails();
    } catch (e) {
      logger.warn("requestScreenDetails threw", e);
      detailsPromise = Promise.resolve(null);
    }
    void detailsPromise
      .catch((e) => {
        logger.warn("requestScreenDetails rejected", e);
        return null;
      })
      .then(async () => {
        const diag = await getDisplayDiagnostics();
        logger.info("openProjector: display diagnostics", {
          supported: diag.supported,
          permission: diag.permission,
          screens: diag.screenCount,
          warnings: diag.warnings,
        });
        const targetScreen = pickProjectorScreen(diag, preferred);
        if (!targetScreen || w.closed) return;
        set({ lastScreen: targetScreen });
        if (!targetScreen.isPrimary) {
          setTimeout(() => moveWindowToScreen(w, targetScreen), 250);
        }
      });

    // 3. Poll for close.
    if (closePollTimer) clearInterval(closePollTimer);
    closePollTimer = setInterval(() => {
      if (w.closed) {
        if (closePollTimer) {
          clearInterval(closePollTimer);
          closePollTimer = null;
        }
        set({ projectorOpen: false, windowRef: null, state: null });
        logger.info("Projector window closed");
      }
    }, 500);

    return { ok: true, window: w, screen: cachedScreen };
  },
  closeProjector: () => {
    if (closePollTimer) {
      clearInterval(closePollTimer);
      closePollTimer = null;
    }
    get().windowRef?.close();
    set({ projectorOpen: false, windowRef: null, state: null });
  },
  send: (cmd) => {
    // Optimistically reflect transport commands in the local state so the
    // Preview window reacts instantly without waiting for the projector to
    // echo back a STATE frame. The authoritative STATE follow-up will
    // overwrite this within a frame or two.
    const cur = get().state ?? {
      type: "STATE" as const,
      mode: "idle" as const,
      currentMediaId: null,
      index: 0,
      total: 0,
      playing: false,
      black: false,
      muted: false,
      volume: 1,
    };
    let next = cur;
    switch (cmd.type) {
      case "LOAD":
          next = {
            ...cur,
            mode: "single",
            currentMediaId: cmd.mediaId,
            index: 0,
            total: 1,
            textOverlay: null,
            black: false,
            playing: true,
          };
          break;
        case "LOAD_PLAYLIST":
          next = {
            ...cur,
            mode: "slideshow",
            currentMediaId: null,
            index: cmd.startIndex ?? 0,
            textOverlay: null,
            black: false,
            playing: true,
          };
          break;
        case "LOAD_TEXT":
          next = {
            ...cur,
            mode: "text",
            currentMediaId: null,
            index: 0,
            total: 0,
            playing: false,
            black: false,
            textOverlay: cmd.overlay,
            textStyle: cmd.style ?? cur.textStyle,
            groupedStyles: cmd.styles ?? cur.groupedStyles,
          };
          break;
        case "UPDATE_TEXT_STYLE":
          next = { ...cur, textStyle: cmd.style };
          break;
        case "UPDATE_STYLES":
          next = { ...cur, groupedStyles: cmd.styles };
          break;
        case "UPDATE_BACKGROUND":
          next = {
            ...cur,
            groupedStyles: {
              ...(cur.groupedStyles ?? DEFAULT_GROUPED_STYLES),
              background: cmd.background,
            },
          };
          break;
        case "UPDATE_LOGO":
          next = { ...cur, logo: cmd.logo };
          break;
        case "UPDATE_SCALING":
          next = { ...cur, projectionScaling: cmd.mode };
          break;
        case "PLAY":
          next = { ...cur, playing: true };
          break;
        case "PAUSE":
          next = { ...cur, playing: false };
          break;
        case "STOP":
          next = {
            ...cur,
            playing: false,
            mode: "idle",
            currentMediaId: null,
            index: 0,
            total: 0,
            textOverlay: null,
          };
          break;
        case "BLACK":
          next = { ...cur, black: cmd.value };
          break;
        case "MUTE":
          next = { ...cur, muted: cmd.value };
          break;
        case "VOLUME":
          next = { ...cur, volume: cmd.value };
          break;
        case "RATE":
          next = { ...cur, playbackRate: cmd.value };
          break;
        case "LOOP":
          next = { ...cur, loop: cmd.value };
          break;
      }
      if (next !== cur) set({ state: next });
      get().channel?.postMessage(cmd);
    },
  }));
