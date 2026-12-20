/**
 * Songs store — Tamil-only. Persists favorites, user-created songs, and the
 * current query / selection. User-created songs are merged into the
 * searchable library via `setUserSongs(...)` whenever they change.
 */
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { buildSong, loadSongs, setUserSongs, getSongs, upsertSongInCacheAndDb, type Song } from "./loader";
import { updateSearchIndex, removeSearchIndex, markSearchIndexUpdated } from "./search";
import { updateWorkerSong, removeWorkerSong } from "./use-song-search-worker";

export interface SongFavorite {
  id: number;
  title: string;
  addedAt: number;
}

/** Minimal persisted shape — full Song objects are rebuilt on hydration so
 *  search indexes always match the current normalization rules. */
interface PersistedUserSong {
  id: number;
  title: string;
  content: string;
  scale?: string;
}

interface SongStore {
  query: string;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  favorites: SongFavorite[];
  userSongs: PersistedUserSong[];
  /** Currently opened song (drives the right-side slide pane). */
  selectedSongId: number | null;
  setQuery: (q: string) => void;
  ensureLoaded: () => Promise<void>;
  addFavorite: (fav: Omit<SongFavorite, "addedAt">) => void;
  removeFavorite: (id: number) => void;
  selectSong: (id: number | null) => void;
  /** Bring user song to the top of the Mine MRU list immediately. */
  touchUserSong: (id: number) => void;
  /** Create a new song. Returns the new id. */
  addUserSong: (s: Omit<PersistedUserSong, "id">) => number;
  /** Create OR override an existing song by id (used to edit library songs). */
  upsertUserSong: (s: PersistedUserSong) => void;
  updateUserSong: (id: number, patch: Partial<PersistedUserSong>) => void;
  removeUserSong: (id: number) => void;
}

function syncUserSongs(list: PersistedUserSong[]) {
  setUserSongs(list.map((u) => buildSong({ ...u, userCreated: true })));
}

// IDs for user songs start way above any library id and stay within 32-bit signed INTEGER range.
const USER_ID_BASE = 10_000_000;

function generateGlobalSongId(existing: PersistedUserSong[]): number {
  const used = new Set(existing.map((x) => x.id));
  // Fits comfortably in PostgreSQL INTEGER (<= 2,147,483,647) while avoiding cross-device collisions
  let candidate = USER_ID_BASE + Math.floor((Date.now() % 1_000_000) * 1000 + Math.random() * 1000);
  while (used.has(candidate)) {
    candidate += 1;
  }
  return candidate;
}

export const useSongsStore = create<SongStore>()(
  persist(
    (set, get) => ({
      query: "",
      loading: false,
      loaded: false,
      error: null,
      favorites: [],
      userSongs: [],
      selectedSongId: null,
      setQuery: (q) => set({ query: q }),
      ensureLoaded: async () => {
        if (get().loaded || get().loading) return;
        set({ loading: true, error: null });
        try {
          await loadSongs();
          // Re-register user songs once the library cache exists.
          syncUserSongs(get().userSongs);
          set({ loaded: true, loading: false });
        } catch (e) {
          set({ loading: false, error: (e as Error).message });
        }
      },
      addFavorite: (fav) =>
        set((s) => ({
          favorites: [
            { ...fav, addedAt: Date.now() },
            ...s.favorites.filter((f) => f.id !== fav.id),
          ].slice(0, 500),
        })),
      removeFavorite: (id) => set((s) => ({ favorites: s.favorites.filter((f) => f.id !== id) })),
      selectSong: (id) => {
        if (id == null) {
          set({ selectedSongId: null });
          return;
        }
        const state = get();
        const idx = state.userSongs.findIndex((u) => u.id === id);
        if (idx > 0) {
          const item = state.userSongs[idx];
          const next = [item, ...state.userSongs.filter((u) => u.id !== id)];
          syncUserSongs(next);
          set({ selectedSongId: id, userSongs: next });
        } else {
          set({ selectedSongId: id });
        }
      },
      touchUserSong: (id) => {
        const state = get();
        const idx = state.userSongs.findIndex((u) => u.id === id);
        if (idx > 0) {
          const item = state.userSongs[idx];
          const next = [item, ...state.userSongs.filter((u) => u.id !== id)];
          syncUserSongs(next);
          set({ userSongs: next });
        }
      },
      addUserSong: (s) => {
        const id = generateGlobalSongId(get().userSongs);
        const next = [{ ...s, id }, ...get().userSongs];
        set({ userSongs: next });
        const newSong = buildSong({ ...s, id, userCreated: true });
        syncUserSongs(next);
        updateSearchIndex(newSong);
        markSearchIndexUpdated(getSongs() || []);
        updateWorkerSong(newSong);
        void upsertSongInCacheAndDb({ id, title: s.title, content: s.content, scale: s.scale, userCreated: true });
        return id;
      },
      upsertUserSong: (s) => {
        const next = [s, ...get().userSongs.filter((u) => u.id !== s.id)];
        set({ userSongs: next });
        const updatedSong = buildSong({ ...s, userCreated: true });
        syncUserSongs(next);
        updateSearchIndex(updatedSong);
        markSearchIndexUpdated(getSongs() || []);
        updateWorkerSong(updatedSong);
        void upsertSongInCacheAndDb({ id: s.id, title: s.title, content: s.content, scale: s.scale, userCreated: true });
      },
      updateUserSong: (id, patch) => {
        const current = get().userSongs.find((u) => u.id === id);
        if (!current) return;
        const updated = { ...current, ...patch };
        const next = [updated, ...get().userSongs.filter((u) => u.id !== id)];
        set({ userSongs: next });
        const updatedSong = buildSong({ ...updated, userCreated: true });
        syncUserSongs(next);
        updateSearchIndex(updatedSong);
        markSearchIndexUpdated(getSongs() || []);
        updateWorkerSong(updatedSong);
        void upsertSongInCacheAndDb({
          id: updated.id,
          title: updated.title,
          content: updated.content,
          scale: updated.scale,
          userCreated: true,
        });
      },
      removeUserSong: (id) => {
        const next = get().userSongs.filter((u) => u.id !== id);
        set({ userSongs: next });
        syncUserSongs(next);
        removeSearchIndex(id);
        markSearchIndexUpdated(getSongs() || []);
        removeWorkerSong(id);
        if (get().selectedSongId === id) set({ selectedSongId: null });
      },
    }),
    {
      name: "vision-songs-store",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ favorites: s.favorites, userSongs: s.userSongs }),
      version: 2,
      onRehydrateStorage: () => (state) => {
        if (state?.userSongs?.length) syncUserSongs(state.userSongs);
      },
    },
  ),
);
