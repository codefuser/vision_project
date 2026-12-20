/**
 * In-memory ring buffer of projected content.
 *
 * Persistence (Dexie / IndexedDB) and the History UI ship in a later phase.
 * For Phase 1 we expose the architecture so any future module can call
 * `getHistory()` or subscribe to `HISTORY_APPENDED` events from the bus.
 */
import { uid } from "@/lib/uid";
import type { HistoryEntry, ProjectionContent } from "./content.types";
import { projectionEvents } from "./event-bus";
import { logger } from "@/lib/logger";

const MAX_ENTRIES = 200;

class HistoryBuffer {
  private entries: HistoryEntry[] = [];
  private listeners = new Set<(entries: readonly HistoryEntry[]) => void>();

  append(content: ProjectionContent): HistoryEntry {
    const meta: Record<string, unknown> = { ...content.metadata };
    if (content.type === "bible_verse" && meta.book !== undefined && meta.chapter !== undefined && meta.verse !== undefined) {
      meta.verseData = { book: meta.book, chapter: meta.chapter, verse: meta.verse };
    } else if (content.type === "song_slide") {
      const body = content.body as { songId?: string; slideIndex?: number; lines?: string[] };
      const songId = Number(meta.songId ?? body.songId);
      const slideIndex = Number(meta.slideIndex ?? body.slideIndex ?? 0);
      const totalSlides = Number(meta.totalSlides ?? 1);
      const title = content.title.replace(/\s*\(slide\s*\d+\)$/i, "");
      if (!Number.isNaN(songId)) {
        meta.slideInput = {
          songId,
          slideIndex,
          totalSlides,
          title,
          text: (body.lines || []).join("\n"),
        };
      }
    } else if (content.type === "image" || content.type === "video") {
      const body = content.body as { mediaId?: string };
      meta.mediaId = body.mediaId ?? content.source.refId;
    } else if (content.type === "live_text") {
      const body = content.body as { text?: string };
      meta.textInput = {
        itemId: String(meta.itemId ?? content.id),
        slideIndex: Number(meta.slideIndex ?? 0),
        totalSlides: Number(meta.totalSlides ?? 1),
        title: String(meta.title ?? content.title),
        text: body.text ?? "",
      };
    }

    const entry: HistoryEntry = {
      id: uid(),
      contentId: content.id,
      type: content.type,
      title: content.title,
      sourceModule: content.source.module,
      projectedAt: Date.now(),
      metadata: meta,
    };
    // Collapse consecutive duplicates of the same logical item.
    const last = this.entries[0];
    if (last && last.contentId === entry.contentId && entry.projectedAt - last.projectedAt < 1500) {
      return last;
    }
    this.entries = [entry, ...this.entries].slice(0, MAX_ENTRIES);
    projectionEvents.emit({ type: "HISTORY_APPENDED", entry });
    this.notify();
    return entry;
  }

  list(): readonly HistoryEntry[] {
    return this.entries;
  }

  clear(): void {
    if (!this.entries.length) return;
    this.entries = [];
    this.notify();
  }

  subscribe(fn: (entries: readonly HistoryEntry[]) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn(this.entries);
      } catch (err) {
        logger.error("[history] subscriber error", err);
      }
    }
  }
}

export const projectionHistory = new HistoryBuffer();
