import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { Search, Music, ArrowLeft, ChevronRight, SkipBack, SkipForward, Loader2, Sparkles, Star } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useRemoteClient } from "../remote-client.store";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";

type RemoteSongFilter = "all" | "recent" | "mine" | "favorites";

interface RemoteSong {
  id: number;
  title: string;
  slides: string[];
  slideCount?: number;
  scale?: string;
  firstLine?: string;
  matchedLine?: string;
  contextLines?: Array<{ text: string; isMatch: boolean }>;
  highlightTokens?: string[];
  isMine?: boolean;
  isFavorite?: boolean;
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
            <mark key={i} className="bg-primary/25 text-primary font-bold px-0.5 rounded">
              {part}
            </mark>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
      </>
    );
  } catch {
    return <>{text}</>;
  }
}

export function MobileSongTab() {
  const {
    sendCommand,
    currentLive,
    songSearchQuery,
    setSearchQuery,
    selectedSongId,
    setSelectedSongId,
    selectedSongData,
    remoteControlMode,
    status,
    requestSongSearch,
    requestSongSlides,
  } = useRemoteClient(
    useShallow((s) => ({
      sendCommand: s.sendCommand,
      currentLive: s.currentLive,
      songSearchQuery: s.searchQuery.song,
      setSearchQuery: s.setSearchQuery,
      selectedSongId: s.selectedSongId,
      setSelectedSongId: s.setSelectedSongId,
      selectedSongData: s.selectedSongData,
      remoteControlMode: s.remoteControlMode,
      status: s.status,
      requestSongSearch: s.requestSongSearch,
      requestSongSlides: s.requestSongSlides,
    })),
  );

  const query = songSearchQuery || "";
  const [filter, setFilter] = useState<RemoteSongFilter>("all");
  const [songs, setSongs] = useState<RemoteSong[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingSlides, setLoadingSlides] = useState(false);
  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [optimisticLiveSlide, setOptimisticLiveSlide] = useState<{
    songId: number;
    slideIndex: number;
  } | null>(null);
  const [listRefreshKey, setListRefreshKey] = useState(0);

  // Clear optimistic override once currentLive catches up
  useEffect(() => {
    if (!optimisticLiveSlide) return;
    if (
      currentLive?.type === "song_slide" &&
      currentLive.metadata?.songId === optimisticLiveSlide.songId &&
      currentLive.metadata?.slideIndex === optimisticLiveSlide.slideIndex
    ) {
      setOptimisticLiveSlide(null);
    } else if (currentLive && currentLive.type !== "song_slide") {
      setOptimisticLiveSlide(null);
    }
  }, [currentLive, optimisticLiveSlide]);

  const debouncedQuery = useDebounce(query, 120);

  // Search or load laptop-aligned initial list (Recent -> Mine -> Library)
  useEffect(() => {
    if (status !== "connected") return;
    let active = true;
    const q = debouncedQuery.trim();

    async function performSearch() {
      setLoading(true);
      try {
        let results = await requestSongSearch(q, filter);
        // If initial browse returned empty while host is finishing startup, retry once shortly after
        if (active && !q && filter === "all" && results.length === 0) {
          await new Promise((r) => setTimeout(r, 900));
          if (active) {
            results = await requestSongSearch(q, filter);
          }
        }
        if (active) {
          setSongs(results as RemoteSong[]);
        }
      } catch {
        if (active) setSongs([]);
      } finally {
        if (active) setLoading(false);
      }
    }

    void performSearch();
    return () => {
      active = false;
    };
  }, [debouncedQuery, filter, listRefreshKey, requestSongSearch, status]);

  // Prefetch slides for the top 3 recent/visible songs so tapping opens them instantly
  useEffect(() => {
    if (debouncedQuery.trim() || songs.length === 0) return;
    const timer = setTimeout(() => {
      for (const s of songs.slice(0, 3)) {
        if (!s.slides || s.slides.length === 0) {
          void requestSongSlides(s.id).catch(() => {});
        }
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [debouncedQuery, songs, requestSongSlides]);

  const [activeSong, setActiveSong] = useState<RemoteSong | null>(null);
  // Tracks the last host-pushed song ID that was auto-opened (or explicitly backed out of)
  // so subsequent STATE_SYNC packets don't force the user back into a song after pressing Back.
  const lastAutoOpenedSongIdRef = useRef<number | null>(null);
  const lastUserSelectAtRef = useRef<number>(0);

  const openSongView = useCallback(
    (song: RemoteSong) => {
      lastAutoOpenedSongIdRef.current = song.id;
      lastUserSelectAtRef.current = Date.now();
      setActiveSong(song);
      setSelectedSongId(song.id);
      if (currentLive?.type === "song_slide" && currentLive.metadata?.songId === song.id) {
        const liveIdx = Number(currentLive.metadata?.slideIndex ?? 0);
        const total = song.slideCount ?? song.slides.length;
        setActiveSlideIndex(Math.max(0, Math.min(liveIdx, Math.max(0, total - 1))));
      } else {
        setActiveSlideIndex(0);
      }
      // Optimistically bump opened song to top when browsing default/recent list
      if (!query.trim() && (filter === "all" || filter === "recent")) {
        setSongs((prev) => [song, ...prev.filter((s) => s.id !== song.id)]);
      }
      // Fetch full slides on demand when search list carried lightweight metadata
      if (song.slides.length === 0) {
        setLoadingSlides(true);
        void requestSongSlides(song.id)
          .then((full) => {
            if (full && full.slides.length > 0) {
              setActiveSong((prev) => (prev && prev.id === full.id ? { ...prev, ...full } : prev));
            }
          })
          .finally(() => setLoadingSlides(false));
      }
    },
    [currentLive, filter, query, requestSongSlides, setSelectedSongId],
  );

  // Auto-open slide view only in Sync ("full") mode when the host switches to a different song ID.
  // In Solo mode, phone navigation stays independent from the laptop's selected song.
  useEffect(() => {
    if (remoteControlMode !== "full") return;
    if (!selectedSongData) {
      lastAutoOpenedSongIdRef.current = null;
      return;
    }
    if (selectedSongData.id === lastAutoOpenedSongIdRef.current) return;
    // Ignore stale in-flight host syncs for 1.5s right after the user taps a song on the phone
    if (Date.now() - lastUserSelectAtRef.current < 1500) return;
    lastAutoOpenedSongIdRef.current = selectedSongData.id;
    setActiveSong({
      id: selectedSongData.id,
      title: selectedSongData.title,
      slides: selectedSongData.slides,
      scale: selectedSongData.scale,
    });
  }, [selectedSongData, remoteControlMode]);

  // Slide view is driven strictly by activeSong so pressing Back always returns to search
  const selectedSong = activeSong;

  // Context song from laptop (either currently live song or laptop selected song)
  const contextSong = useMemo(() => {
    if (currentLive?.type === "song_slide" && currentLive.metadata?.songId) {
      const match =
        songs.find((s) => s.id === currentLive.metadata?.songId) ||
        (selectedSongData?.id === currentLive.metadata?.songId ? selectedSongData : undefined);
      if (match) return match as RemoteSong;
      if (currentLive.title) {
        return {
          id: currentLive.metadata.songId as number,
          title: currentLive.title.replace(/\s*\(slide\s*\d+\)$/i, ""),
          slides: [currentLive.details || ""],
          scale: "",
        };
      }
    }
    if (selectedSongId) {
      return (
        songs.find((s) => s.id === selectedSongId) ??
        (selectedSongData?.id === selectedSongId ? (selectedSongData as RemoteSong) : null)
      );
    }
    return null;
  }, [songs, currentLive, selectedSongId, selectedSongData]);

  const handleProjectSlide = (song: RemoteSong, slideIdx: number) => {
    setActiveSlideIndex(slideIdx);
    setOptimisticLiveSlide({ songId: song.id, slideIndex: slideIdx });
    const text = song.slides[slideIdx] || "";
    sendCommand({
      action: "PROJECT_SONG_SLIDE",
      input: {
        songId: song.id,
        slideIndex: slideIdx,
        totalSlides: song.slides.length,
        title: song.title,
        text,
      },
    });
  };

  const handleNextSlide = () => {
    if (!selectedSong) return;
    const nextIdx = Math.min(activeSlideIndex + 1, selectedSong.slides.length - 1);
    handleProjectSlide(selectedSong, nextIdx);
  };

  const handlePrevSlide = () => {
    if (!selectedSong) return;
    const prevIdx = Math.max(activeSlideIndex - 1, 0);
    handleProjectSlide(selectedSong, prevIdx);
  };

  // ── Detail Slide View for Selected Song ─────────────────────────────────────
  if (selectedSong) {
    return (
      <div className="flex flex-col h-full overflow-hidden bg-background">
        {/* Sticky Sub-Header */}
        <div className="p-3 border-b border-border/80 flex items-center justify-between bg-card shrink-0 shadow-xs">
          <button
            type="button"
            onClick={() => {
              if (selectedSong) {
                lastAutoOpenedSongIdRef.current = selectedSong.id;
              }
              setActiveSong(null);
              setSelectedSongId(null);
              setListRefreshKey((k) => k + 1);
            }}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground font-semibold py-1.5 px-3 rounded-lg bg-muted/70 cursor-pointer active:scale-95 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>

          <div className="text-right min-w-0 flex-1 ml-3">
            <span className="text-xs font-bold text-foreground truncate block leading-tight">
              {selectedSong.title}
            </span>
            <div className="flex items-center justify-end gap-1.5 mt-0.5">
              {selectedSong.scale && (
                <span className="text-[10px] text-muted-foreground font-mono bg-muted px-1.5 py-0.2 rounded font-semibold">
                  Scale: {selectedSong.scale}
                </span>
              )}
              <span className="text-[10px] text-muted-foreground font-mono">
                {selectedSong.slides.length || selectedSong.slideCount || 0} Slides
              </span>
            </div>
          </div>
        </div>

        {/* Slides List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 pb-28">
          {loadingSlides && selectedSong.slides.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
              <p className="text-xs text-muted-foreground">Loading slides...</p>
            </div>
          ) : (
            selectedSong.slides.map((slideText, idx) => {
            const isOptimisticMatch =
              optimisticLiveSlide !== null &&
              optimisticLiveSlide.songId === selectedSong.id &&
              optimisticLiveSlide.slideIndex === idx;

            const isHostLiveMatch =
              currentLive?.type === "song_slide" &&
              ((currentLive.metadata?.songId === selectedSong.id &&
                currentLive.metadata?.slideIndex === idx) ||
                (currentLive.title.includes(selectedSong.title) &&
                  currentLive.title.includes(`slide ${idx + 1}`)));

            const isLive = isOptimisticMatch || (!optimisticLiveSlide && isHostLiveMatch);

            return (
              <div
                key={idx}
                onClick={() => handleProjectSlide(selectedSong, idx)}
                className={cn(
                  "p-4 rounded-2xl border transition cursor-pointer select-none active:scale-[0.98] text-left relative",
                  isLive
                    ? "bg-primary/10 border-primary ring-2 ring-primary/40 shadow-sm"
                    : "bg-card border-border/80 hover:border-primary/40 hover:bg-card/90",
                )}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold text-primary uppercase tracking-wider font-mono">
                    Slide {idx + 1} of {selectedSong.slides.length}
                  </span>
                  {isLive ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      LIVE NOW
                    </span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground/80 font-medium">
                      Tap to Project
                    </span>
                  )}
                </div>

                <p className="text-sm font-medium text-foreground whitespace-pre-line leading-relaxed">
                  {slideText}
                </p>
              </div>
            );
          })
          )}
        </div>

        {/* Floating Quick Slide Navigation Bar */}
        <div className="fixed bottom-28 inset-x-0 p-3 pointer-events-none flex justify-center z-25">
          <div className="pointer-events-auto flex items-center gap-2 bg-card border border-border/80 px-4 py-2 rounded-2xl shadow-xl">
            <button
              type="button"
              onClick={handlePrevSlide}
              disabled={activeSlideIndex <= 0}
              className="h-8 px-3 rounded-xl bg-secondary hover:bg-secondary/80 text-secondary-foreground text-xs font-semibold flex items-center gap-1 disabled:opacity-30 cursor-pointer active:scale-95 transition"
            >
              <SkipBack className="w-3.5 h-3.5" /> Prev
            </button>
            <span className="text-xs font-mono font-bold text-foreground px-2">
              {activeSlideIndex + 1} / {selectedSong.slides.length}
            </span>
            <button
              type="button"
              onClick={handleNextSlide}
              disabled={activeSlideIndex >= selectedSong.slides.length - 1}
              className="h-8 px-3 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1 hover:opacity-90 disabled:opacity-30 cursor-pointer active:scale-95 transition shadow-xs"
            >
              Next <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Song List View ──────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full overflow-hidden bg-background">
      {/* Search Header */}
      <div className="p-3 border-b border-border/80 bg-card shrink-0 space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setSearchQuery("song", e.target.value)}
            placeholder="Search Tamil songs, Tanglish or lyrics..."
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            className="w-full h-10 pl-9 pr-9 text-sm rounded-xl border border-input bg-background placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/40 transition"
          />
          {loading ? (
            <div className="absolute right-3 top-3 text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
            </div>
          ) : query ? (
            <button
              type="button"
              onClick={() => setSearchQuery("song", "")}
              className="absolute right-2.5 top-2.5 px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground font-medium rounded cursor-pointer"
            >
              Clear
            </button>
          ) : null}
        </div>
        {/* Filter Pills (matches Laptop SongsPanel filters) */}
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none text-xs">
          {(
            [
              { id: "all", label: "All Songs" },
              { id: "recent", label: "Recent" },
              { id: "mine", label: "Mine" },
              { id: "favorites", label: "Favorites" },
            ] as Array<{ id: RemoteSongFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                "px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer shrink-0 active:scale-95",
                filter === f.id
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "bg-muted/70 text-muted-foreground hover:bg-muted",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between text-[11px] text-muted-foreground px-1">
          <span>{songs.length} songs</span>
          <span className="font-medium">
            {query.trim() ? "Tap song to open slides" : "Last opened & recent first"}
          </span>
        </div>
      </div>

      {/* Songs List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2 pb-28">
        {/* Current Song on Laptop Context Banner */}
        {contextSong && !query && (
          <div
            onClick={() => openSongView(contextSong)}
            className="p-3.5 rounded-2xl bg-primary/10 border border-primary/30 flex items-center justify-between cursor-pointer active:scale-[0.98] transition mb-3 shadow-xs"
          >
            <div className="min-w-0 flex-1 mr-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-primary flex items-center gap-1 mb-0.5">
                <Sparkles className="w-3 h-3" />
                Active on Projector / Workspace
              </span>
              <p className="text-xs font-bold text-foreground truncate">{contextSong.title}</p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold shrink-0 shadow-xs">
              View Slides
            </span>
          </div>
        )}

        {loading && !songs.length ? (
          <div className="py-16 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
            <p className="text-xs text-muted-foreground">Searching song library...</p>
          </div>
        ) : songs.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground space-y-2">
            <Music className="w-8 h-8 mx-auto opacity-30" />
            <p className="font-semibold text-sm text-foreground">No songs found</p>
            <p className="text-xs max-w-xs mx-auto">
              {query
                ? `No songs matching "${query}". Try searching in English Tanglish script.`
                : "No songs available in library."}
            </p>
          </div>
        ) : (
          songs.map((song) => {
            const isLive =
              (optimisticLiveSlide !== null && optimisticLiveSlide.songId === song.id) ||
              (currentLive?.type === "song_slide" &&
                (currentLive.metadata?.songId != null
                  ? currentLive.metadata.songId === song.id
                  : currentLive.title === song.title));

            return (
              <div
                key={song.id}
                onClick={() => openSongView(song)}
                className={cn(
                  "p-3.5 rounded-2xl border transition cursor-pointer active:scale-[0.98] flex items-center justify-between gap-2 text-left",
                  isLive
                    ? "bg-primary/10 border-primary shadow-xs ring-1 ring-primary/40"
                    : "bg-card border-border/80 hover:border-primary/40 hover:bg-card/90",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 mb-1">
                    <p className="text-xs font-bold text-foreground truncate">
                      <HighlightedText
                        text={song.title || song.firstLine || ""}
                        highlightTokens={song.highlightTokens}
                      />
                    </p>
                    {song.isMine && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.2 text-[9px] font-semibold text-primary shrink-0">
                        Mine
                      </span>
                    )}
                    {song.isFavorite && (
                      <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                    )}
                    {isLive && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 px-1.5 py-0.2 rounded-full border border-emerald-500/30 shrink-0">
                        <span className="w-1 h-1 rounded-full bg-emerald-400" />
                        LIVE
                      </span>
                    )}
                  </div>
                  {song.contextLines && song.contextLines.length > 0 ? (
                    <div className="mt-1 mb-1.5 space-y-0.5 border-l-2 border-primary/30 pl-2">
                      {song.contextLines.map((line, idx) => (
                        <div
                          key={idx}
                          className={cn(
                            "truncate text-[11px]",
                            line.isMatch
                              ? "text-foreground/95 font-medium"
                              : "text-muted-foreground/75",
                          )}
                        >
                          <HighlightedText
                            text={line.text}
                            highlightTokens={song.highlightTokens}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    (song.matchedLine || song.firstLine) && (
                      <p className="text-[11px] text-muted-foreground/85 truncate mb-1">
                        <HighlightedText
                          text={song.matchedLine || song.firstLine || ""}
                          highlightTokens={song.highlightTokens}
                        />
                      </p>
                    )
                  )}
                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                    {song.scale && (
                      <span className="font-mono bg-muted/80 px-1.5 py-0.2 rounded font-medium">
                        {song.scale}
                      </span>
                    )}
                    <span>{song.slideCount ?? song.slides.length} slides</span>
                  </div>
                </div>

                <ChevronRight className="w-4 h-4 text-muted-foreground/50 shrink-0" />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
