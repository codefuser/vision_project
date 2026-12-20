import { useState, useMemo, useEffect } from "react";
import { Search, Image as ImageIcon, Video, Film, RefreshCw, Folder } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useRemoteClient } from "../remote-client.store";
import { cn } from "@/lib/utils";

export function MobileMediaTab() {
  const {
    mediaList,
    mediaFolders,
    mediaThumbnails,
    sendCommand,
    currentLive,
    mediaSearchQuery,
    setSearchQuery,
    requestMediaThumbnails,
  } = useRemoteClient(
    useShallow((s) => ({
      mediaList: s.mediaList,
      mediaFolders: s.mediaFolders,
      mediaThumbnails: s.mediaThumbnails,
      sendCommand: s.sendCommand,
      currentLive: s.currentLive,
      mediaSearchQuery: s.searchQuery.media,
      setSearchQuery: s.setSearchQuery,
      requestMediaThumbnails: s.requestMediaThumbnails,
    })),
  );

  const query = mediaSearchQuery || "";
  const [filterType, setFilterType] = useState<"all" | "image" | "video">("all");
  const [selectedFolderId, setSelectedFolderId] = useState<string>("all");
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});
  const [optimisticLiveMediaId, setOptimisticLiveMediaId] = useState<string | null>(null);

  const mediaCount = mediaList.length;
  useEffect(() => {
    if (mediaCount === 0) return;
    const { mediaList: list, mediaThumbnails: thumbs } = useRemoteClient.getState();
    if (list.some((m) => !thumbs[m.id] && !m.thumbnailUrl)) {
      requestMediaThumbnails();
    }
  }, [mediaCount, requestMediaThumbnails]);

  useEffect(() => {
    if (currentLive) {
      if (currentLive.type !== "image" && currentLive.type !== "video") {
        setOptimisticLiveMediaId(null);
      } else if (currentLive.metadata?.mediaId && currentLive.metadata.mediaId !== optimisticLiveMediaId) {
        setOptimisticLiveMediaId(null);
      }
    }
  }, [currentLive]);

  const activeFolders = useMemo(() => {
    const usedIds = new Set(mediaList.map((m) => m.folderId).filter(Boolean) as string[]);
    return mediaFolders.filter((f) => usedIds.has(f.id));
  }, [mediaList, mediaFolders]);

  const filtered = useMemo(() => {
    return mediaList.filter((item) => {
      const matchesSearch = item.name.toLowerCase().includes(query.trim().toLowerCase());
      const matchesType = filterType === "all" || item.type === filterType;
      const matchesFolder =
        selectedFolderId === "all" ||
        (selectedFolderId === "root" ? !item.folderId : item.folderId === selectedFolderId);
      return matchesSearch && matchesType && matchesFolder;
    });
  }, [mediaList, query, filterType, selectedFolderId]);

  const handleProject = (mediaId: string) => {
    setOptimisticLiveMediaId(mediaId);
    sendCommand({
      action: "PROJECT_MEDIA",
      mediaId,
    });
  };

  const handleImageError = (id: string) => {
    setImageErrors((prev) => ({ ...prev, [id]: true }));
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-background">
      {/* Search & Filter Header */}
      <div className="p-3 border-b border-border/80 bg-card shrink-0 space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setSearchQuery("media", e.target.value)}
            placeholder="Search media files by name..."
            className="w-full h-10 pl-9 pr-9 text-sm rounded-xl border border-input bg-background placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/40 transition"
          />
          {query && (
            <button
              type="button"
              onClick={() => setSearchQuery("media", "")}
              className="absolute right-2.5 top-2.5 px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground font-medium rounded cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setFilterType("all")}
            className={cn(
              "px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer active:scale-95",
              filterType === "all"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-muted/70 text-muted-foreground hover:bg-muted",
            )}
          >
            All ({mediaList.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterType("image")}
            className={cn(
              "px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer flex items-center gap-1 active:scale-95",
              filterType === "image"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-muted/70 text-muted-foreground hover:bg-muted",
            )}
          >
            <ImageIcon className="w-3.5 h-3.5" /> Images
          </button>
          <button
            type="button"
            onClick={() => setFilterType("video")}
            className={cn(
              "px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer flex items-center gap-1 active:scale-95",
              filterType === "video"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-muted/70 text-muted-foreground hover:bg-muted",
            )}
          >
            <Video className="w-3.5 h-3.5" /> Videos
          </button>
          <button
            type="button"
            onClick={() => {
              setImageErrors({});
              requestMediaThumbnails();
            }}
            className="ml-auto px-2.5 py-1.5 rounded-lg bg-muted/70 text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer flex items-center gap-1 active:scale-95"
            title="Refresh thumbnails"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Folder Filter Chips */}
        {activeFolders.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none text-[11px] pt-0.5">
            <button
              type="button"
              onClick={() => setSelectedFolderId("all")}
              className={cn(
                "px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer shrink-0 active:scale-95 flex items-center gap-1",
                selectedFolderId === "all"
                  ? "bg-secondary text-foreground border border-primary/40"
                  : "bg-muted/50 text-muted-foreground hover:bg-muted",
              )}
            >
              <Folder className="w-3 h-3" /> All Folders
            </button>
            {activeFolders.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFolderId(f.id)}
                className={cn(
                  "px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer shrink-0 active:scale-95 truncate max-w-[140px]",
                  selectedFolderId === f.id
                    ? "bg-secondary text-foreground border border-primary/40"
                    : "bg-muted/50 text-muted-foreground hover:bg-muted",
                )}
              >
                {f.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Media Cards Grid (scroll container separated from grid so rows never collapse) */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 pb-32">
        {filtered.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground text-xs space-y-2">
            <Film className="w-8 h-8 mx-auto opacity-30" />
            <p className="font-bold text-sm text-foreground">No media found</p>
            <p className="text-xs max-w-xs mx-auto">
              {mediaList.length === 0
                ? "The church media library on the laptop is empty or loading."
                : "Try adjusting your search or category filter."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 items-start">
            {filtered.map((item) => {
              const isLive =
                optimisticLiveMediaId === item.id ||
                ((currentLive?.type === "image" || currentLive?.type === "video") &&
                  (currentLive.title === item.name ||
                    currentLive.id === `media:${item.id}` ||
                    currentLive.metadata?.mediaId === item.id));

              const thumbSrc = mediaThumbnails[item.id] || item.thumbnailUrl;
              const hasPreview = Boolean(thumbSrc) && !imageErrors[item.id];

              return (
                <div
                  key={item.id}
                  onClick={() => handleProject(item.id)}
                  className={cn(
                    "w-full rounded-2xl border overflow-hidden transition-colors cursor-pointer select-none active:scale-[0.98] text-left relative bg-card shadow-xs",
                    isLive
                      ? "border-primary ring-2 ring-primary/60 shadow-md bg-primary/5"
                      : "border-border/80 hover:border-primary/40",
                  )}
                >
                  {/* 16:9 Preview Box */}
                  <div className="relative w-full aspect-video bg-slate-950 overflow-hidden flex items-center justify-center">
                    {hasPreview ? (
                      <img
                        src={thumbSrc}
                        alt={item.name}
                        onError={() => handleImageError(item.id)}
                        className="w-full h-full object-contain"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-muted-foreground/60 gap-1.5 p-2">
                        <div className="w-8 h-8 rounded-lg bg-background/60 flex items-center justify-center">
                          {item.type === "video" ? (
                            <Video className="w-4 h-4 text-primary" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-primary" />
                          )}
                        </div>
                        <span className="text-[9px] uppercase font-mono tracking-wider opacity-60">
                          {item.type}
                        </span>
                      </div>
                    )}

                    {/* Type Badge on Top-Right */}
                    <div className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-md bg-black/80 text-[9px] font-mono font-bold text-white uppercase tracking-wider">
                      {item.type}
                    </div>

                    {/* LIVE Badge on Media Preview */}
                    {isLive && (
                      <div className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-emerald-500 text-black text-[9px] font-black uppercase tracking-wider flex items-center gap-1 shadow-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-black" />
                        LIVE
                      </div>
                    )}
                  </div>

                  {/* Card Info Footer */}
                  <div className="p-2.5 space-y-1 bg-card">
                    <span className="font-semibold text-xs text-foreground line-clamp-1 leading-tight block">
                      {item.name}
                    </span>

                    <div className="flex items-center justify-between">
                      {isLive ? (
                        <span className="text-[10px] font-bold text-emerald-400">
                          Projecting Now
                        </span>
                      ) : (
                        <span className="text-[10px] text-muted-foreground/70">
                          Tap to Project
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
