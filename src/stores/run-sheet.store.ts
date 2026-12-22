import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type RunSheetItemKind = "bible" | "song" | "text" | "announcement" | "countdown" | "media";

export interface RunSheetItem {
  id: string;
  kind: RunSheetItemKind;
  title: string;
  subtitle?: string;
  notes?: string;
  /** Payload used to execute/project the cue */
  payload: {
    book?: number;
    chapter?: number;
    verse?: number;
    songId?: number;
    slideIndex?: number;
    text?: string;
    reference?: string;
    durationSec?: number;
    mediaId?: string;
  };
}

export interface SavedRunSheet {
  id: string;
  name: string;
  items: RunSheetItem[];
  updatedAt: number;
}

interface RunSheetStore {
  activeName: string;
  items: RunSheetItem[];
  currentIndex: number;
  savedSheets: SavedRunSheet[];
  setActiveName: (name: string) => void;
  addItem: (item: Omit<RunSheetItem, "id">) => void;
  removeItem: (id: string) => void;
  moveItem: (from: number, to: number) => void;
  updateNotes: (id: string, notes: string) => void;
  setCurrentIndex: (idx: number) => void;
  clearItems: () => void;
  saveCurrentSheet: (name?: string) => void;
  loadSheet: (id: string) => void;
  deleteSheet: (id: string) => void;
  replaceAll: (items: RunSheetItem[], savedSheets?: SavedRunSheet[]) => void;
}

function uid() {
  return `rs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const useRunSheet = create<RunSheetStore>()(
  persist(
    (set, get) => ({
      activeName: "Sunday Service",
      items: [],
      currentIndex: -1,
      savedSheets: [],

      setActiveName: (name) => set({ activeName: name }),

      addItem: (item) =>
        set((s) => ({
          items: [...s.items, { ...item, id: uid() }],
        })),

      removeItem: (id) =>
        set((s) => {
          const idx = s.items.findIndex((x) => x.id === id);
          const next = s.items.filter((x) => x.id !== id);
          let cur = s.currentIndex;
          if (idx >= 0 && idx < cur) cur--;
          else if (cur >= next.length) cur = next.length - 1;
          return { items: next, currentIndex: cur };
        }),

      moveItem: (from, to) =>
        set((s) => {
          if (from < 0 || to < 0 || from >= s.items.length || to >= s.items.length) return s;
          const next = [...s.items];
          const [moved] = next.splice(from, 1);
          next.splice(to, 0, moved);
          let cur = s.currentIndex;
          if (cur === from) cur = to;
          else if (from < cur && to >= cur) cur--;
          else if (from > cur && to <= cur) cur++;
          return { items: next, currentIndex: cur };
        }),

      updateNotes: (id, notes) =>
        set((s) => ({
          items: s.items.map((x) => (x.id === id ? { ...x, notes } : x)),
        })),

      setCurrentIndex: (idx) => set({ currentIndex: idx }),

      clearItems: () => set({ items: [], currentIndex: -1 }),

      saveCurrentSheet: (name) => {
        const s = get();
        const finalName = (name ?? s.activeName).trim() || "Sunday Service";
        const existing = s.savedSheets.find((sh) => sh.name.toLowerCase() === finalName.toLowerCase());
        const saved: SavedRunSheet = {
          id: existing?.id ?? uid(),
          name: finalName,
          items: s.items,
          updatedAt: Date.now(),
        };
        set({
          activeName: finalName,
          savedSheets: [saved, ...s.savedSheets.filter((sh) => sh.id !== saved.id)].slice(0, 30),
        });
      },

      loadSheet: (id) => {
        const sh = get().savedSheets.find((x) => x.id === id);
        if (!sh) return;
        set({ activeName: sh.name, items: sh.items, currentIndex: -1 });
      },

      deleteSheet: (id) =>
        set((s) => ({
          savedSheets: s.savedSheets.filter((x) => x.id !== id),
        })),

      replaceAll: (items, savedSheets) =>
        set((s) => ({
          items,
          savedSheets: savedSheets ?? s.savedSheets,
          currentIndex: -1,
        })),
    }),
    {
      name: "vision-run-sheet",
      storage: createJSONStorage(() => localStorage),
      version: 1,
    },
  ),
);
