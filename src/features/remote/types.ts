/**
 * Remote Control protocol definitions and payload types.
 */
import type { ProjectVerseInput } from "@/projection/adapters/bible.adapter";
import type { ProjectSlideInput } from "@/projection/adapters/song.adapter";
import type { ProjectTextInput } from "@/projection/adapters/text.adapter";

export type RemoteSessionStatus = "idle" | "waiting" | "connected" | "ended";

export type ActiveRemoteTab = "verse" | "song" | "media" | "text";

export interface RemoteDevice {
  id: string;
  name: string;
  userAgent: string;
  connectedAt: number;
  lastSeenAt: number;
  enabled?: boolean;
  remoteMode?: "full" | "projection_only";
}

export interface RemoteSession {
  sessionId: string;
  salt: string;
  passwordPlain: string;
  passwordHash: string;
  status: RemoteSessionStatus;
  createdAt: number;
  connectedDevices: RemoteDevice[];
}

export interface RemoteRecentItem {
  id: string;
  title: string;
  type: string;
  projectedAt: number;
  metadata?: Record<string, any>;
}

export interface RemoteRecentVerseItem {
  book: number;
  chapter: number;
  verse: number;
  ref: string;
  text: string;
  at: number;
}

export interface RemoteHostSyncState {
  activeTab?: ActiveRemoteTab;
  searchQuery?: {
    verse?: string;
    song?: string;
    media?: string;
    text?: string;
  };
  selectedSongId: number | null;
  selectedTextId: string | null;
  /** Full song data for the currently selected song — carries all slides to mobile so the phone doesn't need to search */
  selectedSongData?: {
    id: number;
    title: string;
    slides: string[];
    scale?: string;
  } | null;
  /** Chapter verses pushed from host when a verse is projected — phone uses this directly without a GET_CHAPTER_VERSES round-trip */
  selectedVerseData?: {
    book: number;
    chapter: number;
    lang: "ta" | "en";
    verses: string[];
  } | null;
  currentLive: {
    id?: string;
    title: string;
    type: string;
    details?: string;
    metadata?: Record<string, any>;
  } | null;
  blackScreen: boolean;
  recentHistory: RemoteRecentItem[];
  recentVerses?: RemoteRecentVerseItem[];
  mediaList: Array<{
    id: string;
    name: string;
    type: "image" | "video";
    durationMs?: number;
    thumbnailUrl?: string;
    folderId?: string | null;
    folderName?: string;
  }>;
  mediaFolders?: Array<{
    id: string;
    name: string;
  }>;
  mediaThumbnails?: Record<string, string>;
  playlistList?: Array<{
    id: string;
    name: string;
    items: Array<{
      id: string;
      mediaId: string;
      label?: string;
      notes?: string;
    }>;
  }>;
  textList: Array<{
    id: string;
    title: string;
    content: string;
  }>;
}

// ── Wire Message Payloads (Supabase Realtime Broadcast) ────────────────────────

export interface RemoteAuthRequestPayload {
  type: "AUTH_REQUEST";
  clientNonce: string;
  authProof: string;
  device: {
    id: string;
    name: string;
    userAgent: string;
  };
}

export interface RemoteAuthResumePayload {
  type: "AUTH_RESUME";
  clientNonce: string;
  sessionToken: string;
  device: {
    id: string;
    name: string;
    userAgent: string;
  };
}

export interface RemoteAuthResponsePayload {
  type: "AUTH_RESPONSE";
  clientNonce: string;
  success: boolean;
  sessionToken?: string;
  error?: string;
  syncState?: RemoteHostSyncState;
}

export interface RemoteStateSyncPayload {
  type: "STATE_SYNC";
  syncState: RemoteHostSyncState;
}

export interface RemoteStateDeltaPayload {
  type: "STATE_DELTA";
  origin: "host" | "remote";
  originClientId?: string;
  delta: Partial<RemoteHostSyncState>;
}

export interface RemoteDevicePermissionPayload {
  type: "DEVICE_PERMISSION_STATUS";
  deviceId: string;
  clientId?: string;
  enabled: boolean;
}

export interface RemoteDeviceDisconnectedPayload {
  type: "DEVICE_DISCONNECTED";
  deviceId: string;
  clientId?: string;
  reason?: string;
}

export interface RemoteSessionEndedPayload {
  type: "SESSION_ENDED";
  reason?: string;
}

export type RemoteCommandAction =
  | {
      action: "PROJECT_VERSE";
      verseData: {
        book: number;
        chapter: number;
        verse: number;
      };
      directInput?: ProjectVerseInput;
    }
  | {
      action: "PROJECT_SONG_SLIDE";
      input: ProjectSlideInput;
    }
  | {
      action: "PROJECT_MEDIA";
      mediaId: string;
    }
  | {
      action: "PROJECT_PLAYLIST_ITEM";
      playlistId: string;
      startIndex: number;
    }
  | {
      action: "PROJECT_TEXT";
      input: ProjectTextInput;
    }
  | {
      action: "TRANSPORT";
      subAction: "BLACK" | "CLEAR" | "PLAY" | "PAUSE" | "NEXT" | "PREV";
      value?: boolean | number;
    }
  | {
      action: "SYNC_TAB";
      tab: ActiveRemoteTab;
      originClientId?: string;
    }
  | {
      action: "SET_DEVICE_REMOTE_MODE";
      mode: "full" | "projection_only";
    }
  | {
      action: "SYNC_SEARCH";
      tab: ActiveRemoteTab;
      query: string;
    }
  | {
      action: "SYNC_SELECT_SONG";
      songId: number | null;
      syncLaptop?: boolean;
    }
  | {
      action: "SYNC_SELECT_TEXT";
      textId: string | null;
    }
  | {
      action: "REPROJECT_HISTORY";
      item: RemoteRecentItem;
    }
  | {
      action: "REQUEST_MEDIA_THUMBS";
    }
  | {
      action: "RECALL_PREV";
    }
  | {
      action: "RUNSHEET_STEP";
      delta: 1 | -1;
    }
  | {
      action: "STAGE_ALERT";
      message: string;
      kind?: "info" | "warning" | "nursery";
      clear?: boolean;
    }
  | {
      action: "COUNTDOWN_CONTROL";
      subAction: "START" | "PAUSE" | "RESET";
      durationSec?: number;
      label?: string;
      projectToMain?: boolean;
    }
  | {
      action: "SET_TRANSITION";
      transition: "none" | "fade" | "slide" | "blur";
    }
  | {
      action: "SEARCH_SONGS";
      query: string;
      filter?: "all" | "recent" | "mine" | "favorites";
      requestId: string;
    }
  | {
      action: "GET_SONG_SLIDES";
      songId: number;
      requestId: string;
    }
  | {
      action: "SEARCH_VERSES";
      query: string;
      lang: "en" | "ta";
      requestId: string;
    }
  | {
      action: "GET_CHAPTER_VERSES";
      book: number;
      chapter: number;
      lang: "en" | "ta";
      requestId: string;
    };

export interface RemoteCommandPayload {
  type: "COMMAND";
  sessionId: string;
  sessionToken: string;
  clientId: string;
  command: RemoteCommandAction;
}

export interface RemoteSongSearchResultsPayload {
  type: "SONG_SEARCH_RESULTS";
  requestId: string;
  searchMs?: number;
  hits: Array<{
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
  }>;
}

export interface RemoteSongSlidesPayload {
  type: "SONG_SLIDES_RESPONSE";
  requestId: string;
  song: {
    id: number;
    title: string;
    slides: string[];
    scale?: string;
  } | null;
}

export interface RemoteVerseSearchResultsPayload {
  type: "VERSE_SEARCH_RESULTS";
  requestId: string;
  hits: Array<{
    book: number;
    chapter: number;
    verse: number;
    text: string;
    bookName: string;
  }>;
}

export interface RemoteChapterVersesPayload {
  type: "CHAPTER_VERSES_RESPONSE";
  requestId: string;
  book: number;
  chapter: number;
  verses: string[];
}

export interface RemoteHeartbeatPayload {
  type: "HEARTBEAT";
  clientId: string;
  sessionId: string;
}

export interface RemoteRtcOfferPayload {
  type: "RTC_OFFER";
  clientId: string;
  sdp: RTCSessionDescriptionInit;
}

export interface RemoteRtcAnswerPayload {
  type: "RTC_ANSWER";
  clientId: string;
  sdp: RTCSessionDescriptionInit;
}

export interface RemoteRtcIcePayload {
  type: "RTC_ICE";
  clientId: string;
  from: "host" | "client";
  candidate: RTCIceCandidateInit;
}

export type RemoteBroadcastMessage =
  | RemoteAuthRequestPayload
  | RemoteAuthResumePayload
  | RemoteAuthResponsePayload
  | RemoteStateSyncPayload
  | RemoteStateDeltaPayload
  | RemoteSessionEndedPayload
  | RemoteCommandPayload
  | RemoteHeartbeatPayload
  | RemoteRtcOfferPayload
  | RemoteRtcAnswerPayload
  | RemoteRtcIcePayload
  | RemoteSongSearchResultsPayload
  | RemoteSongSlidesPayload
  | RemoteVerseSearchResultsPayload
  | RemoteChapterVersesPayload
  | RemoteDevicePermissionPayload
  | RemoteDeviceDisconnectedPayload;
