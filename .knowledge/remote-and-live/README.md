# Remote Control & Live QR Streaming

VersoLyn features two independent real-time wireless projection systems powered by **Supabase Realtime WebSocket Broadcast Channels**:

1. **Remote Control**: Bidirectional authenticated control for operators, pastors, and worship leaders.
2. **Live QR**: View-only streaming for the congregation and overflow rooms.

---

## 1. Remote Control Architecture (`src/features/remote/`)

```
┌─────────────────────────────────┐                       ┌─────────────────────────────────┐
│     Laptop Host Controller      │                       │      Mobile Phone Controller    │
│  (src/routes/project.tsx /      │                       │     (src/routes/remote.tsx)     │
│   src/features/remote/)         │                       │                                 │
│                                 │                       │                                 │
│ 1. Generates sessionId & salt   │                       │                                 │
│ 2. Subscribes to Realtime:      │                       │                                 │
│    channel 'vp_remote_{id}'     │                       │                                 │
│ 3. Displays QR code on screen   │                       │                                 │
│                                 │      Scan QR Code     │                                 │
│                                 │◄──────────────────────┤ 4. Reads sessionId & password   │
│                                 │                       │ 5. Generates random clientNonce │
│                                 │     AUTH_REQUEST      │ 6. Computes SHA-256 authProof   │
│                                 │◄──────────────────────┤    (salted challenge-response)  │
│ 7. Verifies proof locally       │                       │                                 │
│ 8. Computes sessionToken        │     AUTH_RESPONSE     │                                 │
│ 9. Sends full syncState         ├──────────────────────►│ 10. Stores sessionToken         │
│                                 │                       │                                 │
│                                 │        COMMAND        │                                 │
│ 12. Validates sessionToken      │◄──────────────────────┤ 11. Dispatches projection cue   │
│ 13. Calls Projection Adapter    │                       │     (Verse / Song / Media / Tr.)│
│ 14. Projects live on screen     │      STATE_DELTA      │                                 │
│                                 ├──────────────────────►│ 15. Updates UI to live preview  │
└─────────────────────────────────┘                       └─────────────────────────────────┘
```

---

## 2. Zero-Knowledge Cryptographic Authentication Flow

Implemented using the standard Web Crypto API in `src/features/remote/remote-crypto.ts`.

### Security Invariant
**The plaintext password is NEVER transmitted across the network.**

### The Handshake Steps:
1. **Host Setup**:
   * Host generates `sessionId` (e.g. `vp-48kmz2`).
   * Host generates 16-character cryptographic salt (`generateSalt()`).
   * Host creates 6-character user-friendly passphrase (`passwordPlain`).
2. **Client Challenge Computation**:
   * Client generates a unique random `clientNonce`.
   * Client calculates:
     $$\text{authProof} = \text{SHA256}(\text{password} + \text{"::"} + \text{salt} + \text{"::"} + \text{sessionId} + \text{"::"} + \text{clientNonce})$$
3. **Verification**:
   * Client sends `AUTH_REQUEST { clientNonce, authProof, device }`.
   * Host independently calculates the exact same hash using its local `passwordPlain`.
   * If `calculatedProof === receivedProof`:
     * Host issues `sessionToken = SHA256("TOKEN::" + sessionId + "::" + clientNonce + "::" + password)`.
     * Host responds with `AUTH_RESPONSE { success: true, sessionToken, syncState }`.
4. **Command Execution**:
   * Every incoming `COMMAND` payload is verified against `sessionToken`. Unauthorized commands are dropped immediately.

---

## 3. Remote Capabilities & Ergonomics

The mobile remote app is optimized for single-thumb smartphone operation during live church services:
* **Bidirectional Tab & Song Synchronization**: When **Sync** mode (`remoteControlMode === "full"`) is enabled, switching tabs on the phone dispatches `SYNC_TAB` to switch the laptop view, and switching tabs on the laptop dispatches `STATE_DELTA { activeTab }` to switch the phone view. Selecting a song on the phone dispatches `SYNC_SELECT_SONG` which immediately switches the laptop to the Songs tab and selects the song to display its lyric slides.
* **Full Song Slide Delivery (`selectedSongData`)**: When the laptop selects a song, the host broadcasts `STATE_DELTA { selectedSongId, selectedSongData: { id, title, slides[], scale } }`. The phone's `MobileSongTab` uses this to auto-open the slide view with **all slides** instantly — no phone-side search needed. This fixes the "only 1 slide" bug that occurred when the laptop-selected song wasn't in the phone's search results.
* **0ms Optimistic Feedback & Anti-Jitter**: Verse cards, song slides, and media cards use local optimistic live state (`optimisticLiveVerse`, `optimisticLiveSlide`, `optimisticLiveMediaId`). Tapping a verse or slide instantly renders the glowing `LIVE` badge in 0ms without waiting for WebSocket roundtrips or being reverted by out-of-order in-flight network packets.
* **Lightweight Delta Broadcasting**: Fast projection actions (`PROJECT_VERSE`, `PROJECT_SONG_SLIDE`, `PROJECT_MEDIA`, `PROJECT_TEXT`) bypass heavy Dexie database queries and broadcast sub-kilobyte `STATE_DELTA` packets directly to connected clients for near-instant latency.
* **Debounced Full-Sync (50ms coalesce)**: `projectionEngine.onAny()`, `projectionEvents.on("CONTENT_PROJECTED")`, and `useProjection.subscribe()` all share a single `makeDebouncedSync(50)` debouncer. All rapid-fire events collapse into one `broadcastSyncState()` per 50ms burst — eliminating the 3× redundant full-syncs that previously fired per projection action.
* **Fast-Projection Suppression Guard**: After every `broadcastDelta()` for a `PROJECT_*` action, `suppressNextDebouncedSync(120)` is called. This suppresses the debounced full-sync for 120ms, preventing a redundant full STATE_SYNC from following a fast STATE_DELTA.
* **Bottom Navigation**: Fixed thumb-zone navigation bar switching between **Verse**, **Song**, **Media**, and **Text**.
* **Docked "Now Playing" Mini-Bar**: Docked above the bottom navigation, providing real-time live projection status, current slide counters (`Slide X/Y`), and inline `Prev`/`Next` slide triggers without opening a modal.
* **Bible Tab**: Book picker with instant text filtering, dedicated rapid Chapter Picker Grid modal, and Tamil/English bilingual switching.
* **Song Tab**: Instant search against ~17,000 songs (`SEARCH_SONGS`), filter pills (`All Songs`, `Recent`, `Mine`, `Favorites`), lyric snippet & `Mine`/favorite badges, empty-query laptop-parity ordering (last opened/projected `useSongsRecent` first, then `Mine`, then library), split slide cards with slide sequence badges, active live glowing borders, and floating quick navigation.
* **Media Tab**: 16:9 `aspect-video` media cards inside a block scroll container (`flex-1 min-h-0 overflow-y-auto`) wrapping a separate `grid grid-cols-2 gap-3` (never put `display: grid` directly on `flex-1 overflow-y-auto` or `overflow-hidden` grid items will collapse to 0px minimum height) with uncropped `object-contain` + `decoding="async"`, compact 360x203 JPEG thumbnails (`<45KB` byte-budgeted Realtime batches requested on-demand when Media tab opens), type & folder filters, and active live projection badges.
* **Session Persistence & Anti-Reload Resilience**: Client persists `{ sessionId, salt, sessionToken }` in `localStorage` (`vp_remote_saved_session`) and host persists active session/tokens in `localStorage` (`vp_remote_host_session`, 24h TTL) so reloading or reopening tabs preserves the QR link until `endSession()`. `ensureHostChannelConnected()` removes old channels *before* creating a new one (preventing Supabase topic-leave races on reconnect) and checks `visibilitychange`/`online`/25s health. Client `connectChannel` tracks `activeConnectId` and cleans up timed-out channels. `overscroll-behavior-y: none` disables pull-to-refresh, `beforeunload` guards connected reloads, and Screen Wake Lock keeps the phone screen awake.
* **Mobile GPU & Thermal Optimization**: Remote UI uses `useShallow` Zustand selectors across all tabs/sheets, lazy-mounts tabs on first visit (`visitedTabs`), avoids `backdrop-blur-*` compositing layers and infinite `animate-pulse`/`animate-ping` loops on persistent chrome/cards, and closes unreachable WebRTC ICE peers after 10s.
* **Step Transport for Songs & Verses**: `TRANSPORT NEXT`/`PREV` in the docked mini-bar and Live Modal advances song slides or Bible verses (via `projectVerseAt`) in addition to media playlists.
* **Re-Projection History**: `HistoryEntry.metadata` carries `verseData`/`slideInput`/`mediaId`/`textInput` so tapping any item in `MobileRecentSheet` (`REPROJECT_HISTORY`) re-projects reliably.
* **Text Tab**: Quick one-tap preset announcement chips (*Welcome*, *Opening Prayer*, *Offering & Tithes*, *Benediction*), custom message authoring (empty title projects without a header — never `"Untitled"` or `"Announcement"`), and saved church announcements.
* **Transport Dock**: Dedicated Blackout toggle, Stage Clear, and instant stage simulation preview.
* **Offloaded Host Search**: Mobile phones do not download the 30MB+ Bible or song datasets. Song search queries (`SEARCH_SONGS`) execute inside the shared Web Worker (`searchSongsInWorker` in `use-song-search-worker.ts`, pre-warmed on session start) so phone gets the exact same 36ms trigram + Tanglish + LRU ranking as Laptop `SongsPanel`, returning compact ~5KB metadata hits (`slideCount`, `contextLines`, `highlightTokens`, empty `slides[]`) and lazy-loading single-song slides via `GET_SONG_SLIDES` with client-side LRU caches (`songSearchCache`, `songSlidesCache`, `verseSearchCache`, `chapterCache`). Host wraps `loadBible`/`loadSongs` in `try/catch` so missing datasets reply immediately with empty results instead of stalling the phone on timeouts.

### Key Invariants (added 2026-09-20)
| Invariant | Detail |
|---|---|
| `selectedSongData` in `RemoteHostSyncState` | Carries `{ id, title, slides[], scale? }` — always populated when `selectedSongId` is set and songs are loaded |
| `PROJECT_VERSE` chapter delta dedup | `lastBroadcastVerseChapterKey` ensures `selectedVerseData` (full chapter verses) is only included in `STATE_DELTA` when the chapter changes, keeping same-chapter verse taps `<1KB` |
| WebRTC P2P LAN DataChannel | `RTC_OFFER`/`RTC_ANSWER`/`RTC_ICE` negotiate a direct `RTCDataChannel` (`vp-remote`) over Supabase Realtime signaling; when open, commands & replies travel over LAN (`<5ms`) with automatic Supabase fallback; client closes unreachable ICE peers after 10s to save battery |
| Service Playlists & Media Folders | `buildSyncState()` syncs `mediaFolders` + `playlistList` (`MobilePlaylistsSheet.tsx` + `PROJECT_PLAYLIST_ITEM`) |
| Song DB Upsert Sync | `upsertSongInCacheAndDb()` in `src/lib/songs/loader.ts` persists new/edited songs from `useSongsStore` to IndexedDB and Supabase `public.songs` |
| Session Reconnect Resilience | `ensureHostChannelConnected()` awaits `removeChannel` *before* `createHostChannel` and recovers from `CHANNEL_ERROR`/`TIMED_OUT`/`CLOSED` + `visibilitychange`/`online`; `AUTH_RESPONSE` omits `mediaThumbnails`; client `activeConnectId` prevents stale timeouts from clobbering fresh auth |
| `suppressNextDebouncedSync(ms)` | Must be called after every `PROJECT_*` `broadcastDelta()` in the host COMMAND handler |
| `debouncedSync` coalesces 3 listeners | `projectionEngine.onAny`, `CONTENT_PROJECTED`, `useProjection.subscribe` — all share one 50ms debouncer |
| `MobileSongTab` auto-opens slide view | `useEffect([selectedSongData, remoteControlMode])` auto-sets `activeSong` **only in Sync (`"full"`) mode** when `selectedSongData.id !== lastAutoOpenedSongIdRef.current` and outside the 1.5s post-tap guard (`lastUserSelectAtRef`), so Solo mode and newly tapped songs are never hijacked back to the laptop's song by `STATE_SYNC` |
| `MobileVerseTab` auto-navigates on verse project | `useEffect([currentLive, debouncedQuery])` sets `activeBook`+`activeChapter` when `currentLive.type === "bible_verse"` and not actively searching |
| `MobileVerseTab` skips GET_CHAPTER_VERSES | `useEffect([selectedVerseData])` populates `chapterVerses` directly; chapter load effect short-circuits when `selectedVerseData` matches current book+chapter |
| `song-search.worker.ts` queryCache guard | Never cache search results while `isIndexing === true` and call `clearQueryCache()` upon `INDEXED_COMPLETE` so early partial/empty Tanglish queries don't poison the cache |
| `requestSongSearch` timeout | 6000ms host-response timeout before falling back to Supabase `.ilike` (prevents premature Tanglish failure during cold host indexing) |

---

## 4. Live QR Congregation Streaming (`src/features/live-qr/`)

A dedicated public broadcast service completely decoupled from the remote control:

* **Host Store**: `src/features/live-qr/live-qr-host.store.ts`
* **Client Store**: `src/features/live-qr/live-qr-client.store.ts`
* **Route**: `/live?t={token}` (`src/routes/live.tsx`)
* **Realtime Channel**: `vp_live_{token}`

### Performance Optimizations for Congregation Wi-Fi:
* **High-Definition Image Streaming**: Projected images are rendered to an off-screen canvas up to $1280\text{px}$ wide with `imageSmoothingQuality = "high"` and compressed as JPEG ($0.82$ quality) providing sharp HD projection for mobile screens while maintaining sub-100KB payload efficiency.
* **Text Priority Overlays**: Text projections (`bible_verse`, `song_slide`, `live_text`) immediately take precedence over earlier background media in the live QR broadcast resolver.
* **Text Mirroring**: Verses and lyrics are transmitted as raw text objects with typographic styling tokens. The phone reconstructs the exact visual layout on its local GPU without consuming video streaming bandwidth.
* **Auto-Expiration**: Presets for 1 hour, 3 hours, 6 hours, 12 hours, 1 day, 3 days, or 7 days.

---

## 5. Performance Architecture & Instant Tab Navigation

To prevent UI thread freezes during tab transitions, the application employs:
* **Route-Level Code Splitting**: All major routes (`/library`, `/playlists`, `/project`, `/settings`) are lazy loaded with React `Suspense` and render instant (<16ms) glassmorphic skeletons (`src/components/skeletons/RouteSkeletons.tsx`).
* **Internal Workspace Tab Isolation**: `WorkspaceTabsPanel.tsx` dynamically loads `LibraryPage`, `BiblePanel`, `SongsPanel`, and `TextPanel` on-demand using `React.lazy()` with `LazyKeepAlive` preservation so inactive tabs don't consume memory or block tab switching.
* **Progressive Dataset Streaming**:
  * Songs (`src/lib/songs/loader.ts`): Immediate tier-1 batch of 150 songs unblocks search UI in ~80ms; remaining ~17,000 songs stream in the background with micro-yield thread pauses. Removed synchronous 85,000-line slide stemming loop from the main thread.
  * Bible (`src/lib/bible/loader.ts`): Foundation batch (2,000 verses in ~120ms) loads instantly; remaining books background stream without 32 concurrent request spikes. `ensureChapterLoaded(lang, book, chapter)` delivers <30ms on-demand lookups.
* **Startup Contention Elimination**: `startup-manager.ts` deferred bulk downloads to idle time via `requestIdleCallback` (4.5s delay).
* **Search Debouncing**: Library toolbar search queries are debounced by 150ms.
* **Playlist Thumbnail Caching**: `PlaylistCard` prioritizes the first 4 items for thumbnail mosaics with an in-memory `Map<string, MediaRecord>` cache, avoiding hundreds of concurrent IndexedDB queries.
