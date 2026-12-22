import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { get as idbGet, set as idbSet, del as idbDel } from "idb-keyval";
import type { BibleData } from "@/lib/bible/loader";

export interface CustomBibleVersion {
  id: string;
  name: string;
  lang: "en" | "ta";
  verseCount: number;
  importedAt: number;
}

interface BibleVersionsStore {
  versions: CustomBibleVersion[];
  activeCustomId: string | null;
  setActiveCustomId: (id: string | null) => void;
  importVersion: (name: string, lang: "en" | "ta", data: BibleData) => Promise<CustomBibleVersion>;
  removeVersion: (id: string) => Promise<void>;
  loadVersionData: (id: string) => Promise<BibleData | null>;
}

const KEY_PREFIX = "vp_custom_bible_";

function countVerses(data: BibleData): number {
  let n = 0;
  for (const chs of data) {
    if (!chs) continue;
    for (const vs of chs) {
      if (!vs) continue;
      for (const v of vs) {
        if (v) n++;
      }
    }
  }
  return n;
}

export const useBibleVersions = create<BibleVersionsStore>()(
  persist(
    (set, get) => ({
      versions: [],
      activeCustomId: null,
      setActiveCustomId: (id) => set({ activeCustomId: id }),
      importVersion: async (name, lang, data) => {
        const id = `vb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const meta: CustomBibleVersion = {
          id,
          name: name.trim() || "Custom Bible",
          lang,
          verseCount: countVerses(data),
          importedAt: Date.now(),
        };
        await idbSet(`${KEY_PREFIX}${id}`, data);
        set((s) => ({
          versions: [meta, ...s.versions],
        }));
        return meta;
      },
      removeVersion: async (id) => {
        await idbDel(`${KEY_PREFIX}${id}`);
        set((s) => ({
          versions: s.versions.filter((v) => v.id !== id),
          activeCustomId: s.activeCustomId === id ? null : s.activeCustomId,
        }));
      },
      loadVersionData: async (id) => {
        const exists = get().versions.some((v) => v.id === id);
        if (!exists) return null;
        const data = await idbGet<BibleData>(`${KEY_PREFIX}${id}`);
        return data ?? null;
      },
    }),
    {
      name: "vision-bible-versions",
      storage: createJSONStorage(() => localStorage),
      version: 1,
    },
  ),
);

/**
 * Parse an uploaded JSON or CSV Bible file into VersoLyn's BibleData shape
 * (`string[bookIndex][chapterIndex][verseIndex]`).
 */
export function parseBibleFile(content: string, filename: string): BibleData {
  const data: BibleData = Array.from({ length: 66 }, () => []);
  const ensureSlot = (b: number, c: number, v: number, text: string) => {
    if (b < 0 || b >= 66 || c < 0 || v < 0 || !text) return;
    if (!data[b][c]) data[b][c] = [];
    data[b][c][v] = text.trim();
  };

  if (filename.toLowerCase().endsWith(".json")) {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      // Support 3D array [book][chapter][verse] OR flat row array [{book, chapter, verse, text}]
      if (parsed.length > 0 && Array.isArray(parsed[0])) {
        return parsed as BibleData;
      }
      for (const row of parsed) {
        if (!row || typeof row !== "object") continue;
        const b = Number(row.book ?? row.book_id ?? row.b ?? 0);
        const isOneBased = row.book_id != null || b >= 1 && b <= 66 && !parsed.some((r: { book?: number }) => r?.book === 0);
        const bIdx = isOneBased ? b - 1 : b;
        const cIdx = Number(row.chapter ?? row.c ?? 1) - 1;
        const vIdx = Number(row.verse ?? row.versecount ?? row.v ?? 1) - 1;
        const text = String(row.text ?? row.content ?? row.verse_text ?? "");
        ensureSlot(bIdx, cIdx, vIdx, text);
      }
      return data;
    }
    throw new Error("Unsupported JSON format. Expected 3D array or array of {book, chapter, verse, text}.");
  }

  // CSV format: book,chapter,verse,text (supports header row)
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const startIdx = lines[0]?.toLowerCase().includes("chapter") ? 1 : 0;
  let zeroBased = false;
  for (let i = startIdx; i < Math.min(lines.length, startIdx + 20); i++) {
    const firstCol = lines[i].split(",")[0]?.replace(/^"|"$/g, "").trim();
    if (firstCol === "0") {
      zeroBased = true;
      break;
    }
  }
  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^"?(\d+)"?\s*,\s*"?(\d+)"?\s*,\s*"?(\d+)"?\s*,\s*(.+)$/);
    if (!m) continue;
    const bIdx = zeroBased ? Number(m[1]) : Number(m[1]) - 1;
    const cIdx = Number(m[2]) - 1;
    const vIdx = Number(m[3]) - 1;
    const text = m[4].replace(/^"|"$/g, "").replace(/""/g, '"');
    ensureSlot(bIdx, cIdx, vIdx, text);
  }
  return data;
}
