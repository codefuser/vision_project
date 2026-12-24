# Frontend Architecture & UI Structure

## 1. Frontend Technology Stack

* **Framework**: React 19.2.0 (`react`, `react-dom`)
* **Routing**: TanStack Router 1.168 (`@tanstack/react-router`, `@tanstack/router-plugin`)
* **Styling**: TailwindCSS v4 (`@tailwindcss/vite`, `tailwindcss`, `tw-animate-css`)
* **UI Components**: Radix UI headless primitives (Accordion, Alert Dialog, Aspect Ratio, Dialog, Dropdown, Popover, Select, Slider, Switch, Tabs, Tooltip, etc.)
* **List Virtualization**: TanStack Virtual 3.14 (`@tanstack/react-virtual`)
* **Drag & Drop**: `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`
* **Split Resizing**: `react-resizable-panels` 4.6
* **Notifications**: `sonner` 2.0
* **Icons**: `lucide-react`

---

## 2. Routing Structure (`src/routes/`)

TanStack Router utilizes **file-based routing**. The route tree is auto-generated in `src/routeTree.gen.ts`.

| Route File | URL Path | Component Rendered | Purpose |
| :--- | :--- | :--- | :--- |
| `__root.tsx` | App Root | `RootShell` + `RootComponent` | Root HTML shell, fonts, meta tags, isolation routing, AppShell provider. |
| `index.tsx` | `/` | `IndexRoute` | Entry point. Reads `settings.defaultStartupPage` and redirects or renders Library. |
| `project.tsx` | `/project` | `ProjectRoute` | Branching route: renders `ProjectionWindow` in popup mode, `ProjectionWorkspace` in control mode. |
| `library.tsx` | `/library` | `LibraryPage` | Standalone media manager (driven by `FileManagerLayout`). |
| `playlists.tsx` | `/playlists` | `PlaylistsPage` | Playlist list, creation, duplication, and quick-projection. |
| `playlists.$id.tsx` | `/playlists/:id` | `PlaylistEditor` | Drag-and-drop playlist timeline editor with duration, transitions, and notes. |
| `service.$id.tsx` | `/service/:id` | `ServiceMode` | Distraction-free live service cue sheet runner for church operators. |
| `history.tsx` | `/history` | Layout / Outlet | Parent layout for session history. |
| `history.index.tsx`| `/history` | `SessionListPage` | Searchable list of past church services with event summary stats. |
| `history.$id.tsx` | `/history/:id` | `SessionDetailPage` | Chronological event timeline of projected verses, lyrics, media, and themes. |
| `remote.tsx` | `/remote` | `MobileRemoteApp` | Mobile phone remote control application for pastors and operators. |
| `live.tsx` | `/live` | `LiveViewerPage` | Public live projection viewer for congregation smartphones. |
| `stage.tsx` | `/stage` | `StageMonitorPage` | Isolated confidence monitor (current/next slide, clock, countdown, stage/nursery alerts). |
| `lower-third.tsx` | `/lower-third` | `LowerThirdPage` | Isolated OBS/YouTube Live lower-third overlay (transparent, chroma green/blue, dark). |
| `settings.tsx` | `/settings` | `SettingsPage` | System settings, typography preferences, backup triggers. |
| `shortcuts.tsx` | `/shortcuts` | `ShortcutsPage` | Interactive searchable directory of all registered keyboard shortcuts. |
| `developer-hub.tsx`| `/developer-hub` | `DeveloperHubPage` | Project story, tech stack details, open source information. |
| `roadmap.tsx` | `/roadmap` | `RoadmapPage` | Version history, milestone progress, and planned features. |
| `contact.tsx` | `/contact` | `ContactPage` | Developer contact info, feedback form, and custom software inquiry. |

---

## 3. App Shell & Layout System

### Root Shell Isolation Logic (`src/routes/__root.tsx`)
```tsx
const isProjectorPopup = typeof window !== "undefined" && window.opener != null && window.name === "church-projector";
const isRemote = pathname === "/remote" || pathname.startsWith("/remote/");
const isLive = pathname === "/live" || pathname.startsWith("/live/");
const isStage = pathname === "/stage" || pathname.startsWith("/stage/");
const isLowerThird = pathname === "/lower-third" || pathname.startsWith("/lower-third/");
const isIsolated = isProjectorPopup || isRemote || isLive || isStage || isLowerThird;
```
* When `isIsolated === true`, the application renders **only** the target page `<Outlet />` without sidebar, top bars, keyboard handlers, or shortcut dialogs.
* When `isIsolated === false`, the application mounts:
  * `GlobalShortcuts`: Active global keyboard listener.
  * `ShortcutsDialog`: Modal listing shortcuts (`?`).
  * `CommandPalette`: Quick jump palette (`Ctrl+K`).
  * `AppShell`: Checks authentication state via `useAuthStore`.
    * If `!isInitialized`: Renders full-screen sleek loader (`Initializing VersoLyn...`).
    * If `!isAuthenticated()`: Renders dedicated full-screen `AuthScreen` (no sidebar, no header, no workspace visible).
    * If `isAuthenticated()`: Renders full presentation workspace (`Sidebar`, `Header` with `ChurchBadge`, `AuthDialog` for profile editing, and `{children}`).

### Workspace Split Layout (`src/features/workspace/ProjectionWorkspace.tsx`)
* **Top Header (`AppShell.tsx`)**: On `/project`, renders a left-aligned hover/click `View` dropdown (`WorkspaceViewMenu.tsx`) containing visibility toggles for **Preview** (`Alt+Shift+P`), **Text** (`Alt+Shift+T`), and **Tabs** (`Alt+Shift+W`), plus **Accent Color** swatches (`default`, `blue`, `indigo`, `emerald`, `amber`, `rose`) and **Density** toggle (`comfortable` / `compact`, applied via `html[data-accent]` / `html[data-density]` and persisted in `useLiveExtras`). Right side uses a quiet booth hierarchy (`Remote Control`, `Live QR`, and `Favorites` muted until active) around a single primary split **`Open Projector ▾`** button (Popup auto-monitor, **Open in New Tab** `/project?projector=1`, **Stage Monitor** `/stage`, **OBS Lower-Third** `/lower-third`, and **Target Display** picker).
* **Toasts (`__root.tsx`)**: Sonner `<Toaster position="bottom-right" offset={36} />` sits above the `h-8` status bar so notifications never cover header controls. Routine click-to-project calls in Bible, Songs, and Text omit `toast.success` spam (relying on the `• LIVE` badge and status-bar `Live:` indicator).
* **UI Polish**: Deeper low-glare booth `.dark` palette (`styles.css`); **3-tab `TextFormattingPanel`** (`Theme` · `Style` · `BG & Logo`) replacing 13 stacked accordions (plus subtle `Tamil Song Lyrics` indicator in Songs mode); **safe hover-to-audition theme preview** (`TemplatesStrip.tsx`); **WCAG contrast ratio warning** (`ColorSection.tsx`); **16:9 `LivePreviewPanel`** with quick Logo toggle button, muted secondary Open button, interactive scaling badge, amber Black toggle, and slim **Next** slide confidence strip (`useLiveExtras.nextSlidePreview`); **readable `h-8` / `11px` `WorkspaceStatusBar`** showing active `Live:` summary; **hover-reveal `Project` actions** on Song/Verse/Text cards; **inline filter chips** (`All` · `Fav` · `Recent` · `Most` · `Mine`) in `SongsPanel`; **empty-state starter chips + slide line-count comfort warning** in `TextPanel`.
* **Left Panel**:
  * Top: `LivePreviewPanel` (true 16:9 mirror of projector output with transport controls, black screen, logo, clear).
  * Bottom: `TextFormattingPanel` (collapsible strip or accordion editor for Reference, Tamil, English typography, background, theme).
* **Right Panel**:
  * `WorkspaceTabsPanel` hosting 4 main modules:
    1. **Media** (`LibraryPage` / `FileManagerLayout`)
    2. **Bible** (`BiblePanel`)
    3. **Songs** (`SongsPanel`)
    4. **Text** (`TextPanel`)
* **Search Focus Contract**:
  * Plain `1`–`4` switches to the tab on `/project` (and restores `visible.tabs` / uncollapses it) **without** focusing search (`autoFocus` removed from `BibleSearchInput` and `SongSearchInput`; active input is blurred).
  * `Alt+1`–`Alt+4` switches to the tab and focuses its search input reliably even across lazy mount via `useWorkspace.pendingSearchFocus` + `workspace:focus-search` event.
* **`LazyKeepAlive` Optimization**:
  Tabs do not unmount when switching. Instead, once mounted, they remain in the DOM with `hidden` CSS to preserve scroll position and search state. `LibraryShell` gates its raw `keydown` listener on active visibility (`isLibraryActive`) and ignores open dialogs/inputs so hidden File Manager never intercepts shortcuts.

---

## 4. Virtualized Lists & Rendering Performance

* **Bible Verse Lists**: Uses `@tanstack/react-virtual` in `BiblePanel.tsx` (`overscan: 4`, `contain: "layout style paint"` on virtual rows, LRU-cached highlight `RegExp` in `VerseCard.tsx`). Click the chapter label to open `BibleBookChapterPopover.tsx` (66-book OT/NT grid + chapter tiles).
  * **Keyboard Arrow Navigation**: `ArrowUp`/`ArrowDown`/`Shift+ArrowDown`/`ArrowLeft`/`ArrowRight` auto-scroll the active verse row into view via `virtualizer.scrollToIndex(rowIdx, { align: "auto" })` (with rAF follow-up). `ArrowLeft`/`ArrowRight` accumulate rapid taps via `pendingVerseRef` and debounce `projectVerseAt` by `220ms` so rapid taps highlight/scroll immediately and project only the final target verse without flashing intermediate verses (click / `Enter` project immediately and cancel pending timers).
* **Song Lists**: Uses `@tanstack/react-virtual` in `SongsPanel.tsx` (`h-full`, `contain: "layout style paint"` — never `contain: "strict"` without explicit height inside `SplitPane`, fixed compact `56px`/`72px` rows with no `measureElement` ResizeObserver thrash, LRU-cached highlight `RegExp`, Title + 1-line lyric snippet + compact badges) coupled with Web Worker offloading for search computations.
  * When search query is empty (`filter === "all"`), `useSongsRecent.items` (most recently opened/projected songs) render first at the top, followed by `userSongs` (`Mine`), then the remaining library songs.
  * `openSong()` calls `useSongsRecent.touch()` to move the opened song to the top without incrementing `counts`; `project()` calls `useSongsRecent.push()` which increments projection `counts`.
  * **Slide Arrow Navigation**: `ArrowLeft`/`ArrowRight` in `SlidePane` accumulate rapid taps via `pendingSlideRef`, immediately highlight and auto-scroll the active slide card into view (`scrollIntoView({ behavior: "auto", block: "nearest" })`), and debounce `project()` by `220ms` so rapid taps jump directly to the final slide without flashing intermediate slides (click / `Enter` project immediately and cancel pending timers).
* **Additional UI/UX Polish**: GPU sliding tab underline + top focus bar (`WorkspaceTabsPanel.tsx`), double-click-to-reset resize gutters (`ProjectionWorkspace.tsx`), semantic Light/Dark tokens (`GlobalFavoritesPopover.tsx`, `CommandPalette.tsx`), slim themed scrollbars + tactile press + `prefers-reduced-motion` (`styles.css`), quick Stage/OBS/Logo/Countdown/Recall commands (`CommandPalette.tsx`), phone-only `A-`/`A+` zoom + auto-hide controls + 1-tap copy (`LiveViewerPage.tsx`), haptics + `h-10` nav targets (`MobileRemoteApp.tsx`), and actionable empty states (`PlaylistsPage.tsx`, `SessionListPage.tsx`).
* **Grapheme Truncation**: Tamil text is truncated using Unicode grapheme cluster boundary splitting (`src/lib/songs/grapheme.ts`) so Tamil vowel signs (*kombu*, *pulli*) never break across lines or truncation points.

---

## 5. Typography & Font System

Configured in `src/styles.css` and loaded from Google Fonts:
* **Tamil Fonts**:
  * `Latha` (traditional church presentation standard)
  * `Noto Sans Tamil`
  * `Noto Serif Tamil`
  * `Mukta Malar`
  * `Catamaran`
  * `Hind Madurai`
  * `Meera Inimai`
  * `Pavanam`
* **English Fonts**:
  * `Inter` (primary UI & slide default)
  * `Roboto`, `Outfit`, `Montserrat`, `Cinzel`, `Playfair Display`

---

## 6. SEO Architecture

### Static SEO Files (`public/`)
| File | Purpose |
| :--- | :--- |
| `robots.txt` | Allows `/`, `/developer-hub`, `/roadmap`, `/contact`, `/live`; Disallows all app-internal routes; References sitemap |
| `sitemap.xml` | 5 public indexable pages with canonical absolute URLs |
| `site.webmanifest` | PWA manifest with `description`, `start_url`, `lang` fields added |

### Root-Level Metadata (`src/routes/__root.tsx`)
All pages inherit these global tags (per-page `head()` can override):
* **Title**: `"VersoLyn - Church Presentation Software"` (Exact brand capitalization: `VersoLyn`)
* **Description**: 155-char keyword-rich copy beginning with `"VersoLyn is free church presentation software..."`
* **`<meta name="keywords">`**: `VersoLyn` as primary keyword followed by core church/worship projection terms
* **`<meta name="robots">`**: `index, follow` (public pages override with `noindex, nofollow`)
* **App Metadata**: `application-name="VersoLyn"`, `apple-mobile-web-app-title="VersoLyn"`
* **Open Graph**: `og:site_name="VersoLyn"`, `og:type`, `og:url`, `og:title`, `og:description` (explicitly naming VersoLyn), `og:image`, `og:image:width/height/alt`, `og:locale`
* **Twitter/X Card**: `twitter:card="summary"`, `twitter:title`, `twitter:description` (explicitly naming VersoLyn), `twitter:image`, `twitter:image:alt`
* **JSON-LD** (injected in `RootShell` via `dangerouslySetInnerHTML`): Array of 3 interconnected schemas:
  * `Organization` — `name: "VersoLyn"`, `legalName: "VersoLyn"`, `brand: { "@type": "Brand", "name": "VersoLyn" }`, `url`, `logo`, `description`, `sameAs`
  * `WebSite` — `name: "VersoLyn"`, `alternateName: "VersoLyn Church Presentation Software"`, `url`, `publisher` referencing VersoLyn Organization, `SearchAction` potentialAction
  * `SoftwareApplication` — `name: "VersoLyn"`, `applicationCategory: "MultimediaApplication"`, `applicationSubCategory: "Church Presentation Software"`, `publisher` & `author` referencing VersoLyn, `brand`, free offer, keywords
* **Semantic H1 & Footer Branding**:
  * Root `AppShell` header uses semantic `<h1>VersoLyn</h1>` with identical styling
  * Developer Hub Hero: `<h1>{PROJECT_INFO.name}</h1>` (`VersoLyn`)
  * Roadmap Hero: `<h1>VersoLyn Development Status</h1>`
  * Contact Hero: `<h1>Contact VersoLyn</h1>`
  * Footer: Status bar footer brand badge (`VersoLyn`), DevHub & Contact page brand footers

### Per-Route SEO Policy
| Route | Indexable | Canonical | Notes |
| :--- | :--- | :--- | :--- |
| `/` | ✅ `index, follow` | `https://versolyn.vercel.app/` | Primary landing page |
| `/developer-hub` | ✅ `index, follow` | `https://versolyn.vercel.app/developer-hub` | |
| `/roadmap` | ✅ `index, follow` | `https://versolyn.vercel.app/roadmap` | |
| `/contact` | ✅ `index, follow` | `https://versolyn.vercel.app/contact` | |
| `/live` | ❌ `noindex, nofollow` | — | Token-gated congregation viewer |
| `/settings` | ❌ `noindex, nofollow` | — | App-internal |
| `/shortcuts` | ❌ `noindex, nofollow` | — | App-internal |
| `/playlists` | ❌ `noindex, nofollow` | — | App-internal |
| `/history` | ❌ `noindex, nofollow` | — | App-internal |
| `/library`, `/project`, `/service/:id`, `/remote` | ❌ (via robots.txt Disallow) | — | App-internal |

### Sitemap URL
`https://versolyn.vercel.app/sitemap.xml`

### Robots URL
`https://versolyn.vercel.app/robots.txt`
