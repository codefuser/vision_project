/**
 * Host (Laptop) Remote Control Store.
 * Manages active session lifecycle, Supabase Realtime channel,
 * phone authentication verification, and bidirectional live application state synchronization.
 */
import { create } from "zustand";
import { supabase } from "@/lib/supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { logger } from "@/lib/logger";
import { toast } from "sonner";
import { db } from "@/db/schema";
import { useTextItems } from "@/stores/text-items.store";
import { useProjection } from "@/stores/projection.store";
import { useLiveExtras } from "@/stores/live-extras.store";
import { useRunSheet } from "@/stores/run-sheet.store";
import { logEvent } from "@/features/history/session-history.repo";
import { useSessionHistory } from "@/features/history/session-history.store";
import { projectionEngine } from "@/projection/engine";
import { projectionEvents } from "@/projection/event-bus";
import { projectionHistory } from "@/projection/history";
import type { ProjectionContent } from "@/projection/content.types";
import { triggerHostLiveBroadcast } from "@/features/live-qr/live-qr-host.store";
import { projectVerse } from "@/projection/adapters/bible.adapter";
import { projectVerseAt } from "@/lib/bible/project-ref";
import { projectSongSlide } from "@/projection/adapters/song.adapter";
import { projectMediaById, projectPlaylistById } from "@/projection/adapters/media.adapter";
import { projectTextSlide } from "@/projection/adapters/text.adapter";
import { useWorkspace, type WorkspaceTab } from "@/features/workspace/workspace.store";
import { useBibleStore } from "@/lib/bible/store";
import { useSongsStore } from "@/lib/songs/store";
import { getSongs, loadSongs, type Song } from "@/lib/songs/loader";
import { ensureSongWorkerIndexed, searchSongsInWorker } from "@/lib/songs/use-song-search-worker";
import { truncateGraphemes } from "@/lib/songs/grapheme";
import { useSongsRecent } from "@/stores/songs-recent.store";
import { useBibleRecent } from "@/stores/bible-recent.store";
import { BIBLE_BOOKS } from "@/lib/bible/books";
import { generateVideoThumb } from "@/lib/thumbnails";
import { getBible, loadBible, ensureChapterLoaded } from "@/lib/bible/loader";
import { search as searchBible } from "@/lib/bible/search";
import type {
  ActiveRemoteTab,
  RemoteBroadcastMessage,
  RemoteDevice,
  RemoteHostSyncState,
  RemoteRecentItem,
  RemoteSession,
} from "./types";
import {
  computeSessionToken,
  generateRandomId,
  generateSalt,
  sha256,
  verifyAuthProof,
} from "./remote-crypto";

const CHANNEL_PREFIX = "vp_remote_";
const HOST_SESSION_KEY = "vp_remote_host_session";
const HOST_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

let latestEmittedContent: ProjectionContent | null = null;
let isBroadcastingThumbs = false;
let isHostResubscribing = false;
let isManualHostEnd = false;

function persistHostSession(session: RemoteSession | null, tokens: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    if (!session) {
      localStorage.removeItem(HOST_SESSION_KEY);
      sessionStorage.removeItem(HOST_SESSION_KEY);
      return;
    }
    const payload = JSON.stringify({
      session,
      tokens: Array.from(tokens),
      savedAt: Date.now(),
    });
    localStorage.setItem(HOST_SESSION_KEY, payload);
    sessionStorage.setItem(HOST_SESSION_KEY, payload);
  } catch {
    // Ignore storage errors
  }
}

function readPersistedHostSession(): { session: RemoteSession; tokens: string[] } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      localStorage.getItem(HOST_SESSION_KEY) ?? sessionStorage.getItem(HOST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.savedAt && Date.now() - Number(parsed.savedAt) > HOST_SESSION_TTL_MS) {
      localStorage.removeItem(HOST_SESSION_KEY);
      sessionStorage.removeItem(HOST_SESSION_KEY);
      return null;
    }
    if (parsed?.session?.sessionId && parsed?.session?.salt && parsed?.session?.passwordPlain) {
      return parsed;
    }
  } catch {
    // Ignore
  }
  return null;
}

let lastBroadcastVerseChapterKey = "";
const hostPeers = new Map<string, { pc: RTCPeerConnection; dc?: RTCDataChannel }>();

function closeAllHostPeers() {
  for (const [, peer] of hostPeers) {
    try {
      peer.dc?.close();
    } catch {
      // Ignore
    }
    try {
      peer.pc.close();
    } catch {
      // Ignore
    }
  }
  hostPeers.clear();
}

function sendViaOpenPeers(payload: unknown): boolean {
  let sent = false;
  const serialized = JSON.stringify(payload);
  for (const [, peer] of hostPeers) {
    if (peer.dc?.readyState === "open") {
      try {
        peer.dc.send(serialized);
        sent = true;
      } catch {
        // Fallback to Supabase Realtime
      }
    }
  }
  return sent;
}

function sendReplyToClient(channel: RealtimeChannel, clientId: string | undefined, payload: unknown) {
  if (clientId) {
    const peer = hostPeers.get(clientId);
    if (peer?.dc?.readyState === "open") {
      try {
        peer.dc.send(JSON.stringify(payload));
        return;
      } catch {
        // Fallback to Supabase Realtime
      }
    }
  }
  void channel.send({
    type: "broadcast",
    event: "msg",
    payload: payload as any,
  });
}

export function mapLaptopToRemoteTab(t: WorkspaceTab): ActiveRemoteTab {
  switch (t) {
    case "bible":
      return "verse";
    case "songs":
      return "song";
    case "media":
      return "media";
    case "text":
      return "text";
    default:
      return "verse";
  }
}

export function mapRemoteToLaptopTab(t: ActiveRemoteTab): WorkspaceTab {
  switch (t) {
    case "verse":
      return "bible";
    case "song":
      return "songs";
    case "media":
      return "media";
    case "text":
      return "text";
    default:
      return "bible";
  }
}

// In-memory cache for base64 thumbnail URLs
const thumbDataCache = new Map<string, string>();

async function blobToCompactJpeg(blob: Blob): Promise<string | undefined> {
  if (typeof window === "undefined") return undefined;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const maxW = 360;
        const maxH = 203;
        const w = img.naturalWidth || img.width || maxW;
        const h = img.naturalHeight || img.height || maxH;
        const scale = Math.min(maxW / w, maxH / h, 1);
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(undefined);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, cw, ch);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      } catch {
        URL.revokeObjectURL(url);
        resolve(undefined);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(undefined);
    };
    img.src = url;
  });
}

async function getThumbnailBase64(
  blobId?: string | null,
  mediaType?: "image" | "video",
  fallbackBlobId?: string | null,
): Promise<string | undefined> {
  const key = blobId || fallbackBlobId;
  if (!key) return undefined;
  if (thumbDataCache.has(key)) return thumbDataCache.get(key);

  try {
    let rec = await db().blobs.get(key);
    if (!rec?.blob && fallbackBlobId && fallbackBlobId !== key) {
      rec = await db().blobs.get(fallbackBlobId);
    }
    if (!rec?.blob) return undefined;

    // Small existing thumbnail blob (<= 22KB image)
    if (
      rec.blob.size <= 22 * 1024 &&
      (rec.blob.type.startsWith("image/") || rec.kind === "thumb")
    ) {
      const direct = await new Promise<string | undefined>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : undefined);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(rec.blob);
      });
      if (direct && direct.startsWith("data:image/")) {
        thumbDataCache.set(key, direct);
        return direct;
      }
    }

    // Video without thumbBlobId -> extract frame first
    if (rec.blob.type.startsWith("video/") || (mediaType === "video" && rec.kind === "original")) {
      try {
        const vidThumb = await generateVideoThumb(rec.blob);
        const dataUrl = await blobToCompactJpeg(vidThumb.blob);
        if (dataUrl) {
          thumbDataCache.set(key, dataUrl);
          return dataUrl;
        }
      } catch {
        return undefined;
      }
    }

    // Image or larger thumb -> compact 360x203 JPEG (~8-18KB)
    const dataUrl = await blobToCompactJpeg(rec.blob);
    if (dataUrl) {
      thumbDataCache.set(key, dataUrl);
      return dataUrl;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export async function broadcastMediaThumbnails(): Promise<void> {
  const { session, channel } = useHostRemote.getState();
  if (!session || !channel || isBroadcastingThumbs) return;
  isBroadcastingThumbs = true;

  try {
    const records = await db().media.orderBy("createdAt").reverse().limit(60).toArray();
    const MAX_BATCH_BYTES = 45_000;
    const MAX_BATCH_ITEMS = 3;
    let currentBatch: Record<string, string> = {};
    let currentBytes = 0;
    let count = 0;

    const flushBatch = async () => {
      if (count === 0) return;
      const ch = useHostRemote.getState().channel;
      if (!ch) return;
      await ch.send({
        type: "broadcast",
        event: "msg",
        payload: {
          type: "STATE_DELTA",
          origin: "host",
          delta: { mediaThumbnails: currentBatch },
        },
      });
      currentBatch = {};
      currentBytes = 0;
      count = 0;
      await new Promise((r) => setTimeout(r, 90));
    };

    for (const m of records) {
      if (!useHostRemote.getState().channel) break;
      const primaryBlobId = m.thumbBlobId ?? m.blobId;
      if (!primaryBlobId) continue;
      const dataUrl = await getThumbnailBase64(primaryBlobId, m.type, m.blobId);
      if (!dataUrl) continue;

      if (count > 0 && (currentBytes + dataUrl.length > MAX_BATCH_BYTES || count >= MAX_BATCH_ITEMS)) {
        await flushBatch();
      }
      currentBatch[m.id] = dataUrl;
      currentBytes += dataUrl.length;
      count++;
    }

    await flushBatch();
  } catch (err) {
    logger.warn("Failed to broadcast media thumbnails", err);
  } finally {
    isBroadcastingThumbs = false;
  }
}

// Host remote store for session management and live application state synchronization

interface HostRemoteState {
  session: RemoteSession | null;
  isDialogOpen: boolean;
  channel: RealtimeChannel | null;
  tokens: Set<string>; // active authenticated tokens

  // Actions
  setDialogOpen: (open: boolean) => void;
  startSession: (customPassword?: string) => Promise<RemoteSession>;
  restoreHostSession: () => Promise<void>;
  ensureHostChannelConnected: () => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  endSession: () => Promise<void>;
  broadcastSyncState: () => Promise<void>;
  broadcastDelta: (delta: Partial<RemoteHostSyncState>) => Promise<void>;
  toggleDeviceEnabled: (deviceId: string, enabled: boolean) => Promise<void>;
  disconnectDevice: (deviceId: string) => Promise<void>;
}

// Flag to prevent loop: Laptop updates store from Remote -> store subscription does not re-broadcast back to Remote
let isApplyingRemoteSync = false;

export const useHostRemote = create<HostRemoteState>((set, get) => ({
  session: null,
  isDialogOpen: false,
  channel: null,
  tokens: new Set<string>(),

  setDialogOpen: (open) => set({ isDialogOpen: open }),

  startSession: async (customPassword?: string) => {
    isManualHostEnd = false;
    const existing = get().session;
    const existingCh = get().channel as (RealtimeChannel & { state?: string }) | null;
    if (existing && existingCh && existingCh.state === "joined") {
      return existing;
    }
    if (existing) {
      await get().ensureHostChannelConnected();
      return get().session || existing;
    }

    const sessionId = generateRandomId("vp", 6).toLowerCase();
    const salt = generateSalt(16);
    const passwordPlain = (customPassword || generateRandomId("pass", 4)).trim();
    const passwordHash = await sha256(`${passwordPlain}::${salt}::${sessionId}`);

    const newSession: RemoteSession = {
      sessionId,
      salt,
      passwordPlain,
      passwordHash,
      status: "waiting",
      createdAt: Date.now(),
      connectedDevices: [],
    };

    // Clean up previous channel(s) if any
    const prevChannel = get().channel;
    closeAllHostPeers();
    if (prevChannel) {
      try {
        await supabase.removeChannel(prevChannel);
      } catch (e) {
        logger.warn("Error removing previous channel", e);
      }
    }
    for (const ch of supabase.getChannels()) {
      if (ch.topic.includes(CHANNEL_PREFIX)) {
        try {
          await supabase.removeChannel(ch);
        } catch {
          // Ignore stale cleanup error
        }
      }
    }

    let resolveSubscribed: (() => void) | null = null;
    const subscribedPromise = new Promise<void>((resolve) => {
      resolveSubscribed = resolve;
      setTimeout(resolve, 2500);
    });

    const channel = createHostChannel(newSession, get, set, () => {
      resolveSubscribed?.();
      resolveSubscribed = null;
    });
    lastBroadcastVerseChapterKey = "";

    // Pre-warm songs, worker index, and bible datasets in background for instant search on mobile
    loadSongs()
      .then((s) => ensureSongWorkerIndexed(s))
      .catch(() => {});
    loadBible("ta").catch(() => {});
    loadBible("en").catch(() => {});

    const emptyTokens = new Set<string>();
    persistHostSession(newSession, emptyTokens);
    set({ session: newSession, channel, tokens: emptyTokens });
    await subscribedPromise;
    return newSession;
  },

  restoreHostSession: async () => {
    if (get().session && get().channel) return;
    const saved = readPersistedHostSession();
    if (!saved) return;
    isManualHostEnd = false;
    const tokens = new Set<string>(saved.tokens || []);
    const channel = createHostChannel(saved.session, get, set);
    loadSongs()
      .then((s) => ensureSongWorkerIndexed(s))
      .catch(() => {});
    loadBible("ta").catch(() => {});
    loadBible("en").catch(() => {});
    set({ session: saved.session, channel, tokens });
  },

  ensureHostChannelConnected: async () => {
    if (isManualHostEnd || isHostResubscribing) return;
    const cur = get();
    if (!cur.session) return;
    const ch = cur.channel as (RealtimeChannel & { state?: string }) | null;
    if (ch && (ch.state === "joined" || ch.state === "joining")) return;

    isHostResubscribing = true;
    try {
      const targetSessionId = cur.session.sessionId;
      closeAllHostPeers();
      if (ch) {
        try {
          await supabase.removeChannel(ch);
        } catch {
          // Ignore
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

      const latest = get();
      if (isManualHostEnd || !latest.session || latest.session.sessionId !== targetSessionId) {
        return;
      }

      let resolveSubscribed: (() => void) | null = null;
      const subscribedPromise = new Promise<void>((resolve) => {
        resolveSubscribed = resolve;
        setTimeout(resolve, 2500);
      });
      const nextChannel = createHostChannel(latest.session, get, set, () => {
        resolveSubscribed?.();
        resolveSubscribed = null;
      });
      set({ channel: nextChannel });
      await subscribedPromise;
    } finally {
      isHostResubscribing = false;
    }
  },

  updatePassword: async (newPassword: string) => {
    const s = get().session;
    if (!s) return;
    const clean = newPassword.trim();
    const sessionId = s.sessionId.trim().toLowerCase();
    const passwordHash = await sha256(`${clean}::${s.salt}::${sessionId}`);
    const updatedSession = {
      ...s,
      sessionId,
      passwordPlain: clean,
      passwordHash,
    };
    const emptyTokens = new Set<string>();
    persistHostSession(updatedSession, emptyTokens);
    set({
      session: updatedSession,
      tokens: emptyTokens,
    });
    toast.info("Remote password updated. Connected remotes must reconnect.");
  },

  endSession: async () => {
    isManualHostEnd = true;
    const ch = get().channel;
    closeAllHostPeers();
    lastBroadcastVerseChapterKey = "";
    if (ch) {
      try {
        await ch.send({
          type: "broadcast",
          event: "msg",
          payload: { type: "SESSION_ENDED", reason: "Host closed the session" },
        });
        await supabase.removeChannel(ch);
      } catch (e) {
        logger.warn("Error terminating remote channel", e);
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
    persistHostSession(null, new Set());
    set({ session: null, channel: null, tokens: new Set() });
    toast.info("Remote control session ended.");
  },

  broadcastSyncState: async () => {
    const ch = get().channel;
    if (!ch) return;
    try {
      const syncState = await buildSyncState();
      await ch.send({
        type: "broadcast",
        event: "msg",
        payload: {
          type: "STATE_SYNC",
          syncState,
        },
      });
    } catch (e) {
      logger.warn("broadcastSyncState error", e);
    }
  },

  broadcastDelta: async (delta: Partial<RemoteHostSyncState>) => {
    const payload = {
      type: "STATE_DELTA",
      origin: "host" as const,
      delta,
    };
    sendViaOpenPeers(payload);
    const ch = get().channel;
    if (!ch) return;
    try {
      await ch.send({
        type: "broadcast",
        event: "msg",
        payload,
      });
    } catch (e) {
      logger.warn("broadcastDelta error", e);
    }
  },

  toggleDeviceEnabled: async (deviceId: string, enabled: boolean) => {
    const s = get().session;
    const ch = get().channel;
    if (!s) return;

    const updated = s.connectedDevices.map((d) =>
      d.id === deviceId ? { ...d, enabled } : d,
    );
    set({ session: { ...s, connectedDevices: updated } });

    // Inform the specific mobile client about its permission status
    if (ch) {
      try {
        await ch.send({
          type: "broadcast",
          event: "msg",
          payload: {
            type: "DEVICE_PERMISSION_STATUS",
            deviceId,
            clientId: deviceId,
            enabled,
          },
        });
      } catch (err) {
        logger.warn("Failed to send DEVICE_PERMISSION_STATUS", err);
      }
    }

    toast.info(enabled ? "Device enabled for projection" : "Device disabled from projection");
  },

  disconnectDevice: async (deviceId: string) => {
    const s = get().session;
    const ch = get().channel;
    if (!s) return;

    const deviceToDisconnect = s.connectedDevices.find((d) => d.id === deviceId);
    const updated = s.connectedDevices.filter((d) => d.id !== deviceId);
    set({ session: { ...s, connectedDevices: updated } });

    // Send disconnect notification to client
    if (ch) {
      try {
        await ch.send({
          type: "broadcast",
          event: "msg",
          payload: {
            type: "DEVICE_DISCONNECTED",
            deviceId,
            clientId: deviceId,
            reason: "Disconnected by host",
          },
        });
      } catch (err) {
        logger.warn("Failed to send DEVICE_DISCONNECTED", err);
      }
    }

    toast.info(`Disconnected ${deviceToDisconnect?.name || "device"}`);
  },
}));

/**
 * Builds the complete state snapshot for mobile synchronization.
 */
async function buildSyncState(): Promise<RemoteHostSyncState> {
  const ws = useWorkspace.getState();
  const projState = useProjection.getState().state;
  const cur =
    projState?.textOverlay && latestEmittedContent
      ? latestEmittedContent
      : projectionEngine.getCurrent() || latestEmittedContent;

  // Active tab & search queries
  const activeTab = mapLaptopToRemoteTab(ws.activeTab);
  const searchQuery = {
    verse: ws.bibleSearch.query || useBibleStore.getState().query || "",
    song: ws.songsSearch.query || useSongsStore.getState().query || "",
    lyric: "",
    media: ws.mediaSearch.query || "",
    text: ws.textSearch.query || "",
  };

  // Currently live projection with exact metadata for card match
  let currentLive: RemoteHostSyncState["currentLive"] = null;
  if (cur) {
    const totalSlides =
      cur.type === "song_slide"
        ? (cur.metadata as any)?.totalSlides ??
          getSongs()?.find((s) => s.id === (cur.metadata as any)?.songId)?.slides.length
        : undefined;
    currentLive = {
      id: cur.id,
      title: cur.title,
      type: cur.type,
      metadata:
        totalSlides !== undefined
          ? { ...(cur.metadata as Record<string, any>), totalSlides }
          : (cur.metadata as Record<string, any>),
      details:
        cur.type === "bible_verse"
          ? String((cur.body as any)?.text || "").slice(0, 300)
          : cur.type === "song_slide"
            ? (cur.body as any)?.lines?.slice(0, 4)?.join("\n")
            : undefined,
    };
  } else if (
    projState?.textOverlay &&
    (projState.textOverlay.text ||
      projState.textOverlay.textTa ||
      projState.textOverlay.textEn ||
      projState.textOverlay.reference)
  ) {
    const ov = projState.textOverlay;
    const isSong = ov.kind === "song_slide";
    const isBible = ov.kind === "bible_verse";
    const text = ov.text || ov.textTa || ov.textEn || "";
    currentLive = {
      id: `live:${ov.kind || "text"}:${Date.now()}`,
      title: ov.reference || (isSong ? "Song Lyrics" : isBible ? "Bible Verse" : "Text"),
      type: isSong ? "song_slide" : isBible ? "bible_verse" : "live_text",
      details: text.slice(0, 300),
    };
  }

  // Recent history (max 25 items) with re-projection metadata
  const recentHistory: RemoteRecentItem[] = projectionHistory
    .list()
    .slice(0, 25)
    .map((h) => ({
      id: h.id,
      title: h.title,
      type: h.type,
      projectedAt: h.projectedAt,
      metadata: h.metadata,
    }));

  // Recent Bible verses (max 20)
  const recentVerses = useBibleRecent.getState().items.slice(0, 20);

  // Load media items + folders from Dexie (lightweight metadata for fast sync)
  let mediaList: RemoteHostSyncState["mediaList"] = [];
  let mediaFolders: RemoteHostSyncState["mediaFolders"] = [];
  const mediaThumbnails: Record<string, string> = {};
  try {
    const [records, folders] = await Promise.all([
      db().media.orderBy("createdAt").reverse().limit(60).toArray(),
      db().folders.toArray(),
    ]);
    const folderMap = new Map(folders.map((f) => [f.id, f.name]));
    mediaFolders = folders.map((f) => ({ id: f.id, name: f.name }));
    mediaList = records.map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      durationMs: m.durationMs,
      folderId: m.folderId ?? null,
      folderName: m.folderId ? folderMap.get(m.folderId) : undefined,
    }));

    // Include pre-cached thumbnails in initial sync up to 35KB for immediate render
    let thumbBytes = 0;
    for (const m of records.slice(0, 12)) {
      const blobId = m.thumbBlobId ?? m.blobId;
      if (blobId && thumbDataCache.has(blobId)) {
        const dataUrl = thumbDataCache.get(blobId)!;
        if (thumbBytes + dataUrl.length > 35_000) break;
        mediaThumbnails[m.id] = dataUrl;
        thumbBytes += dataUrl.length;
      }
    }
  } catch (err) {
    logger.warn("Failed to load media for remote sync", err);
  }

  // Load Service Playlists from Dexie (lightweight cue list for mobile service control)
  let playlistList: RemoteHostSyncState["playlistList"] = [];
  try {
    const playlists = await db().playlists.orderBy("updatedAt").reverse().limit(15).toArray();
    playlistList = playlists.map((p) => ({
      id: p.id,
      name: p.name,
      items: p.items.slice(0, 40).map((it) => ({
        id: it.id,
        mediaId: it.mediaId,
        label: it.label,
        notes: it.notes,
      })),
    }));
  } catch (err) {
    logger.warn("Failed to load playlists for remote sync", err);
  }

  // Load text items from store (trimmed to keep broadcast message well under 128KB)
  const textItems = useTextItems.getState().items;
  const textList = textItems.slice(0, 30).map((t) => ({
    id: t.id,
    title: t.title,
    content: (t.content || "").slice(0, 200),
  }));

  // Selected song full data — carry all slides so mobile never has to search for the active song
  let selectedSongData: RemoteHostSyncState["selectedSongData"] = null;
  if (ws.selectedSongId) {
    const songs = getSongs();
    const match = songs?.find((s) => s.id === ws.selectedSongId);
    if (match) {
      selectedSongData = {
        id: match.id,
        title: match.title,
        slides: match.slides,
        scale: match.scale,
      };
    }
  }

  // Selected verse data — carry chapter verses from current live bible verse so mobile can display instantly
  let selectedVerseData: RemoteHostSyncState["selectedVerseData"] = null;
  if (cur?.type === "bible_verse" && cur.metadata) {
    const vBook = (cur.metadata as any).book as number | undefined;
    const vChapter = (cur.metadata as any).chapter as number | undefined;
    if (vBook !== undefined && vChapter !== undefined) {
      // Determine lang from the live content title (contains "Tamil" or "English")
      const isEnglish = cur.title?.toLowerCase().includes("english");
      const vLang: "ta" | "en" = isEnglish ? "en" : "ta";
      let bibleData = getBible(vLang);
      if (!bibleData) {
        try { bibleData = await loadBible(vLang); } catch { /* ignore */ }
      }
      const chapterVerses = bibleData?.[vBook]?.[vChapter - 1];
      if (chapterVerses && chapterVerses.length > 0) {
        selectedVerseData = { book: vBook, chapter: vChapter, lang: vLang, verses: chapterVerses };
      }
    }
  }

  return {
    activeTab,
    selectedSongId: ws.selectedSongId,
    selectedTextId: ws.selectedTextId,
    selectedSongData,
    selectedVerseData,
    currentLive,
    blackScreen: Boolean(projState?.black),
    recentHistory,
    recentVerses,
    mediaList,
    mediaFolders,
    mediaThumbnails,
    playlistList,
    textList,
  };
}

function firstLineOfSong(s: Song): string {
  for (const slide of s.slides) {
    for (const line of slide.split("\n")) {
      const t = line.trim();
      if (t) return t;
    }
  }
  return s.title;
}

function initialContextLines(s: Song): Array<{ text: string; isMatch: boolean }> {
  const lines: string[] = [];
  for (const slide of s.slides) {
    for (const line of slide.split("\n")) {
      const t = line.trim();
      if (t) {
        lines.push(t);
        if (lines.length >= 4) break;
      }
    }
    if (lines.length >= 4) break;
  }
  return lines.map((text, idx) => ({ text, isMatch: idx === 0 }));
}

function createHostChannel(
  session: RemoteSession,
  get: () => HostRemoteState,
  set: (
    partial: Partial<HostRemoteState> | ((state: HostRemoteState) => Partial<HostRemoteState>),
  ) => void,
  onSubscribed?: () => void,
): RealtimeChannel {
  const sessionId = session.sessionId;
  const channelName = `${CHANNEL_PREFIX}${sessionId}`;
  const channel = supabase.channel(channelName, {
    config: { broadcast: { self: false } },
  });

  const recordVerseRecent = (book: number, chapter: number, verse: number, fallbackText = "") => {
    const meta = BIBLE_BOOKS[book];
    if (!meta) return;
    const text =
      getBible("ta")?.[book]?.[chapter - 1]?.[verse - 1] ??
      getBible("en")?.[book]?.[chapter - 1]?.[verse - 1] ??
      fallbackText;
    useBibleRecent.getState().push({
      book,
      chapter,
      verse,
      ref: `${meta.name} ${chapter}:${verse}`,
      text,
    });
  };

  let handleCommandMessageRef: ((msg: Extract<RemoteBroadcastMessage, { type: "COMMAND" }>) => Promise<void>) | null = null;

  channel.on("broadcast", { event: "msg" }, async (payload) => {
    const msg = payload.payload as RemoteBroadcastMessage;
    if (!msg) return;

    const currentSession = get().session;
    if (!currentSession || currentSession.sessionId !== sessionId) return;

    switch (msg.type) {
      case "AUTH_REQUEST": {
        const { clientNonce, authProof, device } = msg;
        const isValid = await verifyAuthProof(
          currentSession.passwordPlain,
          currentSession.salt,
          currentSession.sessionId,
          clientNonce,
          authProof,
        );

        if (isValid) {
          const token = await computeSessionToken(
            currentSession.sessionId,
            clientNonce,
            currentSession.passwordPlain,
          );
          get().tokens.add(token);

          const existingDev = currentSession.connectedDevices.find((d) => d.id === device.id);
          const newDevice: RemoteDevice = {
            id: device.id,
            name: device.name || existingDev?.name || "Mobile Remote",
            userAgent: device.userAgent || existingDev?.userAgent || "Unknown",
            connectedAt: existingDev?.connectedAt || Date.now(),
            lastSeenAt: Date.now(),
            enabled: existingDev?.enabled ?? true,
            remoteMode: existingDev?.remoteMode ?? "full",
          };

          const updatedDevices = [
            ...currentSession.connectedDevices.filter((d) => d.id !== device.id),
            newDevice,
          ];

          const nextSession: RemoteSession = {
            ...currentSession,
            status: "connected",
            connectedDevices: updatedDevices,
          };
          persistHostSession(nextSession, get().tokens);
          set({ session: nextSession });

          toast.success(`Remote Connected: ${newDevice.name}`);

          try {
            const fullSyncState = await buildSyncState();
            // Omit thumbnails from AUTH_RESPONSE so the handshake stays <15KB & instantaneous;
            // broadcastMediaThumbnails() streams thumbnails 250ms later.
            const { mediaThumbnails: _omitThumbs, ...syncState } = fullSyncState;
            const authPayload = {
              type: "AUTH_RESPONSE" as const,
              clientNonce,
              success: true,
              sessionToken: token,
              syncState,
            };
            let sendRes = await channel.send({
              type: "broadcast",
              event: "msg",
              payload: authPayload,
            });
            if (sendRes !== "ok") {
              await new Promise((r) => setTimeout(r, 250));
              sendRes = await channel.send({
                type: "broadcast",
                event: "msg",
                payload: authPayload,
              });
            }
            logger.info(`AUTH_RESPONSE broadcast status: ${sendRes}`);
          } catch (sendErr) {
            logger.error("Failed to send AUTH_RESPONSE", sendErr);
          }
        } else {
          logger.warn("Remote auth failed: incorrect password proof");
          try {
            await channel.send({
              type: "broadcast",
              event: "msg",
              payload: {
                type: "AUTH_RESPONSE",
                clientNonce,
                success: false,
                error: "Incorrect password. Access denied.",
              },
            });
          } catch (sendErr) {
            logger.error("Failed to send negative AUTH_RESPONSE", sendErr);
          }
        }
        break;
      }

      case "AUTH_RESUME": {
        const { clientNonce, sessionToken, device } = msg;
        if (!get().tokens.has(sessionToken)) {
          try {
            await channel.send({
              type: "broadcast",
              event: "msg",
              payload: {
                type: "AUTH_RESPONSE",
                clientNonce,
                success: false,
                error: "Session expired. Please re-enter password.",
              },
            });
          } catch (err) {
            logger.warn("Failed to send negative AUTH_RESUME response", err);
          }
          return;
        }

        const existingDev = currentSession.connectedDevices.find((d) => d.id === device.id);
        const resumedDev: RemoteDevice = {
          id: device.id,
          name: device.name || existingDev?.name || "Mobile Remote",
          userAgent: device.userAgent || existingDev?.userAgent || "Unknown",
          connectedAt: existingDev?.connectedAt || Date.now(),
          lastSeenAt: Date.now(),
          enabled: existingDev?.enabled ?? true,
          remoteMode: existingDev?.remoteMode ?? "full",
        };
        const updatedDevices = [
          ...currentSession.connectedDevices.filter((d) => d.id !== device.id),
          resumedDev,
        ];
        const nextSession: RemoteSession = {
          ...currentSession,
          status: "connected",
          connectedDevices: updatedDevices,
        };
        persistHostSession(nextSession, get().tokens);
        set({ session: nextSession });

        try {
          const fullSyncState = await buildSyncState();
          const { mediaThumbnails: _omitThumbs, ...syncState } = fullSyncState;
          await channel.send({
            type: "broadcast",
            event: "msg",
            payload: {
              type: "AUTH_RESPONSE",
              clientNonce,
              success: true,
              sessionToken,
              syncState,
            },
          });
        } catch (err) {
          logger.error("Failed to send AUTH_RESUME response", err);
        }
        break;
      }

      case "RTC_OFFER": {
        const { clientId, sdp } = msg;
        if (typeof RTCPeerConnection === "undefined") break;
        const prev = hostPeers.get(clientId);
        if (prev) {
          try { prev.dc?.close(); } catch {}
          try { prev.pc.close(); } catch {}
        }
        try {
          const pc = new RTCPeerConnection({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
          });
          hostPeers.set(clientId, { pc });
          pc.oniceconnectionstatechange = () => {
            if (pc.iceConnectionState === "failed" || pc.iceConnectionState === "closed") {
              const curPeer = hostPeers.get(clientId);
              if (curPeer?.pc === pc) {
                try { curPeer.dc?.close(); } catch {}
                try { pc.close(); } catch {}
                hostPeers.delete(clientId);
              }
            }
          };
          pc.onicecandidate = (ev) => {
            if (ev.candidate) {
              void channel.send({
                type: "broadcast",
                event: "msg",
                payload: {
                  type: "RTC_ICE",
                  clientId,
                  from: "host",
                  candidate: ev.candidate.toJSON(),
                },
              });
            }
          };
          pc.ondatachannel = (ev) => {
            const dc = ev.channel;
            const entry = hostPeers.get(clientId);
            if (entry) entry.dc = dc;
            dc.onmessage = (mEv) => {
              try {
                const parsed = JSON.parse(String(mEv.data)) as RemoteBroadcastMessage;
                if (parsed?.type === "COMMAND" && handleCommandMessageRef) {
                  void handleCommandMessageRef(parsed);
                }
              } catch {
                // Ignore malformed peer packet
              }
            };
          };
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          void channel.send({
            type: "broadcast",
            event: "msg",
            payload: {
              type: "RTC_ANSWER",
              clientId,
              sdp: pc.localDescription ?? answer,
            },
          });
        } catch (rtcErr) {
          logger.warn("Host WebRTC offer handling failed", rtcErr);
        }
        break;
      }

      case "RTC_ICE": {
        if (msg.from !== "client") break;
        const entry = hostPeers.get(msg.clientId);
        if (entry?.pc && msg.candidate) {
          try {
            await entry.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch {
            // Ignore late ICE
          }
        }
        break;
      }

      case "COMMAND": {
        const handleCommandMessage = (handleCommandMessageRef = async (
          cmdMsg: Extract<RemoteBroadcastMessage, { type: "COMMAND" }>,
        ) => {
        const { sessionToken, command, clientId } = cmdMsg;
        if (!get().tokens.has(sessionToken)) {
          logger.warn("Remote command rejected: invalid session token", clientId);
          return;
        }

        const curSess = get().session;
        const currentDev = curSess?.connectedDevices.find((d) => d.id === clientId);
        if (curSess) {
          const updated = curSess.connectedDevices.map((d) =>
            d.id === clientId ? { ...d, lastSeenAt: Date.now() } : d,
          );
          set({ session: { ...curSess, connectedDevices: updated } });
        }

        if (currentDev && currentDev.enabled === false) {
          logger.warn(`Remote command rejected: device ${currentDev.name} (${clientId}) is disabled by host`);
          void channel.send({
            type: "broadcast",
            event: "msg",
            payload: {
              type: "DEVICE_PERMISSION_STATUS",
              deviceId: clientId,
              clientId,
              enabled: false,
            },
          });
          return;
        }

        try {
          switch (command.action) {
            case "SYNC_TAB": {
              if (!currentDev || (currentDev.enabled !== false && currentDev.remoteMode !== "projection_only")) {
                const laptopTab = mapRemoteToLaptopTab(command.tab);
                isApplyingRemoteSync = true;
                try {
                  useWorkspace.getState().setActiveTab(laptopTab);
                } finally {
                  isApplyingRemoteSync = false;
                }
                void channel.send({
                  type: "broadcast",
                  event: "msg",
                  payload: {
                    type: "STATE_DELTA",
                    origin: "host",
                    originClientId: clientId,
                    delta: { activeTab: command.tab },
                  },
                });
              }
              break;
            }

            case "SET_DEVICE_REMOTE_MODE": {
              if (curSess) {
                const updated = curSess.connectedDevices.map((d) =>
                  d.id === clientId ? { ...d, remoteMode: command.mode } : d,
                );
                const nextSession = { ...curSess, connectedDevices: updated };
                persistHostSession(nextSession, get().tokens);
                set({ session: nextSession });
              }
              break;
            }

            case "SYNC_SEARCH": {
              break;
            }

            case "SYNC_SELECT_SONG": {
              // Always record opened song in recents so last-opened appears at the top
              if (command.songId != null) {
                const songs = getSongs() || (await loadSongs().catch(() => []));
                const opened = songs?.find((s) => s.id === command.songId);
                if (opened) {
                  useSongsStore.getState().touchUserSong(opened.id);
                  const firstSlide = opened.slides[0] ?? opened.content;
                  useSongsRecent.getState().touch({
                    songId: opened.id,
                    slideIndex: 0,
                    title: opened.title,
                    preview: truncateGraphemes(firstSlide, 80),
                  });
                }
              }

              const shouldSyncLaptop =
                command.syncLaptop !== false &&
                (!currentDev || (currentDev.enabled !== false && currentDev.remoteMode !== "projection_only"));
              if (shouldSyncLaptop) {
                isApplyingRemoteSync = true;
                try {
                  useWorkspace.getState().setActiveTab("songs");
                  useWorkspace.getState().setSelectedSongId(command.songId);
                  useSongsStore.getState().selectSong(command.songId);
                } finally {
                  isApplyingRemoteSync = false;
                }
                void channel.send({
                  type: "broadcast",
                  event: "msg",
                  payload: {
                    type: "STATE_DELTA",
                    origin: "host",
                    originClientId: clientId,
                    delta: { selectedSongId: command.songId, activeTab: "song" },
                  },
                });
              }
              break;
            }

            case "SYNC_SELECT_TEXT": {
              break;
            }

            case "REQUEST_MEDIA_THUMBS": {
              void broadcastMediaThumbnails();
              break;
            }

            case "SEARCH_SONGS": {
              const q = command.query.trim();
              const filter = command.filter || "all";
              const reqId = command.requestId;
              let songs = getSongs();
              if (!songs || songs.length === 0) {
                try {
                  songs = await loadSongs();
                } catch (e) {
                  logger.warn("Remote SEARCH_SONGS loadSongs failed", e);
                  songs = [];
                }
              }

              const userSongs = useSongsStore.getState().userSongs;
              const favorites = useSongsStore.getState().favorites;
              const recent = useSongsRecent.getState().items;
              const userIds = new Set(userSongs.map((u) => u.id));
              const favIds = new Set(favorites.map((f) => f.id));
              const recentIds = new Set(recent.map((r) => r.songId));

              const matchesFilter = (s: Song) => {
                if (filter === "favorites") return favIds.has(s.id);
                if (filter === "mine") return userIds.has(s.id);
                if (filter === "recent") return recentIds.has(s.id);
                return true;
              };

              let hits: Array<{
                id: number;
                title: string;
                slides: string[];
                slideCount: number;
                scale: string;
                firstLine?: string;
                matchedLine?: string;
                contextLines?: Array<{ text: string; isMatch: boolean }>;
                highlightTokens?: string[];
                isMine?: boolean;
                isFavorite?: boolean;
              }> = [];
              let searchMs: number | undefined;

              if (songs && songs.length > 0) {
                if (!q) {
                  // Match laptop SongsPanel order: recent (last opened/projected) first, then Mine, then library
                  const out: Song[] = [];
                  const seen = new Set<number>();
                  const push = (s?: Song) => {
                    if (!s || seen.has(s.id) || !matchesFilter(s)) return;
                    seen.add(s.id);
                    out.push(s);
                  };

                  if (filter === "all" || filter === "recent") {
                    for (const r of recent) push(songs.find((x) => x.id === r.songId));
                  }
                  if (filter === "all" || filter === "mine") {
                    for (const u of userSongs) push(songs.find((x) => x.id === u.id));
                  }
                  if (filter === "favorites") {
                    for (const f of favorites) push(songs.find((x) => x.id === f.id));
                  }
                  if (filter === "all") {
                    for (let i = 0; i < songs.length && out.length < 35; i++) push(songs[i]);
                  }

                  // Send lightweight metadata (no full slides array) so search stays < 4KB
                  hits = out.slice(0, 35).map((s) => {
                    const fl = firstLineOfSong(s);
                    const ctx = initialContextLines(s);
                    return {
                      id: s.id,
                      title: s.title,
                      slides: [],
                      slideCount: s.slides.length,
                      scale: s.scale,
                      firstLine: fl,
                      matchedLine: fl,
                      contextLines: ctx.length > 0 ? ctx : [{ text: fl, isMatch: false }],
                      highlightTokens: [],
                      isMine: userIds.has(s.id),
                      isFavorite: favIds.has(s.id),
                    };
                  });
                } else {
                  const workerRes = await searchSongsInWorker(q, songs, 80);
                  searchMs = workerRes.searchMs;
                  const rawHits = workerRes.hits
                    .filter((h) => matchesFilter(h.song))
                    .slice(0, 30);
                  hits = rawHits.map((h) => ({
                    id: h.song.id,
                    title: h.song.title,
                    slides: [],
                    slideCount: h.song.slides.length,
                    scale: h.song.scale,
                    firstLine: h.firstLine,
                    matchedLine: h.matchedLine,
                    contextLines: h.contextLines,
                    highlightTokens: h.highlightTokens,
                    isMine: userIds.has(h.song.id),
                    isFavorite: favIds.has(h.song.id),
                  }));
                }
              }

              void channel.send({
                type: "broadcast",
                event: "msg",
                payload: {
                  type: "SONG_SEARCH_RESULTS",
                  requestId: reqId,
                  searchMs,
                  hits,
                },
              });
              break;
            }

            case "GET_SONG_SLIDES": {
              let songs = getSongs();
              if (!songs || songs.length === 0) {
                try {
                  songs = await loadSongs();
                } catch {
                  songs = [];
                }
              }
              const match = songs?.find((s) => s.id === command.songId) ?? null;
              void channel.send({
                type: "broadcast",
                event: "msg",
                payload: {
                  type: "SONG_SLIDES_RESPONSE",
                  requestId: command.requestId,
                  song: match
                    ? {
                        id: match.id,
                        title: match.title,
                        slides: match.slides,
                        scale: match.scale,
                      }
                    : null,
                },
              });
              break;
            }

            case "SEARCH_VERSES": {
              const q = command.query.trim();
              const reqId = command.requestId;
              const lang = command.lang || "ta";
              let bibleData = getBible(lang);
              if (!bibleData) {
                try {
                  bibleData = await loadBible(lang);
                } catch (e) {
                  logger.warn("Remote SEARCH_VERSES loadBible failed", e);
                }
              }
              let hits: Array<{ book: number; chapter: number; verse: number; text: string; bookName: string }> = [];
              if (bibleData && q) {
                const rawHits = searchBible(q, bibleData, lang, 30);
                hits = rawHits.map((h) => ({
                  book: h.book,
                  chapter: h.chapter,
                  verse: h.verse,
                  text: h.text,
                  bookName: h.bookNameLocal || h.bookName,
                }));
              }
              void channel.send({
                type: "broadcast",
                event: "msg",
                payload: {
                  type: "VERSE_SEARCH_RESULTS",
                  requestId: reqId,
                  hits,
                },
              });
              break;
            }

            case "GET_CHAPTER_VERSES": {
              const reqId = command.requestId;
              const lang = command.lang || "ta";
              let bibleData = getBible(lang);
              if (!bibleData) {
                try {
                  bibleData = await loadBible(lang);
                } catch (e) {
                  logger.warn("Remote GET_CHAPTER_VERSES loadBible failed", e);
                }
              }
              if (!bibleData?.[command.book]?.[command.chapter - 1]?.length) {
                await ensureChapterLoaded(lang, command.book, command.chapter);
                bibleData = getBible(lang);
              }
              const verses: string[] = [];
              if (bibleData && bibleData[command.book]?.[command.chapter - 1]) {
                verses.push(...(bibleData[command.book][command.chapter - 1] || []));
              }
              void channel.send({
                type: "broadcast",
                event: "msg",
                payload: {
                  type: "CHAPTER_VERSES_RESPONSE",
                  requestId: reqId,
                  book: command.book,
                  chapter: command.chapter,
                  verses,
                },
              });
              break;
            }

            case "PROJECT_VERSE": {
              let content: ProjectionContent | null = null;
              let verseBook: number | undefined;
              let verseChapter: number | undefined;
              let verseNumber: number | undefined;
              let verseLang: "ta" | "en" = "ta";

              if (command.verseData) {
                verseBook = command.verseData.book;
                verseChapter = command.verseData.chapter;
                verseNumber = command.verseData.verse;
                // Honor laptop bilingual/language display mode when host data is available
                const hostMode = useBibleStore.getState().displayMode;
                verseLang = hostMode === "en" ? "en" : command.directInput?.translation === "English" ? "en" : "ta";
                if (!getBible("ta") && !getBible("en")) {
                  await Promise.all([loadBible("ta").catch(() => null), loadBible("en").catch(() => null)]);
                }
                const projected = projectVerseAt(command.verseData);
                if (projected) {
                  content = latestEmittedContent || projectionEngine.getCurrent();
                } else if (command.directInput) {
                  content = projectVerse(command.directInput);
                }
              } else if (command.directInput) {
                content = projectVerse(command.directInput);
                verseBook = command.directInput.book;
                verseChapter = command.directInput.chapter;
                verseNumber = command.directInput.verse;
                verseLang = command.directInput.translation === "English" ? "en" : "ta";
              }

              if (verseBook !== undefined && verseChapter !== undefined && verseNumber !== undefined) {
                recordVerseRecent(verseBook, verseChapter, verseNumber, command.directInput?.text || "");
              }

              triggerHostLiveBroadcast();

              if (content) {
                const chapterKey =
                  verseBook !== undefined && verseChapter !== undefined
                    ? `${verseLang}:${verseBook}:${verseChapter}`
                    : "";
                let verseDataPayload: RemoteHostSyncState["selectedVerseData"] | undefined = undefined;
                if (chapterKey && chapterKey !== lastBroadcastVerseChapterKey) {
                  let bibleData = getBible(verseLang);
                  if (!bibleData) bibleData = await loadBible(verseLang);
                  const chapterVerses = bibleData?.[verseBook!]?.[verseChapter! - 1];
                  if (chapterVerses && chapterVerses.length > 0) {
                    lastBroadcastVerseChapterKey = chapterKey;
                    verseDataPayload = {
                      book: verseBook!,
                      chapter: verseChapter!,
                      lang: verseLang,
                      verses: chapterVerses,
                    };
                  }
                }

                void get().broadcastDelta({
                  currentLive: {
                    id: content.id,
                    title: content.title,
                    type: "bible_verse",
                    details: (content.body as any)?.text?.slice(0, 300),
                    metadata: content.metadata as any,
                  },
                  ...(verseDataPayload !== undefined ? { selectedVerseData: verseDataPayload } : {}),
                  recentVerses: useBibleRecent.getState().items.slice(0, 12),
                  blackScreen: false,
                });
                suppressNextDebouncedSync();
              }
              break;
            }

            case "PROJECT_SONG_SLIDE": {
              const content = projectSongSlide(command.input);
              triggerHostLiveBroadcast();
              useSongsStore.getState().touchUserSong(command.input.songId);
              useSongsRecent.getState().push({
                songId: command.input.songId,
                slideIndex: command.input.slideIndex,
                title: command.input.title,
                preview: truncateGraphemes(command.input.text, 80),
              });
              void get().broadcastDelta({
                currentLive: {
                  id: content.id,
                  title: content.title,
                  type: "song_slide",
                  details: (content.body as any)?.lines?.slice(0, 4)?.join("\n"),
                  metadata: {
                    ...(content.metadata as any),
                    totalSlides: command.input.totalSlides,
                  },
                },
                blackScreen: false,
              });
              suppressNextDebouncedSync();
              break;
            }

            case "PROJECT_MEDIA": {
              const content = await projectMediaById(command.mediaId);
              triggerHostLiveBroadcast();
              if (content) {
                void get().broadcastDelta({
                  currentLive: {
                    id: content.id,
                    title: content.title,
                    type: content.type,
                    metadata: content.metadata as any,
                  },
                  blackScreen: false,
                });
                suppressNextDebouncedSync();
              }
              break;
            }

            case "PROJECT_PLAYLIST_ITEM": {
              const content = await projectPlaylistById(command.playlistId, command.startIndex);
              triggerHostLiveBroadcast();
              if (content) {
                void get().broadcastDelta({
                  currentLive: {
                    id: content.id,
                    title: content.title,
                    type: content.type,
                    metadata: content.metadata as any,
                  },
                  blackScreen: false,
                });
                suppressNextDebouncedSync();
              }
              break;
            }

            case "RECALL_PREV": {
              const history = useLiveExtras.getState().recallHistory;
              const prev = history[1] ?? history[0];
              if (prev) {
                useProjection.getState().send({ type: "LOAD_TEXT", overlay: prev.overlay });
                const sid = useSessionHistory.getState().activeSessionId;
                if (sid) void logEvent(sid, "TEXT_PROJECTED", `Remote Recall: ${prev.label}`, { module: "remote" });
              }
              break;
            }
            case "RUNSHEET_STEP": {
              const rs = useRunSheet.getState();
              if (rs.items.length === 0) break;
              const nextIdx = Math.max(0, Math.min(rs.items.length - 1, rs.currentIndex + command.delta));
              const item = rs.items[nextIdx];
              if (!item) break;
              rs.setCurrentIndex(nextIdx);
              if (item.kind === "bible" && item.payload.book != null && item.payload.chapter != null && item.payload.verse != null) {
                void projectVerseAt({ book: item.payload.book, chapter: item.payload.chapter, verse: item.payload.verse });
              } else if (item.kind === "song" && item.payload.songId != null) {
                const song = getSongs()?.find((s) => s.id === item.payload.songId);
                if (song) {
                  const si = item.payload.slideIndex ?? 0;
                  projectSongSlide({ songId: song.id, slideIndex: si, totalSlides: song.slides.length || 1, title: song.title, text: song.slides[si] ?? song.content });
                }
              } else if (item.kind === "countdown") {
                useLiveExtras.getState().startCountdown(item.payload.durationSec ?? 300, item.title || "Service starts in", true);
              } else if (item.kind === "media" && item.payload.mediaId) {
                useProjection.getState().send({ type: "LOAD", mediaId: item.payload.mediaId });
              } else {
                projectTextSlide({ title: item.title, text: item.payload.text || item.title, slideIndex: 0, totalSlides: 1, itemId: item.id });
              }
              const sid = useSessionHistory.getState().activeSessionId;
              if (sid) void logEvent(sid, "PLAYLIST_ADVANCED", `Run Sheet: ${item.title}`, { module: "runsheet" });
              break;
            }
            case "STAGE_ALERT": {
              if (command.clear) {
                useLiveExtras.getState().clearStageAlert();
              } else if (command.message?.trim()) {
                useLiveExtras.getState().setStageAlert(command.message, command.kind ?? "info");
                const sid = useSessionHistory.getState().activeSessionId;
                if (sid) void logEvent(sid, "ANNOUNCEMENT_PROJECTED", `Stage Alert: ${command.message}`, { module: "stage" });
              }
              break;
            }
            case "COUNTDOWN_CONTROL": {
              const ex = useLiveExtras.getState();
              if (command.subAction === "START") {
                ex.startCountdown(command.durationSec ?? 300, command.label, command.projectToMain);
                const sid = useSessionHistory.getState().activeSessionId;
                if (sid) void logEvent(sid, "ANNOUNCEMENT_PROJECTED", `Countdown started (${Math.round((command.durationSec ?? 300) / 60)}m)`, { module: "stage" });
              } else if (command.subAction === "PAUSE") {
                ex.pauseCountdown();
              } else if (command.subAction === "RESET") {
                ex.resetCountdown();
              }
              break;
            }
            case "SET_TRANSITION": {
              useLiveExtras.getState().setTransition(command.transition);
              break;
            }
            case "PROJECT_TEXT": {
              const content = projectTextSlide(command.input);
              triggerHostLiveBroadcast();
              void get().broadcastDelta({
                currentLive: {
                  id: content.id,
                  title: content.title,
                  type: "live_text",
                  details: (content.body as any)?.text?.slice(0, 300),
                  metadata: content.metadata as any,
                },
                blackScreen: false,
              });
              suppressNextDebouncedSync();
              break;
            }

            case "TRANSPORT": {
              if (command.subAction === "BLACK") {
                projectionEngine.setBlack(Boolean(command.value));
                void get().broadcastDelta({ blackScreen: Boolean(command.value) });
              } else if (command.subAction === "CLEAR") {
                projectionEngine.clear();
              } else if (command.subAction === "PLAY") {
                projectionEngine.play();
              } else if (command.subAction === "PAUSE") {
                projectionEngine.pause();
              } else if (command.subAction === "NEXT" || command.subAction === "PREV") {
                const delta = command.subAction === "NEXT" ? 1 : -1;
                const cur = projectionEngine.getCurrent() || latestEmittedContent;
                if (cur?.type === "song_slide" && cur.metadata?.songId != null) {
                  const songId = Number(cur.metadata.songId);
                  const curIdx = Number(cur.metadata.slideIndex ?? 0);
                  const song = getSongs()?.find((s) => s.id === songId);
                  if (song && song.slides.length > 0) {
                    const nextIdx = Math.max(0, Math.min(curIdx + delta, song.slides.length - 1));
                    const text = song.slides[nextIdx] ?? song.content;
                    const content = projectSongSlide({
                      songId: song.id,
                      slideIndex: nextIdx,
                      totalSlides: song.slides.length,
                      title: song.title,
                      text,
                    });
                    useSongsRecent.getState().push({
                      songId: song.id,
                      slideIndex: nextIdx,
                      title: song.title,
                      preview: truncateGraphemes(text, 80),
                    });
                    triggerHostLiveBroadcast();
                    void get().broadcastDelta({
                      currentLive: {
                        id: content.id,
                        title: content.title,
                        type: "song_slide",
                        details: (content.body as any)?.lines?.slice(0, 4)?.join("\n"),
                        metadata: { ...(content.metadata as any), totalSlides: song.slides.length },
                      },
                      blackScreen: false,
                    });
                    suppressNextDebouncedSync();
                  }
                } else if (
                  cur?.type === "bible_verse" &&
                  cur.metadata?.book != null &&
                  cur.metadata?.chapter != null &&
                  cur.metadata?.verse != null
                ) {
                  const book = Number(cur.metadata.book);
                  const chapter = Number(cur.metadata.chapter);
                  const verse = Number(cur.metadata.verse);
                  const taCh = getBible("ta")?.[book]?.[chapter - 1];
                  const enCh = getBible("en")?.[book]?.[chapter - 1];
                  const maxVerse = Math.max(taCh?.length ?? 0, enCh?.length ?? 0, 1);
                  const nextVerse = Math.max(1, Math.min(verse + delta, maxVerse));
                  if (projectVerseAt({ book, chapter, verse: nextVerse })) {
                    recordVerseRecent(book, chapter, nextVerse);
                    triggerHostLiveBroadcast();
                    const nextCur = latestEmittedContent || projectionEngine.getCurrent();
                    if (nextCur) {
                      void get().broadcastDelta({
                        currentLive: {
                          id: nextCur.id,
                          title: nextCur.title,
                          type: "bible_verse",
                          details: (nextCur.body as any)?.text?.slice(0, 300),
                          metadata: nextCur.metadata as any,
                        },
                        recentVerses: useBibleRecent.getState().items.slice(0, 20),
                        blackScreen: false,
                      });
                      suppressNextDebouncedSync();
                    }
                  }
                } else {
                  if (delta > 0) projectionEngine.next();
                  else projectionEngine.prev();
                }
              }
              break;
            }

            case "REPROJECT_HISTORY": {
              const item = command.item;
              if (item.metadata?.verseData) {
                projectVerseAt(item.metadata.verseData);
              } else if (item.metadata?.slideInput) {
                projectSongSlide(item.metadata.slideInput);
              } else if (item.metadata?.mediaId) {
                await projectMediaById(item.metadata.mediaId);
              } else if (item.metadata?.textInput) {
                projectTextSlide(item.metadata.textInput);
              }
              triggerHostLiveBroadcast();
              break;
            }
          }

          const isFastAction =
            command.action.startsWith("PROJECT_") ||
            command.action === "SYNC_TAB" ||
            command.action === "SYNC_SELECT_SONG" ||
            (command.action === "TRANSPORT" &&
              (command.subAction === "NEXT" || command.subAction === "PREV"));
          if (!isFastAction) {
            void get().broadcastSyncState();
          }
        } catch (err) {
          logger.error("Failed to execute remote command", err);
        }
        });
        await handleCommandMessage(msg);
        break;
      }

      case "HEARTBEAT": {
        const curSess = get().session;
        if (curSess) {
          const updated = curSess.connectedDevices.map((d) =>
            d.id === msg.clientId ? { ...d, lastSeenAt: Date.now() } : d,
          );
          set({ session: { ...curSess, connectedDevices: updated } });
        }
        break;
      }
    }
  });

  channel.subscribe((status) => {
    logger.info(`Host remote channel [${channelName}] status: ${status}`);
    if (status === "SUBSCRIBED") {
      onSubscribed?.();
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
      if (isManualHostEnd) return;
      const cur = get();
      if (cur.session?.sessionId === sessionId && cur.channel === channel) {
        setTimeout(() => {
          if (isManualHostEnd) return;
          const latest = get();
          if (latest.session?.sessionId === sessionId && latest.channel === channel) {
            logger.info(`Re-subscribing host remote channel [${channelName}] after ${status}`);
            void get().ensureHostChannelConnected();
          }
        }, 1500);
      }
    }
  });

  return channel;
}

// ── Workspace State Subscriptions (Laptop User -> Mobile Remote) ───────────────

// Debounce helper: collapses rapid-fire sync triggers into one broadcast per 50ms
function makeDebouncedSync(delayMs: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let suppressUntil = 0; // epoch ms — suppress if a fast delta was already sent

  const trigger = () => {
    if (Date.now() < suppressUntil) return; // fast projection delta already sent — skip
    if (timer !== null) return; // already scheduled
    timer = setTimeout(() => {
      timer = null;
      if (Date.now() < suppressUntil) return;
      const { session, channel } = useHostRemote.getState();
      if (session && channel) {
        void useHostRemote.getState().broadcastSyncState();
      }
    }, delayMs);
  };

  /** Call after a fast broadcastDelta() was already dispatched for a projection action */
  const suppressFor = (ms: number) => {
    suppressUntil = Date.now() + ms;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return { trigger, suppressFor };
}

const debouncedSync = makeDebouncedSync(50);

/** Call this after every fast PROJECT_* broadcastDelta to prevent the debounced full-sync from firing redundantly */
export function suppressNextDebouncedSync(ms = 120) {
  debouncedSync.suppressFor(ms);
}

if (typeof window !== "undefined") {
  let prevSelectedSongId = useWorkspace.getState().selectedSongId;
  let prevActiveTab = useWorkspace.getState().activeTab;

  useWorkspace.subscribe((state) => {
    if (isApplyingRemoteSync) {
      prevActiveTab = state.activeTab;
      prevSelectedSongId = state.selectedSongId;
      return;
    }
    const { session, channel, broadcastDelta } = useHostRemote.getState();
    if (!session || !channel) return;

    // Active tab changed on laptop -> broadcast to remotes
    if (state.activeTab !== prevActiveTab) {
      prevActiveTab = state.activeTab;
      const remoteTab = mapLaptopToRemoteTab(state.activeTab);
      void broadcastDelta({ activeTab: remoteTab });
    }

    // Selected song changed on laptop -> broadcast song data (all slides) to remotes immediately
    if (state.selectedSongId !== prevSelectedSongId) {
      prevSelectedSongId = state.selectedSongId;
      const songs = getSongs();
      const match = songs?.find((s) => s.id === state.selectedSongId);
      const selectedSongData = match
        ? { id: match.id, title: match.title, slides: match.slides, scale: match.scale }
        : null;
      void broadcastDelta({ selectedSongId: state.selectedSongId, selectedSongData });
    }
  });

  // Projection Engine listener: debounced — only one sync per 50ms burst
  projectionEngine.onAny(() => {
    debouncedSync.trigger();
  });

  // Projection Events: capture latest content + debounced sync
  projectionEvents.on("CONTENT_PROJECTED", (e) => {
    latestEmittedContent = e.content;
    debouncedSync.trigger();
  });

  projectionEvents.on("CONTENT_CLEARED", () => {
    latestEmittedContent = null;
    debouncedSync.trigger();
  });

  // Projection Store subscriber: debounced sync on overlay/black/clear changes
  useProjection.subscribe(() => {
    debouncedSync.trigger();
  });

  if (!window.location.pathname.startsWith("/remote") && !window.location.pathname.startsWith("/live")) {
    void useHostRemote.getState().restoreHostSession();
    const checkHostConnection = () => {
      void useHostRemote.getState().ensureHostChannelConnected();
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") checkHostConnection();
    });
    window.addEventListener("online", checkHostConnection);
    setInterval(checkHostConnection, 25000);
  }
}
