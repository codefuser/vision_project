import { useState } from "react";
import { Sparkles, Save, Copy, RotateCcw, Search, Star, Download, FolderOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTextFormat } from "@/lib/text-format/store";
import { useThemeFavorites } from "@/stores/theme-favorites.store";
import { useCustomTemplates } from "@/stores/custom-templates.store";
import { TEMPLATE_PRESETS } from "@/lib/templates/presets";
import { applyTemplate, activeTemplateId } from "@/lib/templates/apply";
import { useWorkspace } from "@/features/workspace/workspace.store";
import { ThemeGalleryDialog } from "../ThemeGalleryDialog";
import { TemplatesStrip } from "../TemplatesStrip";
import { Toggle } from "./shared";

export function ThemeSection() {
  const groups = useTextFormat((s) => s.groups);
  const reset = useTextFormat((s) => s.reset);
  const saveCurrent = useCustomTemplates((s) => s.saveCurrent);
  const galleryOpen = useWorkspace((s) => s.galleryOpen);
  const setGalleryOpen = useWorkspace((s) => s.setGalleryOpen);
  const [activeId, setActiveId] = useState<string | null>(activeTemplateId());
  const activePreset = activeId ? (TEMPLATE_PRESETS.find((t) => t.id === activeId) ?? null) : null;

  const handleApply = (id: string) => {
    applyTemplate(id);
    setActiveId(id);
  };

  const handleSaveAsTemplate = () => {
    const name = prompt("Name this theme:");
    if (name?.trim()) {
      saveCurrent(name.trim());
    }
  };

  const handleDuplicate = () => {
    saveCurrent(`${activePreset?.name ?? "Untitled"} (Copy)`);
  };

  return (
    <div>
      <TemplatesStrip />

      {/* Single unified compact theme action row */}
      <div className="mt-1.5 flex items-center gap-1 px-3 pb-2">
        <button
          onClick={() => setGalleryOpen(true)}
          className="inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 text-[10px] font-semibold text-primary transition hover:bg-primary/20"
          title="Browse all 50+ themes"
        >
          <FolderOpen className="h-3 w-3" /> Browse All
        </button>
        <button
          onClick={() => handleSaveAsTemplate()}
          className="inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-md border border-border bg-background px-2 text-[10px] font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground"
          title="Save current style as theme"
        >
          <Save className="h-3 w-3" /> Save
        </button>
        <button
          onClick={handleDuplicate}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition hover:bg-accent hover:text-foreground"
          title="Duplicate active theme"
        >
          <Copy className="h-3 w-3" />
        </button>
        <button
          onClick={reset}
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border bg-background text-muted-foreground transition hover:bg-accent hover:text-foreground"
          title="Reset text formatting"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>

      {activePreset && (
        <div className="mt-2 rounded-md border border-primary/20 bg-primary/5 px-2.5 py-1.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3 w-3 text-primary" />
            <span className="flex-1 truncate text-[11px] font-medium">{activePreset.name}</span>
            <button
              onClick={() => handleApply(activePreset.id)}
              className="cursor-pointer rounded bg-primary px-2 py-0.5 text-[9px] font-medium text-primary-foreground transition hover:opacity-90"
            >
              Re-apply
            </button>
          </div>
          <div className="mt-0.5 text-[10px] text-muted-foreground">{activePreset.description}</div>
        </div>
      )}

      <ThemeGalleryDialog open={galleryOpen} onOpenChange={setGalleryOpen} />
    </div>
  );
}
