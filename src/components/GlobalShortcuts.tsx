import { useEffect } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { shortcutManager } from "@/lib/shortcuts/manager";
import { useShortcut } from "@/lib/shortcuts/use-shortcut";
import { useWorkspace, type WorkspaceTab } from "@/features/workspace/workspace.store";
import { useProjection } from "@/stores/projection.store";
import { useLiveExtras } from "@/stores/live-extras.store";
import { useRunSheet } from "@/stores/run-sheet.store";
import { projectVerseAt } from "@/lib/bible/project-ref";
import { getSongs } from "@/lib/songs/loader";
import { projectSongSlide } from "@/projection/adapters/song.adapter";
import { projectTextSlide } from "@/projection/adapters/text.adapter";
import { useSettings } from "@/stores/settings.store";

/**
 * GlobalShortcuts — mounted once near the application root. Installs the
 * shortcut manager and registers every "always on" shortcut. Module-specific
 * shortcuts (Bible, Songs, Playlist Editor, etc.) register themselves from
 * inside their own components.
 *
 * Browser-reserved shortcuts avoided:
 *   Ctrl+R, Ctrl+L, Ctrl+T, Ctrl+W, Ctrl+N, Ctrl+P, Ctrl+F, Ctrl+Tab,
 *   Alt+Left, Alt+Right, F5, Ctrl+Shift+R, Ctrl+J, Ctrl+H, Ctrl+D,
 *   F11 (browser fullscreen — cannot be intercepted)
 */
export function GlobalShortcuts() {
  const navigate = useNavigate();
  const router = useRouter();
  const setActiveTab = useWorkspace((s) => s.setActiveTab);
  const showPanel = useWorkspace((s) => s.showPanel);
  const setTabsCollapsed = useWorkspace((s) => s.setTabsCollapsed);
  const setPendingSearchFocus = useWorkspace((s) => s.setPendingSearchFocus);
  const sidebarCollapsed = useWorkspace((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useWorkspace((s) => s.setSidebarCollapsed);
  const togglePanel = useWorkspace((s) => s.togglePanel);
  const setGalleryOpen = useWorkspace((s) => s.setGalleryOpen);

  const projectorOpen = useProjection((s) => s.projectorOpen);
  const openProjector = useProjection((s) => s.openProjector);
  const closeProjector = useProjection((s) => s.closeProjector);
  const send = useProjection((s) => s.send);
  const state = useProjection((s) => s.state);
  const blackScreenShortcut = useSettings((s) => s.settings.blackScreen);

  useEffect(() => {
    shortcutManager.install();
    return () => shortcutManager.uninstall();
  }, []);

  // ─────────────────────────────────────────────────────────────────────
  // NAVIGATION — number row 1–4: workspace tabs (navigate to /project)
  // Does NOT focus the search input — only activates the tab.
  // ─────────────────────────────────────────────────────────────────────
  const tabShortcut = (id: WorkspaceTab) => () => {
    setPendingSearchFocus(null);
    showPanel("tabs");
    setTabsCollapsed(false);
    setActiveTab(id);
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement &&
      ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)
    ) {
      document.activeElement.blur();
    }
    if (router.state.location.pathname !== "/project") {
      void navigate({ to: "/project" });
    }
  };
  useShortcut({
    id: "tab.media",
    label: "Open Media tab",
    category: "navigation",
    description: "Switch to the Media library tab",
    keys: ["1"],
    handler: tabShortcut("media"),
  });
  useShortcut({
    id: "tab.bible",
    label: "Open Bible tab",
    category: "navigation",
    description: "Switch to the Bible search tab",
    keys: ["2"],
    handler: tabShortcut("bible"),
  });
  useShortcut({
    id: "tab.songs",
    label: "Open Songs tab",
    category: "navigation",
    description: "Switch to the Songs tab",
    keys: ["3"],
    handler: tabShortcut("songs"),
  });
  useShortcut({
    id: "tab.text",
    label: "Open Text tab",
    category: "navigation",
    description: "Switch to the Text tab",
    keys: ["4"],
    handler: tabShortcut("text"),
  });

  // 5 → Theme Gallery (opens dialog, navigates to /project if needed)
  useShortcut({
    id: "tab.themes",
    label: "Open Theme Gallery",
    category: "navigation",
    description: "Open the Theme Gallery browser",
    keys: ["5"],
    handler: () => {
      const isProject = router.state.location.pathname === "/project";
      if (!isProject) {
        void navigate({ to: "/project" }).then(() => {
          setTimeout(() => setGalleryOpen(true), 150);
        });
      } else {
        setGalleryOpen(true);
      }
    },
  });

  // 6–0: page navigation
  useShortcut({
    id: "nav.playlists.num",
    label: "Go to Playlists",
    category: "navigation",
    description: "Navigate to the Playlists page",
    keys: ["6"],
    handler: () => void navigate({ to: "/playlists" }),
  });
  useShortcut({
    id: "nav.history.num",
    label: "Go to Service History",
    category: "navigation",
    description: "Navigate to the Service History page",
    keys: ["7"],
    handler: () => void navigate({ to: "/history" }),
  });
  useShortcut({
    id: "nav.settings.num",
    label: "Go to Settings",
    category: "navigation",
    description: "Navigate to the Settings page",
    keys: ["8"],
    handler: () => void navigate({ to: "/settings" }),
  });
  useShortcut({
    id: "nav.shortcuts.num",
    label: "Go to Shortcut Center",
    category: "navigation",
    description: "Navigate to the Keyboard Shortcut Center",
    keys: ["9"],
    handler: () => void navigate({ to: "/shortcuts" }),
  });
  useShortcut({
    id: "nav.library.num",
    label: "Go to Library",
    category: "navigation",
    description: "Navigate to the Media Library page",
    keys: ["0"],
    handler: () => void navigate({ to: "/library" }),
  });

  // ─────────────────────────────────────────────────────────────────────
  // SEARCH FOCUS — Alt+number: switch tab + focus its search input
  // ─────────────────────────────────────────────────────────────────────
  const focusSearch = (id: WorkspaceTab) => () => {
    showPanel("tabs");
    setTabsCollapsed(false);
    setPendingSearchFocus(id);
    setActiveTab(id);
    const dispatch = () =>
      window.dispatchEvent(new CustomEvent("workspace:focus-search", { detail: { tab: id } }));
    if (router.state.location.pathname !== "/project") {
      void navigate({ to: "/project" }).then(() => {
        requestAnimationFrame(dispatch);
        setTimeout(dispatch, 120);
      });
    } else {
      requestAnimationFrame(dispatch);
      setTimeout(dispatch, 60);
    }
  };
  useShortcut({
    id: "search.media",
    label: "Focus Media search",
    category: "navigation",
    description: "Switch to Media tab and focus the search box",
    keys: ["Alt+1"],
    allowInInput: true,
    priority: 30,
    handler: focusSearch("media"),
  });
  useShortcut({
    id: "search.bible",
    label: "Focus Bible search",
    category: "navigation",
    description: "Switch to Bible tab and focus the search box",
    keys: ["Alt+2"],
    allowInInput: true,
    priority: 30,
    handler: focusSearch("bible"),
  });
  useShortcut({
    id: "search.songs",
    label: "Focus Songs search",
    category: "navigation",
    description: "Switch to Songs tab and focus the search box",
    keys: ["Alt+3"],
    allowInInput: true,
    priority: 30,
    handler: focusSearch("songs"),
  });
  useShortcut({
    id: "search.text",
    label: "Focus Text search",
    category: "navigation",
    description: "Switch to Text tab and focus the search box",
    keys: ["Alt+4"],
    allowInInput: true,
    priority: 30,
    handler: focusSearch("text"),
  });

  // Alt+5 → open theme gallery + focus its search
  useShortcut({
    id: "search.themes",
    label: "Focus Theme search",
    category: "navigation",
    description: "Open Theme Gallery and focus the search box",
    keys: ["Alt+5"],
    allowInInput: true,
    priority: 30,
    handler: () => {
      const isProject = router.state.location.pathname === "/project";
      if (!isProject) {
        void navigate({ to: "/project" }).then(() => {
          setTimeout(() => {
            setGalleryOpen(true);
            setTimeout(() => window.dispatchEvent(new CustomEvent("theme-gallery:focus-search")), 150);
          }, 150);
        });
      } else {
        setGalleryOpen(true);
        setTimeout(() => window.dispatchEvent(new CustomEvent("theme-gallery:focus-search")), 150);
      }
    },
  });

  useShortcut({
    id: "search.playlists",
    label: "Go to Playlists page",
    category: "navigation",
    description: "Navigate to the Playlists page",
    keys: ["Alt+6"],
    allowInInput: true,
    priority: 30,
    handler: () => void navigate({ to: "/playlists" }),
  });
  useShortcut({
    id: "search.history",
    label: "Focus History search",
    category: "navigation",
    description: "Go to History page and focus search",
    keys: ["Alt+7"],
    allowInInput: true,
    priority: 30,
    handler: () => {
      void navigate({ to: "/history" });
      setTimeout(() => window.dispatchEvent(new CustomEvent("history:focus-search")), 120);
    },
  });
  useShortcut({
    id: "search.settings",
    label: "Focus Settings search",
    category: "navigation",
    description: "Go to Settings page and focus search",
    keys: ["Alt+8"],
    allowInInput: true,
    priority: 30,
    handler: () => {
      void navigate({ to: "/settings" });
      setTimeout(() => window.dispatchEvent(new CustomEvent("settings:focus-search")), 120);
    },
  });
  useShortcut({
    id: "search.shortcuts",
    label: "Focus Shortcut Center search",
    category: "navigation",
    description: "Go to Shortcut Center page and focus search",
    keys: ["Alt+9"],
    allowInInput: true,
    priority: 30,
    handler: () => {
      void navigate({ to: "/shortcuts" });
      setTimeout(() => window.dispatchEvent(new CustomEvent("shortcuts:focus-search")), 120);
    },
  });

  // ─────────────────────────────────────────────────────────────────────
  // SIDEBAR NAVIGATION — Alt+Letter routes
  // ─────────────────────────────────────────────────────────────────────
  const goTo = (to: string) => () => { void navigate({ to }); };
  useShortcut({
    id: "nav.library",
    label: "Go to Library",
    category: "navigation",
    description: "Navigate to the Media Library",
    keys: ["Alt+L"],
    allowInInput: true,
    handler: goTo("/library"),
  });
  useShortcut({
    id: "nav.playlists",
    label: "Go to Playlists",
    category: "navigation",
    description: "Navigate to Playlists",
    keys: ["Alt+Y"],
    allowInInput: true,
    handler: goTo("/playlists"),
  });
  useShortcut({
    id: "nav.history",
    label: "Go to Service History",
    category: "navigation",
    description: "Navigate to Service History",
    keys: ["Alt+H"],
    allowInInput: true,
    handler: goTo("/history"),
  });
  useShortcut({
    id: "nav.project",
    label: "Go to Project workspace",
    category: "navigation",
    description: "Navigate to the Projection workspace",
    keys: ["Alt+J"],
    allowInInput: true,
    handler: goTo("/project"),
  });
  useShortcut({
    id: "nav.settings",
    label: "Go to Settings",
    category: "navigation",
    description: "Navigate to Settings",
    keys: ["Alt+,"],
    allowInInput: true,
    handler: goTo("/settings"),
  });
  useShortcut({
    id: "nav.shortcuts",
    label: "Open Shortcut Center",
    category: "navigation",
    description: "Open the Keyboard Shortcut Center",
    keys: ["Alt+Shift+K"],
    allowInInput: true,
    handler: goTo("/shortcuts"),
  });

  // ─────────────────────────────────────────────────────────────────────
  // MEDIA LIBRARY SHORTCUTS
  // ─────────────────────────────────────────────────────────────────────
  useShortcut({
    id: "library.back",
    label: "Library Back Navigation",
    category: "navigation",
    description: "Navigate back in folder history",
    keys: ["Alt+Left"],
    handler: () => false,
  });
  useShortcut({
    id: "library.forward",
    label: "Library Forward Navigation",
    category: "navigation",
    description: "Navigate forward in folder history",
    keys: ["Alt+Right"],
    handler: () => false,
  });
  useShortcut({
    id: "library.up",
    label: "Up One Folder",
    category: "navigation",
    description: "Go up one folder level",
    keys: ["Alt+Up"],
    handler: () => false,
  });
  useShortcut({
    id: "library.new-folder",
    label: "New Folder",
    category: "general",
    description: "Create a new folder in current directory",
    keys: ["Ctrl+Shift+N"],
    handler: () => false,
  });
  useShortcut({
    id: "library.upload",
    label: "Upload Files",
    category: "general",
    description: "Open upload dialog to import files",
    keys: ["Ctrl+I"],
    handler: () => false,
  });
  useShortcut({
    id: "library.select-all",
    label: "Select All",
    category: "general",
    description: "Select all items in current folder",
    keys: ["Ctrl+A"],
    handler: () => false,
  });
  useShortcut({
    id: "library.copy",
    label: "Copy Selected",
    category: "general",
    description: "Copy selected items to clipboard",
    keys: ["Ctrl+C"],
    handler: () => false,
  });
  useShortcut({
    id: "library.cut",
    label: "Cut Selected",
    category: "general",
    description: "Cut selected items to move",
    keys: ["Ctrl+X"],
    handler: () => false,
  });
  useShortcut({
    id: "library.paste",
    label: "Paste Items",
    category: "general",
    description: "Paste items from clipboard",
    keys: ["Ctrl+V"],
    handler: () => false,
  });
  useShortcut({
    id: "library.delete",
    label: "Delete Selected",
    category: "general",
    description: "Delete selected files or folders",
    keys: ["Delete"],
    handler: () => false,
  });
  useShortcut({
    id: "library.rename",
    label: "Rename Selected",
    category: "general",
    description: "Rename selected file or folder",
    keys: ["F2"],
    handler: () => false,
  });
  useShortcut({
    id: "library.toggle-tree",
    label: "Toggle Folder Tree",
    category: "window",
    description: "Collapse or expand left folder tree panel",
    keys: ["Ctrl+B"],
    handler: () => false,
  });
  useShortcut({
    id: "library.toggle-details",
    label: "Toggle Details Inspector",
    category: "window",
    description: "Collapse or expand right details inspector panel",
    keys: ["Ctrl+]"],
    handler: () => false,
  });

  // ─────────────────────────────────────────────────────────────────────
  // WINDOW / LAYOUT
  // ─────────────────────────────────────────────────────────────────────
  useShortcut({
    id: "window.sidebar",
    label: "Toggle Sidebar",
    category: "window",
    description: "Collapse or expand the main navigation sidebar",
    keys: ["Alt+Shift+S"],
    handler: () => setSidebarCollapsed(!sidebarCollapsed),
    allowInInput: true,
  });
  useShortcut({
    id: "window.preview",
    label: "Toggle Preview Panel",
    category: "window",
    description: "Show or hide the Live Preview panel",
    keys: ["Alt+Shift+P"],
    handler: () => togglePanel("preview"),
    allowInInput: true,
  });
  useShortcut({
    id: "window.text-format",
    label: "Toggle Text Format Panel",
    category: "window",
    description: "Show or hide the Text Formatting panel",
    keys: ["Alt+Shift+T"],
    handler: () => togglePanel("textFormat"),
    allowInInput: true,
  });
  useShortcut({
    id: "window.tabs",
    label: "Toggle Workspace Tabs",
    category: "window",
    description: "Show or hide the right Workspace Tabs panel",
    keys: ["Alt+Shift+W"],
    handler: () => togglePanel("tabs"),
    allowInInput: true,
  });

  // Command Palette — Ctrl+Shift+Space (safe in all browsers on Windows)
  useShortcut({
    id: "window.command-palette",
    label: "Open Command Palette",
    category: "window",
    description: "Open the VS Code-style Command Palette (Ctrl+Shift+Space or Alt+K)",
    keys: ["Ctrl+Shift+Space", "Alt+K"],
    handler: () => {
      window.dispatchEvent(new CustomEvent("command-palette:open"));
    },
    allowInInput: true,
    priority: 100,
  });

  // ─────────────────────────────────────────────────────────────────────
  // PROJECTOR
  // ─────────────────────────────────────────────────────────────────────
  useShortcut({
    id: "projector.toggle",
    label: "Open / Close Projector",
    category: "projector",
    description: "Toggle the projector window open or closed",
    keys: ["F9"],
    handler: () => {
      if (projectorOpen) closeProjector();
      else void openProjector();
    },
  });
  useShortcut({
    id: "projector.stop",
    label: "Stop Projection",
    category: "projector",
    description: "Stop all projection (clear the projector screen)",
    keys: ["Escape"],
    handler: () => {
      if (
        typeof document !== "undefined" &&
        document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')
      ) {
        return false;
      }
      send({ type: "STOP" });
    },
  });
  useShortcut({
    id: "projector.clear",
    label: "Clear Screen (F10)",
    category: "projector",
    description: "Clear the projector screen immediately",
    keys: ["F10"],
    handler: () => send({ type: "STOP" }),
  });
  useShortcut({
    id: "projector.recall-prev",
    label: "Recall Previous Slide",
    category: "projector",
    description: "Snap back to the previously projected verse or song slide",
    keys: ["Alt+Z"],
    allowInInput: true,
    handler: () => {
      const history = useLiveExtras.getState().recallHistory;
      const prev = history[1] ?? history[0];
      if (!prev) return false;
      send({ type: "LOAD_TEXT", overlay: prev.overlay });
    },
  });
  const stepRunSheet = (delta: number) => () => {
    const rs = useRunSheet.getState();
    if (rs.items.length === 0) return false;
    const nextIdx = Math.max(0, Math.min(rs.items.length - 1, rs.currentIndex + delta));
    const item = rs.items[nextIdx];
    if (!item) return false;
    rs.setCurrentIndex(nextIdx);
    const nextItem = rs.items[nextIdx + 1];
    useLiveExtras.getState().setNextSlidePreview(
      nextItem
        ? { label: nextItem.title, text: nextItem.subtitle || nextItem.payload.text || nextItem.title }
        : null,
    );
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
      send({ type: "LOAD", mediaId: item.payload.mediaId });
    } else {
      projectTextSlide({ title: item.title, text: item.payload.text || item.title, slideIndex: 0, totalSlides: 1, itemId: item.id });
    }
  };
  useShortcut({
    id: "runsheet.next",
    label: "Run Sheet: Next Cue",
    category: "playlist",
    description: "Advance to the next item in the unified Sunday Service Run Sheet",
    keys: ["Alt+]"],
    allowInInput: true,
    handler: stepRunSheet(1),
  });
  useShortcut({
    id: "runsheet.prev",
    label: "Run Sheet: Previous Cue",
    category: "playlist",
    description: "Go back to the previous item in the unified Sunday Service Run Sheet",
    keys: ["Alt+["],
    allowInInput: true,
    handler: stepRunSheet(-1),
  });
  useShortcut({
    id: "projector.play-pause",
    label: "Play / Pause video",
    category: "projector",
    description: "Play or pause the currently loaded video",
    keys: ["Space"],
    handler: () => {
      if (!state) return;
      if (state.playing) send({ type: "PAUSE" });
      else send({ type: "PLAY" });
    },
  });
  useShortcut({
    id: "projector.next",
    label: "Next media",
    category: "media",
    description: "Advance to the next media item in the playlist",
    keys: ["ArrowRight"],
    handler: () => send({ type: "NEXT" }),
  });
  useShortcut({
    id: "projector.prev",
    label: "Previous media",
    category: "media",
    description: "Go back to the previous media item",
    keys: ["ArrowLeft"],
    handler: () => send({ type: "PREV" }),
  });
  useShortcut({
    id: "projector.black",
    label: "Toggle Black Screen",
    category: "projector",
    description: "Toggle the projector black/blank screen",
    keys: ["B"],
    handler: () => {
      if (!blackScreenShortcut) return false;
      send({ type: "BLACK", value: !state?.black });
    },
  });
  useShortcut({
    id: "projector.mute",
    label: "Mute / Unmute",
    category: "projector",
    description: "Toggle audio mute on the projector",
    keys: ["M"],
    handler: () => send({ type: "MUTE", value: !state?.muted }),
  });
  useShortcut({
    id: "projector.loop",
    label: "Toggle Loop",
    category: "projector",
    description: "Toggle looping of the current media",
    keys: ["L"],
    handler: () => send({ type: "LOOP", value: !state?.loop }),
  });
  useShortcut({
    id: "projector.freeze",
    label: "Pause / Freeze Screen",
    category: "projector",
    description: "Pause the current media (freeze frame)",
    keys: ["Ctrl+Shift+F"],
    handler: () => {
      if (!state) return;
      if (state.playing) send({ type: "PAUSE" });
      else send({ type: "PLAY" });
    },
  });
  useShortcut({
    id: "projector.volume-up",
    label: "Volume Up",
    category: "projector",
    description: "Increase projector audio volume by 5%",
    keys: ["="],
    handler: () => {
      const next = Math.min(1, (state?.volume ?? 0.8) + 0.05);
      send({ type: "VOLUME", value: next });
    },
  });
  useShortcut({
    id: "projector.volume-down",
    label: "Volume Down",
    category: "projector",
    description: "Decrease projector audio volume by 5%",
    keys: ["-"],
    handler: () => {
      const next = Math.max(0, (state?.volume ?? 0.8) - 0.05);
      send({ type: "VOLUME", value: next });
    },
  });

  return null;
}
