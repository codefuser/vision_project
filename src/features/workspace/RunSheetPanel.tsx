import { useState } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  GripVertical,
  Image as ImageIcon,
  ListOrdered,
  Megaphone,
  Music,
  Plus,
  Save,
  Send,
  Timer,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { useRunSheet, type RunSheetItem, type RunSheetItemKind } from "@/stores/run-sheet.store";
import { useLiveExtras } from "@/stores/live-extras.store";
import { useProjection } from "@/stores/projection.store";
import { logEvent } from "@/features/history/session-history.repo";
import { useSessionHistory } from "@/features/history/session-history.store";
import { projectVerseAt } from "@/lib/bible/project-ref";
import { getSongs } from "@/lib/songs/loader";
import { projectSongSlide } from "@/projection/adapters/song.adapter";
import { projectTextSlide } from "@/projection/adapters/text.adapter";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const KIND_META: Record<
  RunSheetItemKind,
  { icon: React.ComponentType<{ className?: string }>; badge: string; color: string }
> = {
  bible: { icon: BookOpen, badge: "Bible", color: "text-sky-400 bg-sky-500/15" },
  song: { icon: Music, badge: "Song", color: "text-purple-400 bg-purple-500/15" },
  text: { icon: Type, badge: "Text", color: "text-emerald-400 bg-emerald-500/15" },
  announcement: { icon: Megaphone, badge: "Announce", color: "text-amber-400 bg-amber-500/15" },
  countdown: { icon: Timer, badge: "Timer", color: "text-rose-400 bg-rose-500/15" },
  media: { icon: ImageIcon, badge: "Media", color: "text-cyan-400 bg-cyan-500/15" },
};

const ANNOUNCEMENT_TEMPLATES = [
  { label: "Welcome", title: "Welcome", text: "Welcome to our Sunday Worship Service!\nஉங்களை அன்புடன் வரவேற்கிறோம்" },
  { label: "Offering", title: "Tithes & Offerings", text: "God loves a cheerful giver — 2 Cor 9:7\nஉற்சாகமாய் கொடுக்கிறவனிடத்தில் தேவன் பிரியமாயிருக்கிறார்" },
  { label: "Communion", title: "Holy Communion", text: "Do this in remembrance of Me — 1 Cor 11:24" },
  { label: "Prayer", title: "Prayer Time", text: "Please bow your heads as we pray together" },
  { label: "Birthday", title: "Happy Birthday!", text: "May the Lord bless you and keep you — Num 6:24" },
];

function SortableCueRow({
  item,
  isActive,
  onExecute,
  onRemove,
}: {
  item: RunSheetItem;
  isActive: boolean;
  onExecute: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const meta = KIND_META[item.kind];
  const Icon = meta.icon;

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onExecute}
      className={cn(
        "flex cursor-pointer items-center gap-1.5 rounded-lg border p-2 transition-colors hover:border-primary/60",
        isActive ? "border-primary bg-primary/10" : "border-border bg-background/70",
        isDragging && "z-50 opacity-80 shadow-xl ring-1 ring-primary",
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        onClick={(e) => e.stopPropagation()}
        className="cursor-grab touch-none rounded p-0.5 text-muted-foreground/60 hover:text-foreground active:cursor-grabbing"
        title="Drag to reorder"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase",
          meta.color,
        )}
      >
        <Icon className="h-2.5 w-2.5" />
        {meta.badge}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-semibold">{item.title}</div>
        {item.subtitle && (
          <div className="line-clamp-1 text-[10px] text-muted-foreground">{item.subtitle}</div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-destructive"
          title="Remove"
        >
          <Trash2 className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onExecute();
          }}
          className="inline-flex h-5 items-center rounded bg-primary px-1.5 text-primary-foreground hover:opacity-90"
          title="Project cue"
        >
          <Send className="h-2.5 w-2.5" />
        </button>
      </div>
    </div>
  );
}

export function RunSheetPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const activeName = useRunSheet((s) => s.activeName);
  const items = useRunSheet((s) => s.items);
  const currentIndex = useRunSheet((s) => s.currentIndex);
  const savedSheets = useRunSheet((s) => s.savedSheets);
  const setActiveName = useRunSheet((s) => s.setActiveName);
  const addItem = useRunSheet((s) => s.addItem);
  const removeItem = useRunSheet((s) => s.removeItem);
  const moveItem = useRunSheet((s) => s.moveItem);
  const setCurrentIndex = useRunSheet((s) => s.setCurrentIndex);
  const clearItems = useRunSheet((s) => s.clearItems);
  const saveCurrentSheet = useRunSheet((s) => s.saveCurrentSheet);
  const loadSheet = useRunSheet((s) => s.loadSheet);
  const deleteSheet = useRunSheet((s) => s.deleteSheet);

  const [quickKind, setQuickKind] = useState<"announcement" | "countdown">("announcement");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickText, setQuickText] = useState("");
  const [quickMins, setQuickMins] = useState(5);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  if (!open) return null;

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i.id === active.id);
    const newIndex = items.findIndex((i) => i.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) moveItem(oldIndex, newIndex);
  };

  const executeItem = async (item: RunSheetItem, idx: number) => {
    setCurrentIndex(idx);
    const sid = useSessionHistory.getState().activeSessionId;
    if (sid) void logEvent(sid, "PLAYLIST_ADVANCED", `Run Sheet: ${item.title}`, { module: "runsheet" });
    const nextItem = items[idx + 1];
    useLiveExtras.getState().setNextSlidePreview(
      nextItem
        ? { label: nextItem.title, text: nextItem.subtitle || nextItem.payload.text || nextItem.title }
        : null,
    );

    if (item.kind === "bible" && item.payload.book != null && item.payload.chapter != null && item.payload.verse != null) {
      await projectVerseAt({
        book: item.payload.book,
        chapter: item.payload.chapter,
        verse: item.payload.verse,
      });
      toast.success(`Projected ${item.title}`);
      return;
    }

    if (item.kind === "song" && item.payload.songId != null) {
      const songs = getSongs();
      const song = songs?.find((s) => s.id === item.payload.songId);
      if (!song) {
        toast.error("Song not loaded yet — open Songs tab first.");
        return;
      }
      const slideIdx = item.payload.slideIndex ?? 0;
      projectSongSlide({
        songId: song.id,
        slideIndex: slideIdx,
        totalSlides: song.slides.length || 1,
        title: song.title,
        text: song.slides[slideIdx] ?? song.content,
      });
      toast.success(`Projected ${song.title}`);
      return;
    }

    if (item.kind === "countdown") {
      const secs = item.payload.durationSec ?? 300;
      useLiveExtras.getState().startCountdown(secs, item.title || "Service starts in", true);
      toast.success(`Countdown started (${Math.round(secs / 60)} min)`);
      return;
    }

    if (item.kind === "media" && item.payload.mediaId) {
      useProjection.getState().send({ type: "LOAD", mediaId: item.payload.mediaId });
      toast.success(`Projected ${item.title}`);
      return;
    }

    projectTextSlide({
      title: item.title,
      text: item.payload.text || item.title,
      slideIndex: 0,
      totalSlides: 1,
      itemId: item.id,
    });
    toast.success(`Projected ${item.title}`);
  };

  const step = (delta: number) => {
    if (items.length === 0) return;
    const nextIdx = Math.max(0, Math.min(items.length - 1, currentIndex + delta));
    const item = items[nextIdx];
    if (item) void executeItem(item, nextIdx);
  };

  const exportCueSheet = () => {
    if (items.length === 0) {
      toast.info("Run Sheet is empty");
      return;
    }
    const lines = [
      `${activeName} — Cue Sheet (${new Date().toLocaleDateString()})`,
      "=".repeat(48),
      "",
      ...items.map((it, idx) => {
        const sub = it.subtitle ? `  —  ${it.subtitle}` : "";
        return `${idx + 1}. [${it.kind.toUpperCase()}] ${it.title}${sub}`;
      }),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeName.toLowerCase().replace(/\s+/g, "-")}-cue-sheet.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Exported Run Sheet cue list");
  };

  const handleQuickAdd = () => {
    if (quickKind === "countdown") {
      const mins = Math.max(1, Math.min(180, quickMins || 5));
      addItem({
        kind: "countdown",
        title: quickTitle.trim() || "Service starts in",
        subtitle: `${mins} min countdown`,
        payload: { durationSec: mins * 60 },
      });
      setQuickTitle("");
      toast.success(`Added ${mins}m countdown`);
      return;
    }
    const text = quickText.trim() || quickTitle.trim();
    if (!text) return;
    addItem({
      kind: "announcement",
      title: quickTitle.trim() || "Announcement",
      subtitle: text.slice(0, 60),
      payload: { text },
    });
    setQuickTitle("");
    setQuickText("");
    toast.success("Added announcement cue");
  };

  return (
    <div className="fixed inset-y-10 right-0 z-40 flex w-[360px] max-w-[95vw] flex-col border-l border-border bg-card shadow-2xl">
      <div className="flex items-center justify-between border-b border-border bg-muted/30 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <ListOrdered className="h-4 w-4 shrink-0 text-primary" />
          <input
            value={activeName}
            onChange={(e) => setActiveName(e.target.value)}
            className="min-w-0 bg-transparent text-xs font-semibold outline-none focus:underline"
          />
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Export cue sheet (.txt)"
            onClick={exportCueSheet}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Save run sheet"
            onClick={() => {
              saveCurrentSheet();
              toast.success(`Saved "${activeName}"`);
            }}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Save className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Prev / Next Stepping Bar */}
      <div className="flex items-center justify-between border-b border-border bg-muted/15 px-3 py-1.5 text-xs">
        <span className="text-[11px] text-muted-foreground">
          {items.length ? `${Math.max(0, currentIndex + 1)} / ${items.length} cues` : "0 cues"} · Drag to sort
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={items.length === 0 || currentIndex <= 0}
            onClick={() => step(-1)}
            className="inline-flex h-7 cursor-pointer items-center gap-0.5 rounded border border-border bg-background px-2 text-[11px] hover:bg-accent disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Prev
          </button>
          <button
            type="button"
            disabled={items.length === 0 || currentIndex >= items.length - 1}
            onClick={() => step(1)}
            className="inline-flex h-7 cursor-pointer items-center gap-0.5 rounded bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            Next <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Add Announcement / Countdown + Templates */}
      <div className="space-y-1.5 border-b border-border bg-muted/10 p-2.5 text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setQuickKind("announcement")}
            className={cn(
              "cursor-pointer rounded px-2 py-0.5 text-[10px] font-medium transition",
              quickKind === "announcement"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground",
            )}
          >
            + Announcement
          </button>
          <button
            type="button"
            onClick={() => setQuickKind("countdown")}
            className={cn(
              "cursor-pointer rounded px-2 py-0.5 text-[10px] font-medium transition",
              quickKind === "countdown"
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground",
            )}
          >
            + Countdown
          </button>
        </div>

        {quickKind === "announcement" && (
          <div className="flex flex-wrap gap-1">
            {ANNOUNCEMENT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  addItem({
                    kind: "announcement",
                    title: tpl.title,
                    subtitle: tpl.text.split("\n")[0],
                    payload: { text: tpl.text },
                  });
                  toast.success(`Added "${tpl.label}" cue`);
                }}
                className="cursor-pointer rounded-full border border-border bg-background px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary/50 hover:text-foreground"
              >
                + {tpl.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder={quickKind === "countdown" ? "Service starts in" : "Custom title"}
            className="h-7 flex-1 rounded border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
          />
          {quickKind === "countdown" && (
            <input
              type="number"
              min={1}
              max={180}
              value={quickMins}
              onChange={(e) => setQuickMins(Number(e.target.value))}
              className="h-7 w-14 rounded border border-border bg-background px-2 text-[11px] outline-none focus:border-primary"
            />
          )}
          <button
            type="button"
            onClick={handleQuickAdd}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded bg-primary px-2 text-[11px] font-semibold text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-3 w-3" /> Add
          </button>
        </div>
        {quickKind === "announcement" && (
          <textarea
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            rows={2}
            placeholder="Message to project…"
            className="w-full rounded border border-border bg-background px-2 py-1 text-[11px] outline-none focus:border-primary"
          />
        )}
      </div>

      {/* Drag-and-Drop Cue List */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {items.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-muted-foreground">
            Add Bible verses, Songs, Announcements, or Countdown timers to run your entire Sunday service in order.
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              {items.map((item, idx) => (
                <SortableCueRow
                  key={item.id}
                  item={item}
                  isActive={idx === currentIndex}
                  onExecute={() => void executeItem(item, idx)}
                  onRemove={() => removeItem(item.id)}
                />
              ))}
            </SortableContext>
          </DndContext>
        )}
      </div>

      {/* Saved Sheets & Clear Footer */}
      <div className="space-y-1.5 border-t border-border bg-muted/20 p-2 text-[11px]">
        {savedSheets.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {savedSheets.slice(0, 6).map((sh) => (
              <span
                key={sh.id}
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px]"
              >
                <button
                  type="button"
                  onClick={() => loadSheet(sh.id)}
                  className="cursor-pointer hover:text-primary"
                >
                  {sh.name}
                </button>
                <button
                  type="button"
                  onClick={() => deleteSheet(sh.id)}
                  className="cursor-pointer text-muted-foreground hover:text-destructive"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-muted-foreground">Alt+[ Prev · Alt+] Next</span>
          {items.length > 0 && (
            <button
              type="button"
              onClick={clearItems}
              className="cursor-pointer text-[10px] text-destructive hover:underline"
            >
              Clear All
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
