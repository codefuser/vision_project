/**
 * Songs panel — Tamil-only.
 *
 * Layout:
 *   • No song selected → single column of compact song cards.
 *   • Song selected     → split view: search results on the left, slide
 *                         preview cards on the right. The operator sees
 *                         the library and the song's slides at the same time.
 */
import { useEffect, useMemo, useRef, useState, memo, useTransition, useDeferredValue, useCallback } from "react";
import { useDebounce } from "@/hooks/useDebounce";
import { useShallow } from "zustand/react/shallow";
import { Music, Loader2, Star, Send, Search, Plus, Pencil, Trash2, Filter, ListPlus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { useShortcut } from "@/lib/shortcuts/use-shortcut";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useSongsStore } from "@/lib/songs/store";
import { useSongsRecent } from "@/stores/songs-recent.store";
import { useWorkspace } from "@/features/workspace/workspace.store";
import { getSongs, type Song } from "@/lib/songs/loader";
import { searchSongs, type SongHit } from "@/lib/songs/search";
import { useSongSearchWorker, suggestSongTitlesInWorker } from "@/lib/songs/use-song-search-worker";
import { truncateGraphemes } from "@/lib/songs/grapheme";
import { projectSongSlide } from "@/projection/adapters/song.adapter";
import { useProjection } from "@/stores/projection.store";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { SongEditorDialog } from "./SongEditorDialog";
import { SplitPane } from "@/components/ui/split-pane";
import { suggestTanglish } from "@/lib/text/tanglish";
import { TANGLISH_MAP } from "@/lib/bible/tanglish-map";
import { useSongMeta } from "@/stores/song-meta.store";
import { useLiveExtras } from "@/stores/live-extras.store";
import { useRunSheet } from "@/stores/run-sheet.store";
import { detectSlideTag } from "./song-tags";
import { SongSuggestionsDropdown, type SongSuggestionItem } from "./SongSuggestionsDropdown";
import { Tooltip } from "@/components/ui/tooltip";

export type SongFilter = "all" | "favorites" | "recent" | "added" | "most" | "mine";
const FILTER_LABELS: Record<SongFilter, string> = {
  all: "All Songs",
  favorites: "Favorites",
  recent: "Recently Used",
  added: "Recently Added",
  most: "Most Used",
  mine: "My Songs",
};

export function SongsPanel() {
  const {
    query,
    loading,
    loaded,
    error,
    favorites,
    selectedSongId,
    userSongs,
    setQuery,
    ensureLoaded,
    addFavorite,
    removeFavorite,
    selectSong,
    touchUserSong,
    removeUserSong,
  } = useSongsStore(
    useShallow((s) => ({
      query: s.query,
      loading: s.loading,
      loaded: s.loaded,
      error: s.error,
      favorites: s.favorites,
      selectedSongId: s.selectedSongId,
      userSongs: s.userSongs,
      setQuery: s.setQuery,
      ensureLoaded: s.ensureLoaded,
      addFavorite: s.addFavorite,
      removeFavorite: s.removeFavorite,
      selectSong: s.selectSong,
      touchUserSong: s.touchUserSong,
      removeUserSong: s.removeUserSong,
    })),
  );
  const wsSongsSearch = useWorkspace((s) => s.songsSearch);
  const wsScrollPos = useWorkspace((s) => s.scrollPositions.songs);
  const wsSelectedSongId = useWorkspace((s) => s.selectedSongId);
  const setSongsSearch = useWorkspace((s) => s.setSongsSearch);
  const setScrollPosition = useWorkspace((s) => s.setScrollPosition);
  const setSelectedSongId = useWorkspace((s) => s.setSelectedSongId);
  const pendingSearchFocus = useWorkspace((s) => s.pendingSearchFocus);
  const setPendingSearchFocus = useWorkspace((s) => s.setPendingSearchFocus);

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSlideRef = useRef<{ songId: number; slideIndex: number } | null>(null);
  const slideProjectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPendingSlideProject = useCallback(() => {
    if (slideProjectTimerRef.current) {
      clearTimeout(slideProjectTimerRef.current);
      slideProjectTimerRef.current = null;
    }
    pendingSlideRef.current = null;
  }, []);
  const handleSongScroll = useCallback(() => {
    if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = setTimeout(() => {
      const el = listRef.current;
      if (el) setScrollPosition("songs", el.scrollTop);
    }, 180);
  }, [setScrollPosition]);
  useEffect(() => () => {
    if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
    cancelPendingSlideProject();
  }, [cancelPendingSlideProject]);

  useEffect(() => {
    const focusInput = () => {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      setPendingSearchFocus(null);
    };
    if (pendingSearchFocus === "songs") {
      focusInput();
    }
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: string }>).detail;
      if (detail?.tab === "songs") focusInput();
    };
    window.addEventListener("workspace:focus-search", handler);
    return () => window.removeEventListener("workspace:focus-search", handler);
  }, [pendingSearchFocus, setPendingSearchFocus]);
  const listRef = useRef<HTMLDivElement>(null);
  const lastSearchKeyRef = useRef<string>("");
  // 120ms single debounce for instant search-as-you-type response
  const debouncedQuery = useDebounce(query, 120);
  const [results, setResults] = useState<SongHit[]>([]);
  const [activeIdx, setActiveIdx] = useState(() => wsScrollPos);
  const [searchMs, setSearchMs] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();
  const [activeSlideById, setActiveSlideById] = useState<Record<number, number>>({});
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [filter, setFilter] = useState<SongFilter>(
    () => (wsSongsSearch.filter as SongFilter) || "all",
  );

  // Restore persisted query and selection on mount
  useEffect(() => {
    if (wsSongsSearch.query) {
      setQuery(wsSongsSearch.query);
    }
    if (wsSelectedSongId != null) {
      selectSong(wsSelectedSongId);
    }
    // Restore scroll position after data loads
    if (wsScrollPos > 0 && listRef.current) {
      requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = wsScrollPos;
      });
    }
  }, []);
  // Sync filter changes to workspace store
  useEffect(() => {
    setSongsSearch({ filter });
  }, [filter]);
  // Sync selectedSongId to workspace store
  useEffect(() => {
    setSelectedSongId(selectedSongId);
  }, [selectedSongId]);
  const projectedRef = useProjection((s) => s.state?.textOverlay?.text ?? null);
  const recent = useSongsRecent((s) => s.items);
  const counts = useSongsRecent((s) => s.counts);
  const pushRecent = useSongsRecent((s) => s.push);
  const touchRecent = useSongsRecent((s) => s.touch);

  useEffect(() => {
    void ensureLoaded();
  }, [ensureLoaded]);

  /**
   * Stable memoization — recompute only when songs actually change.
   * userSongs.length is a primitive; content changes increment it via add/update/delete.
   * We also track loaded so we re-get after first load.
   */
  const allSongs = useMemo(
    () => (loaded ? getSongs() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded, userSongs],
  );
  const { executeSearch } = useSongSearchWorker(allSongs);

  useEffect(() => {
    if (!loaded || !allSongs) return;
    const songs = allSongs;
    const q = debouncedQuery.trim();
    const searchKey = `${q}::${filter}`;
    const searchKeyChanged = searchKey !== lastSearchKeyRef.current;
    lastSearchKeyRef.current = searchKey;
    const favIds = new Set(favorites.map((f) => f.id));
    const userIds = new Set(userSongs.map((u) => u.id));
    const recentIds = new Set(recent.map((r) => r.songId));
    const applyFilter = (s: Song) => {
      if (filter === "favorites") return favIds.has(s.id);
      if (filter === "mine") return userIds.has(s.id);
      if (filter === "recent") return recentIds.has(s.id);
      if (filter === "added") return userIds.has(s.id);
      if (filter === "most") return (counts[s.id] ?? 0) > 0;
      return true;
    };

    if (!q) {
      const out: SongHit[] = [];
      const seen = new Set<number>();
      const firstLineOf = (s: Song): string => {
        for (const slide of s.slides) {
          for (const line of slide.split("\n")) {
            const t = line.trim();
            if (t) return t;
          }
        }
        return s.title;
      };
      const getInitialLines = (s: Song) => {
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
      };
      const push = (s: Song) => {
        if (seen.has(s.id) || !applyFilter(s)) return;
        const fl = firstLineOf(s);
        const ctx = getInitialLines(s);
        out.push({
          song: s,
          score: 0,
          firstLine: fl,
          matchedLine: fl,
          contextLines: ctx.length > 0 ? ctx : [{ text: fl, isMatch: false }],
          highlightTokens: [],
        });
        seen.add(s.id);
      };
      // Show last opened/projected songs at the very top, above "Mine" songs.
      if (filter === "all" || filter === "recent") {
        for (const r of recent) {
          const s = songs.find((x) => x.id === r.songId);
          if (s) push(s);
        }
      }
      if (filter === "all" || filter === "mine" || filter === "added") {
        const list =
          filter === "added"
            ? [...userSongs].sort((a, b) => b.id - a.id) // higher id = newer
            : userSongs;
        for (const u of list) {
          const s = songs.find((x) => x.id === u.id);
          if (s) push(s);
        }
      }
      if (filter === "most") {
        const ranked = Object.entries(counts)
          .map(([id, n]) => ({ id: Number(id), n }))
          .sort((a, b) => b.n - a.n);
        for (const r of ranked) {
          const s = songs.find((x) => x.id === r.id);
          if (s) push(s);
        }
      }
      if (filter === "favorites") {
        for (const f of favorites) {
          const s = songs.find((x) => x.id === f.id);
          if (s) push(s);
        }
      }

      const limit = filter === "all" ? 80 : 500;
      if (filter === "all") {
        for (let i = 0; i < songs.length && out.length < limit; i++) push(songs[i]);
      }
      setResults(out);
      setSearchMs(null);
      if (searchKeyChanged) {
        setActiveIdx(0);
      } else {
        const curId = useSongsStore.getState().selectedSongId;
        if (curId != null) {
          const idx = out.findIndex((h) => h.song.id === curId);
          if (idx >= 0) setActiveIdx(idx);
        }
      }
      return;
    }

    let cancelled = false;
    void executeSearch(q, 200).then(({ hits, searchMs: ms }) => {
      if (cancelled) return;
      const filteredHits = hits.filter((h) => applyFilter(h.song)).slice(0, 120);
      setSearchMs(ms);
      startTransition(() => {
        setResults(filteredHits);
        if (searchKeyChanged) setActiveIdx(0);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, loaded, allSongs, recent, userSongs, favorites, filter, counts, executeSearch]);

  // (Suggestion dropdown removed — results panel is the single source of truth.)

  const selectedSong: Song | null = useMemo(() => {
    if (!selectedSongId) return null;
    const songs = getSongs();
    return songs?.find((s) => s.id === selectedSongId) ?? null;
  }, [selectedSongId, userSongs, loaded]);

  const project = (song: Song, slideIndex: number) => {
    cancelPendingSlideProject();
    touchUserSong(song.id);
    const text = song.slides[slideIndex] ?? song.content;
    projectSongSlide({
      songId: song.id,
      slideIndex,
      totalSlides: song.slides.length || 1,
      title: song.title,
      text,
    });
    const nextSlide = song.slides[slideIndex + 1];
    useLiveExtras.getState().setNextSlidePreview(
      nextSlide
        ? { label: `${song.title} · Slide ${slideIndex + 2}`, text: nextSlide }
        : null,
    );
    setActiveSlideById((m) => ({ ...m, [song.id]: slideIndex }));
    pushRecent({
      songId: song.id,
      slideIndex,
      title: song.title,
      preview: truncateGraphemes(text, 80),
    });
  };

  const openSong = (song: Song) => {
    cancelPendingSlideProject();
    selectSong(song.id);
    const slideIndex = activeSlideById[song.id] ?? 0;
    setActiveSlideById((m) => ({ ...m, [song.id]: slideIndex }));
    const text = song.slides[slideIndex] ?? song.content;
    touchRecent({
      songId: song.id,
      slideIndex,
      title: song.title,
      preview: truncateGraphemes(text, 80),
    });
  };

  // ── shortcuts ── (skipped while the editor dialog is open so the textarea
  // behaves like a plain editor — Enter / Arrow / Esc are all owned by it).
  const guarded = <T extends (...a: unknown[]) => unknown>(fn: T) =>
    ((...a: Parameters<T>) => {
      if (editorOpen) return false;
      return fn(...a);
    }) as T;
  useShortcut({
    id: "songs.focus-search",
    label: "Focus song search",
    category: "songs",
    keys: ["/"],
    scope: "songs",
    handler: guarded(() => inputRef.current?.focus()),
  });
  useShortcut({
    id: "songs.next",
    label: "Next song",
    category: "songs",
    keys: ["ArrowDown"],
    scope: "songs",
    allowInInput: true,
    priority: 20,
    handler: guarded(() => setActiveIdx((i) => Math.min(i + 1, Math.max(0, results.length - 1)))),
  });
  useShortcut({
    id: "songs.prev",
    label: "Previous song",
    category: "songs",
    keys: ["ArrowUp"],
    scope: "songs",
    allowInInput: true,
    priority: 20,
    handler: guarded(() => setActiveIdx((i) => Math.max(0, i - 1))),
  });
  useShortcut({
    id: "songs.open",
    label: "Open selected song",
    category: "songs",
    keys: ["Enter"],
    scope: "songs",
    allowInInput: true,
    priority: 20,
    handler: guarded(() => {
      const h = results[activeIdx];
      if (!h) return;
      if (selectedSongId === h.song.id) project(h.song, activeSlideById[h.song.id] ?? 0);
      else openSong(h.song);
    }),
  });
  const scheduleSlideNav = (delta: number) => {
    if (!selectedSong) return;
    const base =
      pendingSlideRef.current?.songId === selectedSong.id
        ? pendingSlideRef.current.slideIndex
        : (activeSlideById[selectedSong.id] ?? 0);
    const maxIdx = Math.max(0, selectedSong.slides.length - 1);
    const targetIdx = Math.max(0, Math.min(base + delta, maxIdx));
    if (targetIdx === base) return;
    const targetSong = selectedSong;
    pendingSlideRef.current = { songId: targetSong.id, slideIndex: targetIdx };
    setActiveSlideById((m) => ({ ...m, [targetSong.id]: targetIdx }));
    if (slideProjectTimerRef.current) clearTimeout(slideProjectTimerRef.current);
    slideProjectTimerRef.current = setTimeout(() => {
      slideProjectTimerRef.current = null;
      pendingSlideRef.current = null;
      project(targetSong, targetIdx);
    }, 220);
  };
  useShortcut({
    id: "songs.next-slide",
    label: "Next slide",
    category: "songs",
    keys: ["ArrowRight"],
    scope: "songs",
    allowInInput: true,
    priority: 20,
    handler: guarded(() => scheduleSlideNav(+1)),
  });
  useShortcut({
    id: "songs.prev-slide",
    label: "Previous slide",
    category: "songs",
    keys: ["ArrowLeft"],
    scope: "songs",
    allowInInput: true,
    priority: 20,
    handler: guarded(() => scheduleSlideNav(-1)),
  });
  useShortcut({
    id: "songs.close",
    label: "Close song",
    category: "songs",
    description: "Deselect the current song",
    keys: ["Escape"],
    scope: "songs",
    allowInInput: true,
    handler: guarded(() => {
      cancelPendingSlideProject();
      selectSong(null);
    }),
  });
  useShortcut({
    id: "songs.favorite",
    label: "Favorite / Unfavorite song",
    category: "songs",
    description: "Toggle favorite on the highlighted song",
    keys: ["F"],
    scope: "songs",
    handler: guarded(() => {
      const h = results[activeIdx];
      if (!h) return;
      const isFav = favorites.some((fv) => fv.id === h.song.id);
      if (isFav) removeFavorite(h.song.id);
      else addFavorite({ id: h.song.id, title: h.song.title });
    }),
  });
  useShortcut({
    id: "songs.duplicate",
    label: "Duplicate song",
    category: "songs",
    description: "Duplicate the selected song",
    keys: ["Ctrl+Shift+D"],
    scope: "songs",
    allowInInput: false,
    handler: guarded(() => {
      const h = results[activeIdx];
      if (!h) return;
      setEditingId(h.song.id);
      setEditorOpen(true);
    }),
  });
  useShortcut({
    id: "songs.editor",
    label: "Open Song Editor",
    category: "songs",
    description: "Open the song editor for the highlighted song",
    keys: ["Ctrl+Shift+E"],
    scope: "songs",
    allowInInput: false,
    handler: guarded(() => {
      const h = results[activeIdx];
      if (!h) return;
      setEditingId(h.song.id);
      setEditorOpen(true);
    }),
  });
  useShortcut({
    id: "songs.jump-chorus",
    label: "Jump to Chorus",
    category: "songs",
    description: "Jump to the first chorus slide of the selected song",
    keys: ["C"],
    scope: "songs",
    handler: guarded(() => {
      if (!selectedSong) return;
      const idx = selectedSong.slides.findIndex(
        (s) => s.toLowerCase().startsWith("chorus") || s.toLowerCase().includes("[chorus]"),
      );
      if (idx >= 0) project(selectedSong, idx);
    }),
  });
  useShortcut({
    id: "songs.jump-verse",
    label: "Jump to Verse 1",
    category: "songs",
    description: "Jump to the first verse slide of the selected song",
    keys: ["V"],
    scope: "songs",
    handler: guarded(() => {
      if (!selectedSong) return;
      project(selectedSong, 0);
    }),
  });
  useShortcut({
    id: "songs.jump-bridge",
    label: "Jump to Bridge",
    category: "songs",
    description: "Jump to the bridge slide of the selected song",
    keys: ["G"],
    scope: "songs",
    handler: guarded(() => {
      if (!selectedSong) return;
      const idx = selectedSong.slides.findIndex(
        (s) => s.toLowerCase().startsWith("bridge") || s.toLowerCase().includes("[bridge]"),
      );
      if (idx >= 0) project(selectedSong, idx);
    }),
  });

  const favSet = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/20 px-2 py-1.5">
        <Music className="h-4 w-4 shrink-0 text-primary" />
        <div className="relative flex-1 min-w-[160px]">
          <Search className="pointer-events-none absolute left-2 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <SongSearchInput inputRef={inputRef} allSongs={allSongs} />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Tooltip content="Filter songs">
              <button
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border px-2 text-xs font-medium transition hover:bg-accent",
                  filter !== "all" && "border-primary/50 bg-primary/10 text-primary",
                )}
              >
                <Filter className="h-3.5 w-3.5" />
                <span className="hidden max-w-[140px] truncate @sm:inline">
                  {FILTER_LABELS[filter]}
                </span>
              </button>
            </Tooltip>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[70vh] w-56 overflow-y-auto">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Filters
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {(["all", "favorites", "recent", "added", "most", "mine"] as SongFilter[]).map((f) => (
              <DropdownMenuItem
                key={f}
                onClick={() => {
                  setFilter(f);
                }}
                className={cn("text-xs", filter === f && "bg-accent font-semibold text-primary")}
              >
                {FILTER_LABELS[f]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip content="New song">
          <button
            onClick={() => {
              setEditingId(null);
              setEditorOpen(true);
            }}
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md bg-primary px-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" /> New
          </button>
        </Tooltip>
      </div>

      {/* Status + 1-click inline filter chips */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border px-2 py-1 text-[10px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: "all", label: "All" },
              { id: "favorites", label: "Fav" },
              { id: "recent", label: "Recent" },
              { id: "most", label: "Most" },
              { id: "mine", label: "Mine" },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={cn(
                "cursor-pointer rounded-full px-2 py-0.5 text-[10px] font-medium transition",
                filter === chip.id
                  ? "bg-primary/15 text-primary ring-1 ring-primary/35"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {chip.label}
            </button>
          ))}
        </div>
        <span className="shrink-0 tabular-nums">
          {loading
            ? "Loading…"
            : !query.trim()
              ? `${results.length} songs · ${userSongs.length} mine`
              : `${results.length} match${results.length === 1 ? "" : "es"}${searchMs != null ? ` · ${searchMs.toFixed(1)}ms` : ""}`}
        </span>
      </div>
      {error && (
        <div className="border-b border-border px-2 py-1 text-[11px] text-destructive">{error}</div>
      )}

      {/* Body — always split: search results on the left, slide preview on the right. */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading song library…
          </div>
        ) : (
          <SplitPane
            storageKey="vision-songs-split-width"
            defaultLeftWidth={320}
            left={
              <SongList
                results={results}
                activeIdx={activeIdx}
                setActiveIdx={setActiveIdx}
                onOpen={openSong}
                onProject={(song) => project(song, activeSlideById[song.id] ?? 0)}
                projectedText={projectedRef}
                favSet={favSet}
                addFav={addFavorite}
                removeFav={removeFavorite}
                activeSlideById={activeSlideById}
                selectedId={selectedSong?.id ?? null}
                userSongs={userSongs}
                onEdit={(id) => {
                  setEditingId(id);
                  setEditorOpen(true);
                }}
                onDelete={removeUserSong}
                query={query}
                compact
                listRef={listRef}
                onScroll={handleSongScroll}
              />
            }
            right={
              selectedSong ? (
                <SlidePane
                  song={selectedSong}
                  activeSlide={activeSlideById[selectedSong.id] ?? 0}
                  onSelect={(i) => setActiveSlideById((m) => ({ ...m, [selectedSong.id]: i }))}
                  onProject={(i) => project(selectedSong, i)}
                  onEdit={() => {
                    setEditingId(selectedSong.id);
                    setEditorOpen(true);
                  }}
                  projectedText={projectedRef}
                />
              ) : (
                <SlideEmptyState />
              )
            }
          />
        )}
      </div>

      <SongEditorDialog open={editorOpen} onOpenChange={setEditorOpen} editingId={editingId} />
    </div>
  );
}

/* ───────── List ───────── */

interface ListProps {
  results: SongHit[];
  activeIdx: number;
  setActiveIdx: (i: number) => void;
  onOpen: (song: Song) => void;
  onProject: (song: Song) => void;
  projectedText: string | null;
  favSet: Set<number>;
  addFav: (f: { id: number; title: string }) => void;
  removeFav: (id: number) => void;
  activeSlideById: Record<number, number>;
  selectedId: number | null;
  userSongs: { id: number }[];
  onEdit: (id: number) => void;
  onDelete: (id: number) => void;
  query: string;
  compact?: boolean;
  listRef?: React.Ref<HTMLDivElement>;
  onScroll?: React.UIEventHandler<HTMLDivElement>;
}

import { useVirtualizer } from "@tanstack/react-virtual";

function SongList(p: ListProps) {
  const [songToDelete, setSongToDelete] = useState<Song | null>(null);
  const userIds = useMemo(() => new Set(p.userSongs.map((u) => u.id)), [p.userSongs]);
  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: p.results.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (p.compact ? 110 : 140),
    overscan: 5,
  });

  const suggestions = useMemo(() => {
    if (!p.query.trim()) return [];
    return suggestTanglish(p.query, 3);
  }, [p.query]);

  if (!p.results.length) {
    return (
      <div
        className={cn(
          "min-h-0 overflow-y-auto h-full flex flex-col items-center justify-center p-6 text-center text-muted-foreground",
          p.compact && "border-r border-border",
        )}
      >
        <div className="mb-4">
          <Search className="h-10 w-10 mx-auto mb-2 opacity-20" />
          <p className="text-sm font-medium text-foreground/80">No exact matches found</p>
          <p className="text-xs opacity-80 max-w-[200px] mt-1">
            Try spelling phonetically or check your spelling.
          </p>
        </div>

        {suggestions.length > 0 && (
          <div className="space-y-2 mt-2 border border-border bg-card p-3 rounded-lg text-xs">
            <div className="font-semibold text-foreground">Did you mean?</div>
            <div className="flex flex-wrap gap-2 justify-center">
              {suggestions.map((s) => (
                <div key={s.tamil} className="bg-primary/10 text-primary px-2 py-1 rounded">
                  {s.tamil} <span className="opacity-50 ml-1">({s.key})</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      ref={(el) => {
        parentRef.current = el;
        if (p.listRef) {
          if (typeof p.listRef === "function") {
            p.listRef(el);
          } else {
            (p.listRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
          }
        }
      }}
      onScroll={p.onScroll}
      className={cn("min-h-0 overflow-y-auto", p.compact && "border-r border-border")}
    >
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: "100%",
          position: "relative",
        }}
        className={cn(!p.compact && "p-2")}
      >
        {virtualizer.getVirtualItems().map((virtualItem) => {
          const i = virtualItem.index;
          const h = p.results[i];
          const song = h.song;
          const slideIdx = p.activeSlideById[song.id] ?? 0;
          const isSelected = p.selectedId === song.id;
          const isActive = p.activeIdx === i;
          const isFav = p.favSet.has(song.id);
          const isMine = userIds.has(song.id);

          return (
            <SongRow
              key={virtualItem.key}
              virtualItem={virtualItem}
              virtualizer={virtualizer}
              hit={h}
              song={song}
              slideIdx={slideIdx}
              isSelected={isSelected}
              isActive={isActive}
              isFav={isFav}
              isMine={isMine}
              projectedText={p.projectedText}
              compact={p.compact}
              onOpen={() => {
                p.setActiveIdx(i);
                p.onOpen(song);
              }}
              onProject={() => p.onProject(song)}
              onToggleFav={() => {
                if (isFav) p.removeFav(song.id);
                else p.addFav({ id: song.id, title: song.title });
              }}
              onEdit={() => p.onEdit(song.id)}
              onDelete={() => setSongToDelete(song)}
              addFav={p.addFav}
              removeFav={p.removeFav}
              query={p.query}
            />
          );
        })}
      </div>
      <ConfirmDialog
        open={!!songToDelete}
        title="Delete Song?"
        description={`Are you sure you want to delete "${songToDelete?.title}"?`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        destructive={true}
        defaultFocus="cancel"
        onCancel={() => setSongToDelete(null)}
        onConfirm={() => {
          if (songToDelete) p.onDelete(songToDelete.id);
          setSongToDelete(null);
        }}
      />
    </div>
  );
}

/* ───────── Slide pane ───────── */

interface SlideProps {
  song: Song;
  activeSlide: number;
  onSelect: (i: number) => void;
  onProject: (i: number) => void;
  onEdit: () => void;
  projectedText: string | null;
}

function SlideEmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 border-l border-border bg-muted/10 p-8 text-center text-muted-foreground">
      <Music className="h-8 w-8 opacity-40" />
      <div className="text-sm font-medium text-foreground/70">No song selected</div>
      <div className="text-xs">Select a song from the list to view its slides.</div>
    </div>
  );
}

function SlidePane({ song, activeSlide, onSelect, onProject, onEdit, projectedText }: SlideProps) {
  const meta = useSongMeta((s) => s.bySongId[song.id]);
  const setMeta = useSongMeta((s) => s.setMeta);
  const addRunSheetItem = useRunSheet((s) => s.addItem);
  const [showMeta, setShowMeta] = useState(false);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const lastScrolledKeyRef = useRef<string | null>(null);
  const tags = useMemo(() => song.slides.map((s, i) => detectSlideTag(s, i)), [song.slides]);

  useEffect(() => {
    const key = `${song.id}:${activeSlide}`;
    if (lastScrolledKeyRef.current === key) return;
    lastScrolledKeyRef.current = key;
    slideRefs.current[activeSlide]?.scrollIntoView({ behavior: "auto", block: "nearest" });
  }, [song.id, activeSlide]);

  const jumpTo = (i: number) => {
    onSelect(i);
    slideRefs.current[i]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <div className="flex h-full min-h-0 flex-col border-l border-border">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/20 px-2 py-1.5">
        <Music className="h-3.5 w-3.5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[12px] font-semibold">{song.title}</span>
            {meta?.key && (
              <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-px text-[9px] font-bold text-emerald-400">
                Key: {meta.key}
              </span>
            )}
            {meta?.bpm && (
              <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-px text-[9px] font-bold text-sky-400">
                {meta.bpm} BPM
              </span>
            )}
          </div>
          <div className="text-[10px] text-muted-foreground">
            {song.slides.length} slide{song.slides.length === 1 ? "" : "s"}
            {meta?.capo ? ` · Capo ${meta.capo}` : ""}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowMeta((v) => !v)}
          className={cn(
            "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition",
            showMeta
              ? "border-primary/50 bg-primary/10 text-primary"
              : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
          title="Key / Capo / Tempo / Operator Notes (never projected)"
        >
          Key/Note
        </button>
        <button
          type="button"
          onClick={() => {
            addRunSheetItem({
              kind: "song",
              title: song.title,
              subtitle: `${song.slides.length} slides`,
              payload: { songId: song.id, slideIndex: activeSlide },
            });
            toast.success(`Added "${song.title}" to Run Sheet`);
          }}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border px-2 text-[11px] font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground"
          title="Add song to Sunday Service Run Sheet"
        >
          <ListPlus className="h-3.5 w-3.5" />
        </button>
        <Tooltip content="Edit song">
          <button
            onClick={onEdit}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border px-2 text-[11px] font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground"
          >
            <Pencil className="h-3.5 w-3.5" /> Edit
          </button>
        </Tooltip>
      </div>

      {/* Operator-only Key / Capo / BPM / Notes Strip */}
      {showMeta && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/30 px-2.5 py-2 text-[11px]">
          <input
            value={meta?.key ?? ""}
            onChange={(e) => setMeta(song.id, { key: e.target.value })}
            placeholder="Key (G, Dm)"
            className="h-7 w-20 rounded border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
          />
          <input
            value={meta?.capo ?? ""}
            onChange={(e) => setMeta(song.id, { capo: e.target.value })}
            placeholder="Capo"
            className="h-7 w-16 rounded border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
          />
          <input
            value={meta?.bpm ?? ""}
            onChange={(e) => setMeta(song.id, { bpm: e.target.value })}
            placeholder="BPM"
            className="h-7 w-16 rounded border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
          />
          <input
            value={meta?.notes ?? ""}
            onChange={(e) => setMeta(song.id, { notes: e.target.value })}
            placeholder="Operator note / chord cue (private — never projected)"
            className="h-7 min-w-[160px] flex-1 rounded border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
          />
        </div>
      )}

      {/* Color-coded Section Tag Quick-Jump Pills (V1, C, V2, B, PC, O) */}
      {song.slides.length > 1 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-border bg-card/60 px-2 py-1">
          {tags.map((tag, i) => (
            <button
              key={i}
              type="button"
              onClick={() => jumpTo(i)}
              title={`${tag.label} (Slide ${i + 1})`}
              className={cn(
                "cursor-pointer rounded border px-1.5 py-0.5 text-[10px] font-bold transition",
                tag.pillClass,
                activeSlide === i && "ring-1 ring-current",
              )}
            >
              {tag.short}
            </button>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {/* Slide grid — never more than 2 columns so each card stays wide
            enough for full lyric content without aggressive truncation. */}
        <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
          {song.slides.map((s, i) => {
            const isActive = activeSlide === i;
            const isProjected =
              !!projectedText && projectedText.startsWith(truncateGraphemes(s, 24));
            const lines = s.split("\n").length;
            const tag = tags[i];
            return (
              <div
                key={i}
                ref={(el) => {
                  slideRefs.current[i] = el;
                }}
                onClick={() => {
                  onSelect(i);
                  onProject(i);
                }}
                className={cn(
                  "group relative flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-lg border bg-card transition-colors duration-100",
                  "hover:border-primary/70",
                  isProjected
                    ? "border-2 border-primary ring-1 ring-primary/40"
                    : isActive
                      ? "border-primary bg-primary/[0.05] ring-1 ring-primary/35"
                      : "border-border/60",
                )}
              >
                <div className="flex items-center gap-1.5 border-b border-border/60 bg-muted/40 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  <span className={cn("rounded border px-1 py-px text-[9px]", tag.pillClass)}>
                    {tag.short}
                  </span>
                  <span>Slide {i + 1}</span>
                  <span className="text-muted-foreground/60">
                    · {lines}L
                  </span>
                  <div className="ml-auto flex items-center gap-1.5">
                    {!isProjected && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onProject(i);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded bg-primary/15 px-1.5 py-px text-[9px] font-semibold normal-case text-primary opacity-0 transition-opacity hover:bg-primary hover:text-primary-foreground group-hover:opacity-100 focus:opacity-100"
                      >
                        <Send className="h-2.5 w-2.5" /> Project
                      </button>
                    )}
                    {isProjected && (
                      <span className="inline-flex items-center gap-1 rounded bg-primary px-1.5 py-px text-[9px] text-primary-foreground">
                        <span className="h-1 w-1 animate-pulse rounded-full bg-primary-foreground" />{" "}
                        Live
                      </span>
                    )}
                  </div>
                </div>
                {/* No line-clamp — slide must show full lyric content. */}
                <pre className="flex-1 whitespace-pre-wrap break-words px-3 py-2 font-sans text-[14px] leading-[1.6] text-foreground/95">
                  {s}
                </pre>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SongSearchInput({
  inputRef,
  allSongs,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  allSongs: Song[] | null;
}) {
  const query = useSongsStore((s) => s.query);
  const setQuery = useSongsStore((s) => s.setQuery);
  const setSongsSearch = useWorkspace((s) => s.setSongsSearch);
  const searchHistory = useSongMeta((s) => s.searchHistory);
  const addSearchHistory = useSongMeta((s) => s.addSearchHistory);
  const removeSearchHistory = useSongMeta((s) => s.removeSearchHistory);
  const clearSearchHistory = useSongMeta((s) => s.clearSearchHistory);

  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOut = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onOut);
    return () => document.removeEventListener("mousedown", onOut);
  }, [open]);

  const deferredQuery = useDeferredValue(query);
  const [workerTitles, setWorkerTitles] = useState<string[]>([]);

  useEffect(() => {
    const q = deferredQuery.trim();
    if (q.length < 2) {
      setWorkerTitles([]);
      return;
    }
    let cancelled = false;
    void suggestSongTitlesInWorker(q, 6).then((titles) => {
      if (!cancelled) setWorkerTitles(titles);
    });
    return () => {
      cancelled = true;
    };
  }, [deferredQuery]);

  const suggestions = useMemo<SongSuggestionItem[]>(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return [];
    const out: SongSuggestionItem[] = [];
    const seen = new Set<string>();
    const lastWord = q.split(/\s+/).pop() ?? q;

    // 1. Tanglish → Tamil suggestions (O(dict), tiny)
    if (/^[a-z]+$/.test(lastWord)) {
      const exact = TANGLISH_MAP[lastWord];
      if (exact) {
        out.push({ value: lastWord, label: lastWord, sublabel: exact, kind: "tanglish" });
        seen.add(exact);
      }
      for (const [k, v] of Object.entries(TANGLISH_MAP)) {
        if (out.length >= 6) break;
        if (k !== lastWord && k.startsWith(lastWord) && !seen.has(v)) {
          seen.add(v);
          out.push({ value: k, label: k, sublabel: v, kind: "tanglish" });
        }
      }
    }

    // 2. Song title hits pre-searched off-thread in the Web Worker across ALL 17,000+ songs
    for (const title of workerTitles) {
      if (out.length >= 12) break;
      if (!seen.has(title)) {
        seen.add(title);
        out.push({ value: title, label: title, kind: "title" });
      }
    }
    return out;
  }, [deferredQuery, workerTitles]);

  const applySelection = (val: string) => {
    setQuery(val);
    setSongsSearch({ query: val });
    addSearchHistory(val);
    setOpen(false);
    setHighlightIdx(-1);
  };

  return (
    <div ref={wrapRef} className="relative">
      <Input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          const val = e.target.value;
          setQuery(val);
          setSongsSearch({ query: val });
          setOpen(true);
          setHighlightIdx(-1);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          const len = query.trim() ? suggestions.length : searchHistory.length;
          if (open && len > 0) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              e.stopPropagation();
              setHighlightIdx((i) => (i < len - 1 ? i + 1 : 0));
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              e.stopPropagation();
              setHighlightIdx((i) => (i > 0 ? i - 1 : -1));
              return;
            }
            if (e.key === "Enter" && highlightIdx >= 0) {
              e.preventDefault();
              e.stopPropagation();
              const chosen = query.trim() ? suggestions[highlightIdx]?.value : searchHistory[highlightIdx];
              if (chosen) applySelection(chosen);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              return;
            }
          }
          if (e.key === "Enter" && query.trim()) {
            addSearchHistory(query.trim());
            setOpen(false);
          }
        }}
        placeholder="yesu · anbu · vaazhvu · இயேசு · title · lyric…"
        className="h-8 pl-7 pr-7 text-sm"
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery("");
            setSongsSearch({ query: "" });
            setOpen(true);
            inputRef.current?.focus();
          }}
          title="Clear search"
          className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </button>
      )}
      {open && (
        <SongSuggestionsDropdown
          query={query}
          suggestions={suggestions}
          history={searchHistory}
          highlightIdx={highlightIdx}
          onSelect={applySelection}
          onDeleteHistory={removeSearchHistory}
          onClearHistory={clearSearchHistory}
        />
      )}
    </div>
  );
}

function HighlightedText({
  text,
  highlightTokens = [],
}: {
  text: string;
  highlightTokens?: string[];
}) {
  const validTokens = highlightTokens.filter((t) => t && t.trim().length >= 2);
  if (!validTokens.length) return <>{text}</>;
  try {
    const escaped = validTokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const regex = new RegExp(`(${escaped.join("|")})`, "gi");
    const parts = text.split(regex);
    return (
      <>
        {parts.map((part, i) =>
          i % 2 === 1 ? (
            <mark key={i} className="bg-primary/20 text-primary font-bold px-0.5 rounded">
              {part}
            </mark>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
      </>
    );
  } catch (e) {
    return <>{text}</>;
  }
}

const SongRow = memo(
  function SongRow({
    virtualItem,
    virtualizer,
    hit,
    song,
    slideIdx,
    isSelected,
    isActive,
    isFav,
    isMine,
    compact,
    onOpen,
    onProject,
    addFav,
    removeFav,
    onEdit,
    onDelete,
    query,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }: any) {
    const songMeta = useSongMeta((s) => s.bySongId[song.id]);
    return (
      <div
        key={virtualItem.key}
        data-index={virtualItem.index}
        ref={virtualizer.measureElement}
        className={cn(
          "absolute left-0 top-0 w-full px-2 py-1 transition-colors",
          isActive && !isSelected && "bg-muted/30",
          isSelected && "bg-accent text-accent-foreground",
        )}
        style={{
          transform: `translateY(${virtualItem.start}px)`,
        }}
      >
        <div
          className={cn(
            "group flex cursor-pointer items-start justify-between rounded-md p-2 hover:bg-muted/50",
            isSelected && "bg-accent text-accent-foreground hover:bg-accent/90",
            isActive && "ring-1 ring-ring/50",
          )}
          onClick={() => onOpen(song)}
          onDoubleClick={() => onProject(song)}
        >
          <div className="min-w-0 flex-1 pr-4">
            <div className="flex items-center gap-2 mb-1">
              <span className={cn("font-semibold truncate", compact ? "text-sm" : "text-base")}>
                <HighlightedText text={song.title || hit.firstLine} highlightTokens={hit.highlightTokens} />
              </span>
              {isMine && (
                <span className="rounded bg-primary/10 px-1 text-[10px] text-primary">Mine</span>
              )}
              {songMeta?.key && (
                <span className="shrink-0 rounded bg-emerald-500/15 px-1 text-[9px] font-bold text-emerald-400">
                  {songMeta.key}
                </span>
              )}
              {songMeta?.bpm && (
                <span className="shrink-0 rounded bg-sky-500/15 px-1 text-[9px] font-bold text-sky-400">
                  {songMeta.bpm}
                </span>
              )}
            </div>



            <div className="mt-1.5 space-y-0.5 border-l-2 border-primary/30 pl-2 max-w-[95%]">
              {hit.contextLines.map((line: any, i: number) => (
                <div
                  key={i}
                  className={cn(
                    "truncate text-[11px]",
                    line.isMatch ? "text-foreground/90 font-medium text-[12px]" : "opacity-60"
                  )}
                >
                  {i === 0 && hit.contextLines.length > 1 && !line.isMatch && "... "}
                  <HighlightedText text={line.text} highlightTokens={hit.highlightTokens} />
                  {i === hit.contextLines.length - 1 && hit.contextLines.length > 1 && !line.isMatch && " ..."}
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
            <div className="flex items-center gap-1">
              <button
                title={isFav ? "Remove Favorite" : "Add Favorite"}
                className={cn(
                  "p-1.5 hover:bg-background/80 rounded",
                  isFav ? "text-yellow-500" : "text-muted-foreground",
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isFav) removeFav(song.id);
                  else addFav({ id: song.id, title: song.title });
                }}
              >
                <Star className="h-4 w-4" fill={isFav ? "currentColor" : "none"} />
              </button>
              {!compact && isMine && (
                <>
                  <button
                    className="p-1.5 hover:bg-background/80 rounded text-muted-foreground hover:text-foreground"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit(song.id);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    className="p-1.5 hover:bg-background/80 rounded text-muted-foreground hover:text-destructive"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(song.id);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
              {!compact && (
                <button
                  title="Project Song"
                  className="p-1.5 hover:bg-primary/20 rounded text-primary"
                  onClick={(e) => {
                    e.stopPropagation();
                    onProject(song);
                  }}
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  },
  (prev, next) =>
    prev.virtualItem.start === next.virtualItem.start &&
    prev.isSelected === next.isSelected &&
    prev.isActive === next.isActive &&
    prev.isFav === next.isFav &&
    prev.isMine === next.isMine &&
    prev.slideIdx === next.slideIdx &&
    prev.query === next.query &&
    prev.compact === next.compact &&
    prev.projectedText === next.projectedText &&
    prev.hit.song.id === next.hit.song.id &&
    prev.hit.score === next.hit.score &&
    prev.hit.matchedLine === next.hit.matchedLine &&
    prev.hit.firstLine === next.hit.firstLine &&
    prev.hit.contextLines.length === next.hit.contextLines.length
);
