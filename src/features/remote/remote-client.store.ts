/**
 * Mobile Remote Client Store.
 * Connects to the host laptop's Supabase Realtime channel,
 * handles cryptographic authentication challenge-response,
 * dispatches touch commands, and syncs live application state bidirectionally.
 */
import { create } from "zustand";
import { supabase } from "@/lib/supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { toast } from "sonner";
import type {
  ActiveRemoteTab,
  RemoteAuthResponsePayload,
  RemoteBroadcastMessage,
  RemoteCommandAction,
  RemoteHostSyncState,
  RemoteRecentItem,
  RemoteRecentVerseItem,
} from "./types";
import { computeAuthProof, generateRandomId } from "./remote-crypto";

const CHANNEL_PREFIX = "vp_remote_";
const CLIENT_ID_KEY = "vp_remote_client_id";
const SAVED_SESSION_KEY = "vp_remote_saved_session";
const REMOTE_MODE_KEY = "vp_remote_mode";

const pendingSongRequests = new Map<string, (results: any[]) => void>();
const pendingSongSlideRequests = new Map<
  string,
  (song: { id: number; title: string; slides: string[]; scale?: string } | null) => void
>();
const pendingVerseRequests = new Map<string, (results: any[]) => void>();
const pendingChapterRequests = new Map<string, (verses: string[]) => void>();

const songSearchCache = new Map<string, any[]>();
const songSlidesCache = new Map<number, { id: number; title: string; slides: string[]; scale?: string }>();
const verseSearchCache = new Map<string, any[]>();
const chapterCache = new Map<string, string[]>();

let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
let isManualDisconnect = false;
let activeConnectId = 0;
let lastCommandSentAt = 0;
let clientRtcPc: RTCPeerConnection | null = null;
let clientRtcDc: RTCDataChannel | null = null;
let clientRtcTimeout: ReturnType<typeof setTimeout> | null = null;

function closeClientRtcPeer() {
  if (clientRtcTimeout) {
    clearTimeout(clientRtcTimeout);
    clientRtcTimeout = null;
  }
  if (clientRtcDc) {
    try { clientRtcDc.close(); } catch {}
    clientRtcDc = null;
  }
  if (clientRtcPc) {
    try { clientRtcPc.close(); } catch {}
    clientRtcPc = null;
  }
}

function startClientRtcPeer(
  channel: RealtimeChannel,
  clientId: string,
  set: (partial: Partial<RemoteClientState>) => void,
  onMessage: (msg: RemoteBroadcastMessage) => void,
) {
  if (typeof RTCPeerConnection === "undefined") return;
  closeClientRtcPeer();
  try {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    clientRtcPc = pc;
    const dc = pc.createDataChannel("vp-remote", { ordered: true });
    clientRtcDc = dc;
    dc.onopen = () => {
      if (clientRtcTimeout) {
        clearTimeout(clientRtcTimeout);
        clientRtcTimeout = null;
      }
      set({ transportKind: "lan" });
    };
    dc.onclose = () => {
      set({ transportKind: "cloud" });
    };
    dc.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as RemoteBroadcastMessage;
        onMessage(parsed);
      } catch {
        // Ignore malformed peer packet
      }
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "failed" || pc.iceConnectionState === "closed") {
        if (clientRtcPc === pc) {
          closeClientRtcPeer();
          set({ transportKind: "cloud" });
        }
      }
    };
    // Stop ICE/STUN retries if P2P LAN isn't reachable (e.g. phone on 5G cellular)
    clientRtcTimeout = setTimeout(() => {
      if (clientRtcPc === pc && clientRtcDc?.readyState !== "open") {
        closeClientRtcPeer();
        set({ transportKind: "cloud" });
      }
    }, 10000);
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        void channel.send({
          type: "broadcast",
          event: "msg",
          payload: {
            type: "RTC_ICE",
            clientId,
            from: "client",
            candidate: ev.candidate.toJSON(),
          },
        });
      }
    };
    void pc
      .createOffer()
      .then((offer) => pc.setLocalDescription(offer).then(() => offer))
      .then((offer) => {
        void channel.send({
          type: "broadcast",
          event: "msg",
          payload: {
            type: "RTC_OFFER",
            clientId,
            sdp: pc.localDescription ?? offer,
          },
        });
      })
      .catch(() => {});
  } catch {
    closeClientRtcPeer();
  }
}

interface SavedRemoteSession {
  sessionId: string;
  salt: string;
  sessionToken: string;
  savedAt: number;
}

function readSavedSession(): SavedRemoteSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      localStorage.getItem(SAVED_SESSION_KEY) ?? sessionStorage.getItem(SAVED_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.sessionId && parsed?.salt && parsed?.sessionToken) {
      return {
        sessionId: String(parsed.sessionId).trim().toLowerCase(),
        salt: String(parsed.salt).trim(),
        sessionToken: String(parsed.sessionToken),
        savedAt: Number(parsed.savedAt || Date.now()),
      };
    }
  } catch {
    // Ignore
  }
  return null;
}

function writeSavedSession(data: SavedRemoteSession | null) {
  if (typeof window === "undefined") return;
  try {
    if (data) {
      localStorage.setItem(SAVED_SESSION_KEY, JSON.stringify(data));
    } else {
      localStorage.removeItem(SAVED_SESSION_KEY);
      sessionStorage.removeItem(SAVED_SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}

function getInitialRemoteMode(): "full" | "projection_only" {
  if (typeof window === "undefined") return "full";
  const saved = localStorage.getItem(REMOTE_MODE_KEY);
  return saved === "projection_only" ? "projection_only" : "full";
}

function getOrCreateClientId(): string {
  if (typeof window === "undefined") return "mobile-unknown";
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id) {
    id = generateRandomId("dev", 8);
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

function detectDeviceName(): string {
  if (typeof window === "undefined") return "Mobile Device";
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Android/i.test(ua)) return "Android Phone";
  return "Mobile Browser";
}

export type ClientConnectionStatus =
  | "idle"
  | "connecting"
  | "authenticating"
  | "connected"
  | "error";

interface RemoteClientState {
  status: ClientConnectionStatus;
  sessionId: string;
  salt: string;
  sessionToken: string | null;
  errorMessage: string | null;
  channel: RealtimeChannel | null;
  clientId: string;

  // Remote Control Mode: ON (full bidirectional tab sync) vs OFF (projection-only control)
  remoteControlMode: "full" | "projection_only";
  isHostDisabled: boolean;
  isResuming: boolean;
  isReconnecting: boolean;

  // Device-local UI state (independent search on mobile phone)
  activeTab: ActiveRemoteTab;
  searchQuery: {
    verse: string;
    song: string;
    media: string;
    text: string;
  };
  isLiveModalOpen: boolean;

  // Globally synchronized state from host
  selectedSongId: number | null;
  selectedTextId: string | null;
  /** Full song data pushed from host — carries slides[] so mobile doesn't need to search */
  selectedSongData: { id: number; title: string; slides: string[]; scale?: string } | null;
  /** Chapter verses pushed from host when a verse is projected — phone displays instantly, no GET_CHAPTER_VERSES round-trip */
  selectedVerseData: { book: number; chapter: number; lang: "ta" | "en"; verses: string[] } | null;
  currentLive: RemoteHostSyncState["currentLive"];
  blackScreen: boolean;
  recentHistory: RemoteRecentItem[];
  recentVerses: RemoteRecentVerseItem[];
  mediaList: RemoteHostSyncState["mediaList"];
  mediaFolders: NonNullable<RemoteHostSyncState["mediaFolders"]>;
  mediaThumbnails: Record<string, string>;
  playlistList: NonNullable<RemoteHostSyncState["playlistList"]>;
  textList: RemoteHostSyncState["textList"];
  lastLatencyMs: number | null;
  transportKind: "lan" | "cloud";

  // Actions
  setSessionCredentials: (sessionId: string, salt: string) => void;
  authenticate: (password: string) => Promise<boolean>;
  resumeSession: (sessionId?: string, salt?: string) => Promise<boolean>;
  reconnectIfNeeded: () => void;
  setRemoteControlMode: (mode: "full" | "projection_only") => void;
  setActiveTab: (tab: ActiveRemoteTab) => void;
  setSearchQuery: (tab: ActiveRemoteTab, query: string) => void;
  setSelectedSongId: (songId: number | null) => void;
  setLiveModalOpen: (open: boolean) => void;
  reprojectHistory: (item: RemoteRecentItem) => void;
  sendCommand: (action: RemoteCommandAction) => Promise<void>;
  disconnect: (clearCredentials?: boolean) => void;
  restoreSavedSession: () => boolean;
  requestMediaThumbnails: () => void;
  requestSongSearch: (
    query: string,
    filter?: "all" | "recent" | "mine" | "favorites",
  ) => Promise<
    Array<{
      id: number;
      title: string;
      slides: string[];
      slideCount?: number;
      scale: string;
      firstLine?: string;
      matchedLine?: string;
      contextLines?: Array<{ text: string; isMatch: boolean }>;
      highlightTokens?: string[];
      isMine?: boolean;
      isFavorite?: boolean;
    }>
  >;
  requestSongSlides: (
    songId: number,
  ) => Promise<{ id: number; title: string; slides: string[]; scale?: string } | null>;
  requestVerseSearch: (query: string, lang?: "en" | "ta") => Promise<Array<{ book: number; chapter: number; verse: number; text: string; bookName: string }>>;
  requestChapterVerses: (book: number, chapter: number, lang?: "en" | "ta") => Promise<string[]>;
}

export const useRemoteClient = create<RemoteClientState>((set, get) => ({
  status: "idle",
  sessionId: "",
  salt: "",
  sessionToken: null,
  errorMessage: null,
  channel: null,
  clientId: getOrCreateClientId(),

  remoteControlMode: getInitialRemoteMode(),
  isHostDisabled: false,
  isResuming: false,
  isReconnecting: false,

  activeTab: "verse",
  searchQuery: {
    verse: "",
    song: "",
    media: "",
    text: "",
  },
  isLiveModalOpen: false,

  selectedSongId: null,
  selectedTextId: null,
  selectedSongData: null,
  selectedVerseData: null,
  currentLive: null,
  blackScreen: false,
  recentHistory: [],
  recentVerses: [],
  mediaList: [],
  mediaFolders: [],
  mediaThumbnails: {},
  playlistList: [],
  textList: [],
  lastLatencyMs: null,
  transportKind: "cloud",

  setSessionCredentials: (sessionId, salt) => {
    set({
      sessionId: (sessionId || "").trim().toLowerCase(),
      salt: (salt || "").trim(),
      errorMessage: null,
    });
  },

  authenticate: async (password: string): Promise<boolean> => {
    const rawSessionId = get().sessionId || "";
    const rawSalt = get().salt || "";
    const sessionId = rawSessionId.trim().toLowerCase();
    const salt = rawSalt.trim();
    const { clientId } = get();

    if (!sessionId || !salt) {
      set({ status: "error", errorMessage: "Missing session ID or salt. Please re-scan QR." });
      return false;
    }

    isManualDisconnect = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    set({ status: "authenticating", errorMessage: null, isResuming: false });

    const clientNonce = generateRandomId("nonce", 12);
    const authProof = await computeAuthProof(password, salt, sessionId, clientNonce);
    return connectChannel({
      mode: "auth",
      sessionId,
      salt,
      clientId,
      clientNonce,
      authProof,
      get,
      set,
    });
  },

  resumeSession: async (overrideSessionId?: string, overrideSalt?: string): Promise<boolean> => {
    const saved = readSavedSession();
    const sessionId = (overrideSessionId || get().sessionId || saved?.sessionId || "").trim().toLowerCase();
    const salt = (overrideSalt || get().salt || saved?.salt || "").trim();
    const token = saved && saved.sessionId === sessionId ? saved.sessionToken : get().sessionToken;

    if (!sessionId || !salt || !token) {
      return false;
    }

    isManualDisconnect = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    set({
      sessionId,
      salt,
      sessionToken: token,
      isResuming: get().status !== "connected",
      isReconnecting: get().status === "connected",
      errorMessage: null,
    });

    const clientNonce = generateRandomId("nonce", 12);
    return connectChannel({
      mode: "resume",
      sessionId,
      salt,
      clientId: get().clientId,
      clientNonce,
      sessionToken: token,
      get,
      set,
    });
  },

  reconnectIfNeeded: () => {
    if (isManualDisconnect) return;
    const { status, sessionId, salt, sessionToken, isReconnecting, isResuming } = get();
    if (!sessionId || !salt || !sessionToken) return;
    if (isReconnecting || isResuming) return;
    if (status === "connected") {
      // Send a lightweight resume ping / verify channel state if socket dropped
      const ch = get().channel as (RealtimeChannel & { state?: string }) | null;
      if (!ch || ch.state !== "joined") {
        void get().resumeSession(sessionId, salt);
      }
    }
  },

  setRemoteControlMode: (mode: "full" | "projection_only") => {
    set({ remoteControlMode: mode });
    try {
      localStorage.setItem(REMOTE_MODE_KEY, mode);
    } catch {
      // Ignore
    }
    void get().sendCommand({ action: "SET_DEVICE_REMOTE_MODE", mode });
    toast.info(
      mode === "full"
        ? "Full Remote Control (ON): Tabs will sync with laptop"
        : "Projection-Only Mode (OFF): Tabs browse independently",
    );
  },

  setActiveTab: (tab: ActiveRemoteTab) => {
    set({ activeTab: tab });
    const { remoteControlMode, status } = get();
    // If in Full Remote Control mode, broadcast tab switch to laptop & other remotes
    if (remoteControlMode === "full" && status === "connected") {
      void get().sendCommand({ action: "SYNC_TAB", tab });
    }
  },

  setSearchQuery: (tab: ActiveRemoteTab, query: string) => {
    // Independent search on mobile: only update local search query!
    set((s) => ({
      searchQuery: {
        ...s.searchQuery,
        [tab]: query,
      },
    }));
  },

  setSelectedSongId: (songId: number | null) => {
    set({ selectedSongId: songId });
    if (get().status === "connected" && songId !== null) {
      void get().sendCommand({
        action: "SYNC_SELECT_SONG",
        songId,
        syncLaptop: get().remoteControlMode === "full",
      });
    }
  },

  setLiveModalOpen: (open: boolean) => {
    set({ isLiveModalOpen: open });
  },

  requestMediaThumbnails: () => {
    void get().sendCommand({ action: "REQUEST_MEDIA_THUMBS" });
  },

  reprojectHistory: (item: RemoteRecentItem) => {
    void get().sendCommand({ action: "REPROJECT_HISTORY", item });
  },

  requestSongSearch: async (query: string, filter: "all" | "recent" | "mine" | "favorites" = "all") => {
    const q = query.trim();
    const cacheKey = `${filter}::${q.toLowerCase()}`;
    if (q && songSearchCache.has(cacheKey)) {
      return songSearchCache.get(cacheKey)!;
    }

    if (get().status !== "connected" || !get().channel || !get().sessionToken) {
      return [];
    }

    const requestId = generateRandomId("srch", 6);
    const hostResult = await new Promise<{ hits: any[]; timedOut: boolean }>((resolve) => {
      pendingSongRequests.set(requestId, (hits) => resolve({ hits, timedOut: false }));
      setTimeout(() => {
        if (pendingSongRequests.has(requestId)) {
          pendingSongRequests.delete(requestId);
          resolve({ hits: [], timedOut: true });
        }
      }, 6000);
      void get().sendCommand({ action: "SEARCH_SONGS", query: q, filter, requestId });
    });

    if (!hostResult.timedOut) {
      if (q && hostResult.hits.length > 0) {
        if (songSearchCache.size > 60) songSearchCache.clear();
        songSearchCache.set(cacheKey, hostResult.hits);
      }
      return hostResult.hits;
    }

    if (!q) return [];

    // Fallback only when host timed out
    try {
      const { data } = await supabase
        .from("songs")
        .select("id, title, content, scale")
        .or(`title.ilike.%${q}%,content.ilike.%${q}%`)
        .limit(30);

      if (data && data.length > 0) {
        return data.map((r: any) => {
          const slides = (r.content || "")
            .split(/\n\s*\n+/)
            .map((s: string) => s.trim())
            .filter(Boolean);
          return {
            id: r.id,
            title: r.title,
            slides,
            slideCount: slides.length,
            scale: r.scale || "",
          };
        });
      }
    } catch {
      // Ignore
    }
    return [];
  },

  requestSongSlides: async (songId: number) => {
    const selected = get().selectedSongData;
    if (selected && selected.id === songId && selected.slides.length > 0) {
      songSlidesCache.set(songId, selected);
      return selected;
    }
    if (songSlidesCache.has(songId)) {
      return songSlidesCache.get(songId)!;
    }

    const requestId = generateRandomId("sldg", 6);
    const song = await new Promise<{ id: number; title: string; slides: string[]; scale?: string } | null>(
      (resolve) => {
        pendingSongSlideRequests.set(requestId, resolve);
        setTimeout(() => {
          if (pendingSongSlideRequests.has(requestId)) {
            pendingSongSlideRequests.delete(requestId);
            resolve(null);
          }
        }, 2200);
        void get().sendCommand({ action: "GET_SONG_SLIDES", songId, requestId });
      },
    );

    if (song && song.slides.length > 0) {
      if (songSlidesCache.size > 100) songSlidesCache.clear();
      songSlidesCache.set(songId, song);
    }
    return song;
  },

  requestVerseSearch: async (query: string, lang = "ta") => {
    const q = query.trim();
    if (!q) return [];
    const cacheKey = `${lang}::${q.toLowerCase()}`;
    if (verseSearchCache.has(cacheKey)) {
      return verseSearchCache.get(cacheKey)!;
    }

    const requestId = generateRandomId("vsrch", 6);
    const hostResult = await new Promise<{ hits: any[]; timedOut: boolean }>((resolve) => {
      pendingVerseRequests.set(requestId, (hits) => resolve({ hits, timedOut: false }));
      setTimeout(() => {
        if (pendingVerseRequests.has(requestId)) {
          pendingVerseRequests.delete(requestId);
          resolve({ hits: [], timedOut: true });
        }
      }, 2200);
      void get().sendCommand({ action: "SEARCH_VERSES", query: q, lang: lang as "en" | "ta", requestId });
    });

    if (!hostResult.timedOut) {
      if (hostResult.hits.length > 0) {
        if (verseSearchCache.size > 60) verseSearchCache.clear();
        verseSearchCache.set(cacheKey, hostResult.hits);
      }
      return hostResult.hits;
    }

    // Fallback only when host timed out
    try {
      const tableName = lang === "en" ? "english_bible" : "tamil_bible";
      const { data } = await supabase
        .from(tableName)
        .select("book, chapter, versecount, verse")
        .ilike("verse", `%${q}%`)
        .limit(30);

      if (data && data.length > 0) {
        return data.map((r: any) => ({
          book: Number(r.book),
          chapter: Number(r.chapter),
          verse: Number(r.versecount),
          text: r.verse,
          bookName: "",
        }));
      }
    } catch {
      // Ignore
    }
    return [];
  },

  requestChapterVerses: async (book: number, chapter: number, lang = "ta") => {
    const cacheKey = `${lang}:${book}:${chapter}`;
    if (chapterCache.has(cacheKey)) {
      return chapterCache.get(cacheKey)!;
    }

    const requestId = generateRandomId("chvs", 6);
    const hostResult = await new Promise<{ verses: string[]; timedOut: boolean }>((resolve) => {
      pendingChapterRequests.set(requestId, (verses) => resolve({ verses, timedOut: false }));
      setTimeout(() => {
        if (pendingChapterRequests.has(requestId)) {
          pendingChapterRequests.delete(requestId);
          resolve({ verses: [], timedOut: true });
        }
      }, 2000);
      void get().sendCommand({ action: "GET_CHAPTER_VERSES", book, chapter, lang: lang as "en" | "ta", requestId });
    });

    if (!hostResult.timedOut) {
      if (hostResult.verses.length > 0) {
        if (chapterCache.size > 50) chapterCache.clear();
        chapterCache.set(cacheKey, hostResult.verses);
      }
      return hostResult.verses;
    }

    // Fallback only when host timed out
    try {
      const tableName = lang === "en" ? "english_bible" : "tamil_bible";
      const { data } = await supabase
        .from(tableName)
        .select("verse")
        .eq("book", book)
        .eq("chapter", chapter)
        .order("versecount");

      if (data && data.length > 0) {
        const mapped = data.map((r: any) => r.verse);
        chapterCache.set(cacheKey, mapped);
        return mapped;
      }
    } catch {
      // Ignore
    }
    return [];
  },

  sendCommand: async (action: RemoteCommandAction) => {
    const { channel, sessionId, sessionToken, clientId, status, isHostDisabled } = get();
    if (status !== "connected" || !channel || !sessionToken) {
      logger.warn("Cannot send command: not connected");
      return;
    }

    if (isHostDisabled) {
      const isProjectionAction =
        action.action.startsWith("PROJECT_") ||
        action.action === "TRANSPORT" ||
        action.action === "REPROJECT_HISTORY";
      if (isProjectionAction) {
        toast.warning("Projection control disabled by laptop host");
        return;
      }
    }

    if (action.action.startsWith("PROJECT_")) {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        try {
          navigator.vibrate(15);
        } catch {
          // Ignore vibrate errors
        }
      }
      lastCommandSentAt = Date.now();
    }

    // Instant optimistic state updates on mobile for 0ms response latency
    if (action.action === "PROJECT_SONG_SLIDE") {
      set({
        currentLive: {
          type: "song_slide",
          title: `${action.input.title} (slide ${action.input.slideIndex + 1})`,
          details: action.input.text,
          metadata: {
            songId: action.input.songId,
            slideIndex: action.input.slideIndex,
            totalSlides: action.input.totalSlides,
          },
        },
        blackScreen: false,
      });
    } else if (action.action === "PROJECT_VERSE") {
      if (action.directInput) {
        set({
          currentLive: {
            id: `bible:${action.directInput.translation}:${action.directInput.reference}`,
            type: "bible_verse",
            title: action.directInput.reference,
            details: action.directInput.text,
            metadata: {
              book: action.directInput.book,
              chapter: action.directInput.chapter,
              verse: action.directInput.verse,
            },
          },
          blackScreen: false,
        });
      } else if (action.verseData) {
        set({
          currentLive: {
            id: `bible:coord:${action.verseData.book}:${action.verseData.chapter}:${action.verseData.verse}`,
            type: "bible_verse",
            title: `Bible Verse ${action.verseData.chapter}:${action.verseData.verse}`,
            details: "",
            metadata: {
              book: action.verseData.book,
              chapter: action.verseData.chapter,
              verse: action.verseData.verse,
            },
          },
          blackScreen: false,
        });
      }
    } else if (action.action === "PROJECT_MEDIA") {
      const mediaItem = get().mediaList.find((m) => m.id === action.mediaId);
      if (mediaItem) {
        set({
          currentLive: {
            type: mediaItem.type,
            title: mediaItem.name,
            id: `media:${mediaItem.id}`,
            metadata: { mediaId: mediaItem.id },
          },
          blackScreen: false,
        });
      }
    } else if (action.action === "PROJECT_TEXT") {
      set({
        currentLive: {
          type: "text",
          title: action.input.title,
          details: action.input.text,
        },
        blackScreen: false,
      });
    } else if (action.action === "TRANSPORT") {
      if (action.subAction === "BLACK") {
        set({ blackScreen: Boolean(action.value) });
      } else if (action.subAction === "CLEAR") {
        set({ currentLive: null });
      }
    }

    const commandPayload = {
      type: "COMMAND",
      sessionId,
      sessionToken,
      clientId,
      command: action,
    };

    if (clientRtcDc && clientRtcDc.readyState === "open") {
      try {
        clientRtcDc.send(JSON.stringify(commandPayload));
        return;
      } catch {
        // Fall back to Supabase Realtime
      }
    }

    try {
      await channel.send({
        type: "broadcast",
        event: "msg",
        payload: commandPayload,
      });
    } catch (err) {
      logger.error("Failed to send command over channel", err);
    }
  },

  disconnect: (clearCredentials = false) => {
    isManualDisconnect = true;
    activeConnectId += 1;
    closeClientRtcPeer();
    set({ transportKind: "cloud", lastLatencyMs: null });
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const ch = get().channel;
    if (ch) {
      try {
        void supabase.removeChannel(ch);
      } catch {
        // Ignore
      }
    }
    for (const stale of supabase.getChannels()) {
      if (stale.topic.includes(CHANNEL_PREFIX)) {
        try {
          void supabase.removeChannel(stale);
        } catch {
          // Ignore
        }
      }
    }
    writeSavedSession(null);
    if (clearCredentials && typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has("s") || url.searchParams.has("salt")) {
          url.searchParams.delete("s");
          url.searchParams.delete("salt");
          window.history.replaceState({}, "", url.pathname + (url.search || ""));
        }
      } catch {
        // Ignore
      }
    }
    set({
      status: "idle",
      ...(clearCredentials ? { sessionId: "", salt: "" } : {}),
      sessionToken: null,
      channel: null,
      currentLive: null,
      isResuming: false,
      isReconnecting: false,
    });
  },

  restoreSavedSession: () => {
    const saved = readSavedSession();
    if (!saved) return false;
    set({
      sessionId: saved.sessionId,
      salt: saved.salt,
      sessionToken: saved.sessionToken,
    });
    return true;
  },
}));

async function connectChannel(opts: {
  mode: "auth" | "resume";
  sessionId: string;
  salt: string;
  clientId: string;
  clientNonce: string;
  authProof?: string;
  sessionToken?: string;
  get: () => RemoteClientState;
  set: (
    partial:
      | Partial<RemoteClientState>
      | ((state: RemoteClientState) => Partial<RemoteClientState>),
  ) => void;
}): Promise<boolean> {
  const { mode, sessionId, salt, clientId, clientNonce, authProof, sessionToken, get, set } = opts;
  const connectId = ++activeConnectId;

  const prevChannel = get().channel;
  closeClientRtcPeer();
  if (prevChannel) {
    try {
      await supabase.removeChannel(prevChannel);
    } catch (e) {
      logger.warn("Error removing previous channel on client", e);
    }
  }
  for (const stale of supabase.getChannels()) {
    if (stale.topic.includes(CHANNEL_PREFIX)) {
      try {
        await supabase.removeChannel(stale);
      } catch {
        // Ignore
      }
    }
  }

  if (connectId !== activeConnectId) {
    return false;
  }

  const channelName = `${CHANNEL_PREFIX}${sessionId}`;
  const channel = supabase.channel(channelName, {
    config: { broadcast: { self: false } },
  });
  const deviceName = detectDeviceName();

  return new Promise<boolean>((resolve) => {
    let resolved = false;
    let authRetryTimer: ReturnType<typeof setInterval> | null = null;

    const cleanupTimers = () => {
      clearTimeout(timeout);
      if (authRetryTimer) {
        clearInterval(authRetryTimer);
        authRetryTimer = null;
      }
    };

    const cleanupFailedChannel = () => {
      if (get().channel === channel) {
        set({ channel: null });
      }
      void supabase.removeChannel(channel).catch(() => {});
    };

    const timeout = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        cleanupTimers();
        cleanupFailedChannel();
        if (connectId !== activeConnectId) {
          resolve(false);
          return;
        }
        if (mode === "resume" && get().status !== "connected") {
          set({
            status: "idle",
            isResuming: false,
            isReconnecting: false,
            errorMessage: "Could not reach laptop session. Enter password to reconnect.",
          });
        } else if (mode === "auth") {
          set({
            status: "error",
            errorMessage: "Connection timed out. Ensure laptop has started the session.",
          });
        } else {
          set({ isReconnecting: false });
        }
        resolve(false);
      }
    }, mode === "resume" ? 8000 : 15000);

    const handleInboundMessage = (msg: RemoteBroadcastMessage) => {
      if (!msg) return;

      if (msg.type === "RTC_ANSWER" && msg.clientId === clientId && clientRtcPc) {
        void clientRtcPc.setRemoteDescription(new RTCSessionDescription(msg.sdp)).catch(() => {});
        return;
      }

      if (msg.type === "RTC_ICE" && msg.from === "host" && msg.clientId === clientId && clientRtcPc) {
        if (msg.candidate) {
          void clientRtcPc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
        return;
      }

      if (msg.type === "AUTH_RESPONSE" && msg.clientNonce === clientNonce) {
        if (!resolved) {
          resolved = true;
          cleanupTimers();
          reconnectAttempts = 0;

          const res = msg as RemoteAuthResponsePayload;
          if (res.success && res.sessionToken) {
            const sync = res.syncState;
            const shouldSyncTab = get().remoteControlMode === "full" && Boolean(sync?.activeTab);
            set({
              status: "connected",
              sessionToken: res.sessionToken,
              errorMessage: null,
              isHostDisabled: false,
              isResuming: false,
              isReconnecting: false,
              activeTab: shouldSyncTab ? sync!.activeTab! : get().activeTab,
              selectedSongId: sync?.selectedSongId ?? null,
              selectedTextId: sync?.selectedTextId ?? null,
              selectedSongData: sync?.selectedSongData ?? null,
              selectedVerseData: sync?.selectedVerseData ?? null,
              currentLive: sync?.currentLive ?? null,
              blackScreen: Boolean(sync?.blackScreen),
              recentHistory: sync?.recentHistory ?? [],
              recentVerses: sync?.recentVerses ?? [],
              mediaList: sync?.mediaList ?? [],
              mediaFolders: sync?.mediaFolders ?? [],
              mediaThumbnails: sync?.mediaThumbnails
                ? { ...get().mediaThumbnails, ...sync.mediaThumbnails }
                : get().mediaThumbnails,
              playlistList: sync?.playlistList ?? [],
              textList: sync?.textList ?? [],
            });

            writeSavedSession({
              sessionId,
              salt,
              sessionToken: res.sessionToken,
              savedAt: Date.now(),
            });

            void get().sendCommand({
              action: "SET_DEVICE_REMOTE_MODE",
              mode: get().remoteControlMode,
            });

            startClientRtcPeer(channel, clientId, set, handleInboundMessage);

            resolve(true);
          } else {
            if (mode === "resume") {
              for (const stale of supabase.getChannels()) {
      if (stale.topic.includes(CHANNEL_PREFIX)) {
        try {
          void supabase.removeChannel(stale);
        } catch {
          // Ignore
        }
      }
    }
    writeSavedSession(null);
              set({
                status: "idle",
                sessionToken: null,
                isResuming: false,
                isReconnecting: false,
                errorMessage: res.error || "Session expired. Please enter password again.",
              });
            } else {
              set({
                status: "error",
                isResuming: false,
                isReconnecting: false,
                errorMessage: res.error || "Incorrect password. Access denied.",
              });
            }
            resolve(false);
          }
        }
      } else if (msg.type === "STATE_SYNC") {
        const sync = msg.syncState;
        const shouldSyncTab = get().remoteControlMode === "full" && Boolean(sync.activeTab);
        set((s) => ({
          activeTab: shouldSyncTab ? sync.activeTab! : s.activeTab,
          currentLive: sync.currentLive,
          blackScreen: sync.blackScreen,
          recentHistory: sync.recentHistory ?? s.recentHistory,
          recentVerses: sync.recentVerses ?? s.recentVerses,
          selectedSongId: sync.selectedSongId ?? s.selectedSongId,
          selectedTextId: sync.selectedTextId ?? s.selectedTextId,
          selectedSongData:
            sync.selectedSongData !== undefined ? sync.selectedSongData : s.selectedSongData,
          selectedVerseData:
            sync.selectedVerseData !== undefined ? sync.selectedVerseData : s.selectedVerseData,
          mediaList: sync.mediaList ?? s.mediaList,
          mediaFolders: sync.mediaFolders ?? s.mediaFolders,
          mediaThumbnails: sync.mediaThumbnails
            ? { ...s.mediaThumbnails, ...sync.mediaThumbnails }
            : s.mediaThumbnails,
          playlistList: sync.playlistList ?? s.playlistList,
          textList: sync.textList ?? s.textList,
        }));
      } else if (msg.type === "STATE_DELTA") {
        if (msg.origin === "host") {
          const delta = msg.delta;
          const isFromOtherClient = !msg.originClientId || msg.originClientId !== get().clientId;
          const shouldSyncTab =
            get().remoteControlMode === "full" &&
            Boolean(delta.activeTab) &&
            isFromOtherClient;

          const measuredLatency =
            lastCommandSentAt > 0 && Date.now() - lastCommandSentAt < 8000
              ? Math.max(1, Date.now() - lastCommandSentAt)
              : null;
          if (measuredLatency !== null) lastCommandSentAt = 0;

          set((s) => ({
            activeTab: shouldSyncTab ? delta.activeTab! : s.activeTab,
            selectedSongId:
              delta.selectedSongId !== undefined ? delta.selectedSongId : s.selectedSongId,
            selectedTextId:
              delta.selectedTextId !== undefined ? delta.selectedTextId : s.selectedTextId,
            selectedSongData:
              delta.selectedSongData !== undefined ? delta.selectedSongData : s.selectedSongData,
            selectedVerseData:
              delta.selectedVerseData !== undefined ? delta.selectedVerseData : s.selectedVerseData,
            currentLive: delta.currentLive !== undefined ? delta.currentLive : s.currentLive,
            blackScreen: delta.blackScreen !== undefined ? delta.blackScreen : s.blackScreen,
            recentHistory: delta.recentHistory ?? s.recentHistory,
            recentVerses: delta.recentVerses ?? s.recentVerses,
            mediaThumbnails: delta.mediaThumbnails
              ? { ...s.mediaThumbnails, ...delta.mediaThumbnails }
              : s.mediaThumbnails,
            mediaList: delta.mediaList ?? s.mediaList,
            mediaFolders: delta.mediaFolders ?? s.mediaFolders,
            playlistList: delta.playlistList ?? s.playlistList,
            textList: delta.textList ?? s.textList,
            lastLatencyMs: measuredLatency ?? s.lastLatencyMs,
          }));
        }
      } else if (msg.type === "DEVICE_PERMISSION_STATUS") {
        const targetDeviceId = msg.deviceId || msg.clientId;
        if (targetDeviceId === get().clientId) {
          set({ isHostDisabled: !msg.enabled });
          if (!msg.enabled) {
            toast.warning("Projection control disabled by laptop host");
          } else {
            toast.success("Projection control re-enabled by laptop host");
          }
        }
      } else if (msg.type === "DEVICE_DISCONNECTED") {
        const targetDeviceId = msg.deviceId || msg.clientId;
        if (targetDeviceId === get().clientId) {
          get().disconnect(false);
          set({
            status: "error",
            errorMessage: msg.reason || "Device disconnected by laptop host.",
          });
          toast.error("Disconnected by laptop host");
        }
      } else if (msg.type === "SONG_SEARCH_RESULTS") {
        const cb = pendingSongRequests.get(msg.requestId);
        if (cb) {
          pendingSongRequests.delete(msg.requestId);
          cb(msg.hits);
        }
      } else if (msg.type === "SONG_SLIDES_RESPONSE") {
        const cb = pendingSongSlideRequests.get(msg.requestId);
        if (cb) {
          pendingSongSlideRequests.delete(msg.requestId);
          cb(msg.song);
        }
      } else if (msg.type === "VERSE_SEARCH_RESULTS") {
        const cb = pendingVerseRequests.get(msg.requestId);
        if (cb) {
          pendingVerseRequests.delete(msg.requestId);
          cb(msg.hits);
        }
      } else if (msg.type === "CHAPTER_VERSES_RESPONSE") {
        const cb = pendingChapterRequests.get(msg.requestId);
        if (cb) {
          pendingChapterRequests.delete(msg.requestId);
          cb(msg.verses);
        }
      } else if (msg.type === "SESSION_ENDED") {
        get().disconnect(false);
        set({
          status: "error",
          errorMessage: msg.reason || "The host has ended this remote control session.",
        });
      }
    };

    channel.on("broadcast", { event: "msg" }, (payload) => {
      handleInboundMessage(payload.payload as RemoteBroadcastMessage);
    });

    channel.subscribe(async (subStatus, err) => {
      logger.info(`Client channel [${channelName}] status: ${subStatus}`);
      if (subStatus === "SUBSCRIBED") {
        const payload =
          mode === "resume" && sessionToken
            ? {
                type: "AUTH_RESUME",
                clientNonce,
                sessionToken,
                device: {
                  id: clientId,
                  name: deviceName,
                  userAgent: navigator.userAgent,
                },
              }
            : {
                type: "AUTH_REQUEST",
                clientNonce,
                authProof,
                device: {
                  id: clientId,
                  name: deviceName,
                  userAgent: navigator.userAgent,
                },
              };

        const sendAuth = async () => {
          if (resolved) return;
          try {
            const sendRes = await channel.send({
              type: "broadcast",
              event: "msg",
              payload,
            });
            logger.info(`${payload.type} send result: ${sendRes}`);
          } catch (sendErr) {
            logger.error("Failed to send auth payload", sendErr);
          }
        };

        void sendAuth();
        if (!authRetryTimer && !resolved) {
          authRetryTimer = setInterval(() => {
            if (resolved) {
              if (authRetryTimer) {
                clearInterval(authRetryTimer);
                authRetryTimer = null;
              }
              return;
            }
            void sendAuth();
          }, 2500);
        }
      } else if (subStatus === "CHANNEL_ERROR" || subStatus === "TIMED_OUT" || subStatus === "CLOSED") {
        logger.warn(`Channel subscription status: ${subStatus}`, err);
        if (connectId !== activeConnectId) {
          if (!resolved) {
            resolved = true;
            cleanupTimers();
            resolve(false);
          }
          return;
        }
        if (!resolved) {
          resolved = true;
          cleanupTimers();
          cleanupFailedChannel();
          if (mode === "resume" && get().status !== "connected") {
            set({
              status: "idle",
              isResuming: false,
              isReconnecting: false,
              errorMessage: `Network error (${subStatus}). Check connection and tap Connect.`,
            });
          } else if (mode === "auth") {
            set({
              status: "error",
              errorMessage: `Network error (${subStatus}). Check internet connection and verify laptop session is active.`,
            });
          } else {
            set({ isReconnecting: false });
          }
          resolve(false);
        } else if (!isManualDisconnect && get().status === "connected" && get().sessionToken) {
          // Live connection dropped (e.g. phone screen sleep or Wi-Fi switch) -> auto-reconnect!
          if (!reconnectTimer && reconnectAttempts < 6) {
            const delay = Math.min(1500 * Math.pow(1.5, reconnectAttempts), 10000);
            reconnectAttempts += 1;
            set({ isReconnecting: true });
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              if (!isManualDisconnect && get().status === "connected") {
                void get().resumeSession(sessionId, salt);
              }
            }, delay);
          }
        }
      }
    });

    set({ channel });
  });
}
