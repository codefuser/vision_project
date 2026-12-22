import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export interface QueuedVerse {
  id: string; // `${book}:${chapter}:${verse}`
  book: number;
  chapter: number;
  verse: number;
  refEn: string;
  refTa: string;
  textEn: string;
  textTa: string;
  addedAt: number;
}

interface BibleSearchQueueStore {
  searchHistory: string[];
  queue: QueuedVerse[];
  addHistory: (term: string) => void;
  removeHistory: (term: string) => void;
  clearHistory: () => void;
  addToQueue: (item: Omit<QueuedVerse, "id" | "addedAt">) => void;
  removeFromQueue: (id: string) => void;
  moveQueueItem: (fromIdx: number, toIdx: number) => void;
  clearQueue: () => void;
}

const MAX_HISTORY = 10;
const MAX_QUEUE = 100;

export const useBibleSearchQueue = create<BibleSearchQueueStore>()(
  persist(
    (set) => ({
      searchHistory: [],
      queue: [],
      addHistory: (term) => {
        const clean = term.trim();
        if (!clean || clean.length < 2) return;
        set((s) => ({
          searchHistory: [
            clean,
            ...s.searchHistory.filter((x) => x.toLowerCase() !== clean.toLowerCase()),
          ].slice(0, MAX_HISTORY),
        }));
      },
      removeHistory: (term) =>
        set((s) => ({
          searchHistory: s.searchHistory.filter((x) => x !== term),
        })),
      clearHistory: () => set({ searchHistory: [] }),
      addToQueue: (item) =>
        set((s) => {
          const id = `${item.book}:${item.chapter}:${item.verse}`;
          if (s.queue.some((q) => q.id === id)) return s;
          return {
            queue: [...s.queue, { ...item, id, addedAt: Date.now() }].slice(0, MAX_QUEUE),
          };
        }),
      removeFromQueue: (id) =>
        set((s) => ({
          queue: s.queue.filter((q) => q.id !== id),
        })),
      moveQueueItem: (fromIdx, toIdx) =>
        set((s) => {
          if (fromIdx < 0 || toIdx < 0 || fromIdx >= s.queue.length || toIdx >= s.queue.length) {
            return s;
          }
          const next = [...s.queue];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, moved);
          return { queue: next };
        }),
      clearQueue: () => set({ queue: [] }),
    }),
    {
      name: "vision-bible-search-queue",
      storage: createJSONStorage(() => localStorage),
      version: 1,
    },
  ),
);
