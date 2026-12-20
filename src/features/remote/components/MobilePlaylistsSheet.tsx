import { useState } from "react";
import { X, ListVideo, Play, Film } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useRemoteClient } from "../remote-client.store";
import { cn } from "@/lib/utils";

interface MobilePlaylistsSheetProps {
  open: boolean;
  onClose: () => void;
}

export function MobilePlaylistsSheet({ open, onClose }: MobilePlaylistsSheetProps) {
  const { playlistList, mediaList, sendCommand, currentLive } = useRemoteClient(
    useShallow((s) => ({
      playlistList: s.playlistList,
      mediaList: s.mediaList,
      sendCommand: s.sendCommand,
      currentLive: s.currentLive,
    })),
  );
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);

  if (!open) return null;

  const activePlaylist =
    playlistList.find((p) => p.id === selectedPlaylistId) ?? playlistList[0] ?? null;

  const mediaById = new Map(mediaList.map((m) => [m.id, m]));

  const handleProjectCue = (playlistId: string, startIndex: number) => {
    void sendCommand({
      action: "PROJECT_PLAYLIST_ITEM",
      playlistId,
      startIndex,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center">
      <div className="w-full max-w-lg bg-card border-t sm:border border-border rounded-t-3xl sm:rounded-2xl max-h-[82vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="p-4 border-b border-border/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <ListVideo className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-bold text-foreground">Service Playlists</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {playlistList.length === 0 ? (
          <div className="py-16 px-6 text-center text-muted-foreground space-y-2">
            <ListVideo className="w-8 h-8 mx-auto opacity-30" />
            <p className="text-sm font-semibold text-foreground">No service playlists yet</p>
            <p className="text-xs">
              Create a playlist on the laptop to cue and project service items from your phone.
            </p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {/* Playlist selector pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1">
              {playlistList.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPlaylistId(p.id)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition cursor-pointer",
                    activePlaylist?.id === p.id
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "bg-muted/70 text-muted-foreground hover:bg-muted",
                  )}
                >
                  {p.name} ({p.items.length})
                </button>
              ))}
            </div>

            {/* Cues */}
            {activePlaylist && (
              <div className="space-y-2">
                {activePlaylist.items.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-8">
                    This playlist has no cues.
                  </p>
                ) : (
                  activePlaylist.items.map((item, idx) => {
                    const media = mediaById.get(item.mediaId);
                    const title = item.label || media?.name || `Cue #${idx + 1}`;
                    const isLive =
                      currentLive?.metadata?.playlistId === activePlaylist.id &&
                      currentLive?.metadata?.index === idx;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleProjectCue(activePlaylist.id, idx)}
                        className={cn(
                          "w-full p-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition cursor-pointer active:scale-[0.98]",
                          isLive
                            ? "bg-primary/10 border-primary ring-1 ring-primary/40"
                            : "bg-background/60 border-border/80 hover:border-primary/40",
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className="w-6 h-6 rounded-lg bg-muted text-muted-foreground text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-foreground truncate">{title}</p>
                            {item.notes ? (
                              <p className="text-[11px] text-muted-foreground truncate">
                                {item.notes}
                              </p>
                            ) : (
                              <p className="text-[10px] text-muted-foreground/70 flex items-center gap-1">
                                <Film className="w-3 h-3" /> {media?.type || "media"}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-primary/15 text-primary text-[11px] font-bold flex items-center gap-1 shrink-0">
                          <Play className="w-3 h-3 fill-current" />
                          {isLive ? "LIVE" : "Cue"}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
