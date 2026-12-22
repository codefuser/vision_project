import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export interface SongMeta {
  key?: string;
  capo?: string;
  bpm?: string;
  notes?: string;
}

interface SongMetaStore {
  bySongId: Record<number, SongMeta>;
  searchHistory: string[];
  setMeta: (songId: number, patch: Partial<SongMeta>) => void;
  addSearchHistory: (term: string) => void;
  removeSearchHistory: (term: string) => void;
  clearSearchHistory: () => void;
  replaceAll: (bySongId: Record<number, SongMeta>) => void;
}

const MAX_HISTORY = 10;

export const useSongMeta = create<SongMetaStore>()(
  persist(
    (set) => ({
      bySongId: {},
      searchHistory: [],
      setMeta: (songId, patch) =>
        set((s) => ({
          bySongId: {
            ...s.bySongId,
            [songId]: { ...(s.bySongId[songId] ?? {}), ...patch },
          },
        })),
      addSearchHistory: (term) => {
        const clean = term.trim();
        if (!clean || clean.length < 2) return;
        set((s) => ({
          searchHistory: [
            clean,
            ...s.searchHistory.filter((x) => x.toLowerCase() !== clean.toLowerCase()),
          ].slice(0, MAX_HISTORY),
        }));
      },
      removeSearchHistory: (term) =>
        set((s) => ({
          searchHistory: s.searchHistory.filter((x) => x !== term),
        })),
      clearSearchHistory: () => set({ searchHistory: [] }),
      replaceAll: (bySongId) => set({ bySongId }),
    }),
    {
      name: "vision-song-meta",
      storage: createJSONStorage(() => localStorage),
      version: 1,
    },
  ),
);
