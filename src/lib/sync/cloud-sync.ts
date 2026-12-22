import { supabase } from "@/lib/supabase";
import { useBibleStore } from "@/lib/bible/store";
import { useSongsStore } from "@/lib/songs/store";
import { useBibleSearchQueue } from "@/stores/bible-search-queue.store";
import { useRunSheet } from "@/stores/run-sheet.store";
import { useSongMeta } from "@/stores/song-meta.store";
import { useLiveExtras } from "@/stores/live-extras.store";
import { useAuthStore } from "@/features/auth/auth.store";

export interface SyncSnapshot {
  schemaVersion: 1;
  exportedAt: number;
  bibleFavorites: ReturnType<typeof useBibleStore.getState>["favorites"];
  songFavorites: ReturnType<typeof useSongsStore.getState>["favorites"];
  bibleHistory: string[];
  bibleQueue: ReturnType<typeof useBibleSearchQueue.getState>["queue"];
  runSheetItems: ReturnType<typeof useRunSheet.getState>["items"];
  savedRunSheets: ReturnType<typeof useRunSheet.getState>["savedSheets"];
  songMeta: ReturnType<typeof useSongMeta.getState>["bySongId"];
  transition: ReturnType<typeof useLiveExtras.getState>["transition"];
  autoSplitLongVerses: boolean;
}

export function buildSyncSnapshot(): SyncSnapshot {
  const bs = useBibleStore.getState();
  const ss = useSongsStore.getState();
  const bsq = useBibleSearchQueue.getState();
  const rs = useRunSheet.getState();
  const sm = useSongMeta.getState();
  const le = useLiveExtras.getState();

  return {
    schemaVersion: 1,
    exportedAt: Date.now(),
    bibleFavorites: bs.favorites,
    songFavorites: ss.favorites,
    bibleHistory: bsq.searchHistory,
    bibleQueue: bsq.queue,
    runSheetItems: rs.items,
    savedRunSheets: rs.savedSheets,
    songMeta: sm.bySongId,
    transition: le.transition,
    autoSplitLongVerses: le.autoSplitLongVerses,
  };
}

export function applySyncSnapshot(snap: SyncSnapshot): void {
  if (!snap || typeof snap !== "object" || snap.schemaVersion !== 1) {
    throw new Error("Invalid snapshot format.");
  }
  if (Array.isArray(snap.bibleFavorites)) {
    useBibleStore.setState({ favorites: snap.bibleFavorites });
  }
  if (Array.isArray(snap.songFavorites)) {
    useSongsStore.setState({ favorites: snap.songFavorites });
  }
  if (Array.isArray(snap.bibleHistory) || Array.isArray(snap.bibleQueue)) {
    useBibleSearchQueue.setState({
      searchHistory: Array.isArray(snap.bibleHistory) ? snap.bibleHistory : [],
      queue: Array.isArray(snap.bibleQueue) ? snap.bibleQueue : [],
    });
  }
  if (Array.isArray(snap.runSheetItems)) {
    useRunSheet.getState().replaceAll(snap.runSheetItems, snap.savedRunSheets);
  }
  if (snap.songMeta && typeof snap.songMeta === "object") {
    useSongMeta.getState().replaceAll(snap.songMeta);
  }
  if (snap.transition) {
    useLiveExtras.getState().setTransition(snap.transition);
  }
  if (typeof snap.autoSplitLongVerses === "boolean") {
    useLiveExtras.getState().setAutoSplitLongVerses(snap.autoSplitLongVerses);
  }
}

export const SYNC_TABLE_SQL = `-- Optional Supabase table for VersoLyn team cloud sync
create table if not exists public.church_sync_snapshots (
  church_id text primary key,
  snapshot jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.church_sync_snapshots enable row level security;
create policy "Allow authenticated church sync" on public.church_sync_snapshots
  for all using (auth.role() = 'authenticated')
  with check (auth.role() = 'authenticated');`;

export async function pushSnapshotToCloud(): Promise<{ ok: boolean; error?: string; needsTable?: boolean }> {
  const auth = useAuthStore.getState();
  const churchId = auth.profile?.church_id ?? auth.user?.id;
  if (!churchId) return { ok: false, error: "Sign in to a church account first." };

  const snapshot = buildSyncSnapshot();
  try {
    const { error } = await supabase
      .from("church_sync_snapshots")
      .upsert({
        church_id: String(churchId),
        snapshot,
        updated_at: new Date().toISOString(),
      });
    if (error) {
      const needsTable = error.code === "42P01" || error.message?.includes("does not exist");
      return { ok: false, error: error.message, needsTable };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function pullSnapshotFromCloud(): Promise<{
  ok: boolean;
  snapshot?: SyncSnapshot;
  updatedAt?: string;
  error?: string;
  needsTable?: boolean;
}> {
  const auth = useAuthStore.getState();
  const churchId = auth.profile?.church_id ?? auth.user?.id;
  if (!churchId) return { ok: false, error: "Sign in to a church account first." };

  try {
    const { data, error } = await supabase
      .from("church_sync_snapshots")
      .select("snapshot, updated_at")
      .eq("church_id", String(churchId))
      .single();
    if (error) {
      const needsTable = error.code === "42P01" || error.message?.includes("does not exist");
      return { ok: false, error: error.message, needsTable };
    }
    return {
      ok: true,
      snapshot: data.snapshot as SyncSnapshot,
      updatedAt: data.updated_at as string,
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
