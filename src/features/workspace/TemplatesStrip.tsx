/**
 * Compact strip surfacing a few popular templates + a "Browse Gallery"
 * launcher and "Save current as template" shortcut. The full visual
 * gallery (with 50+ themes, live thumbnails, categories, large preview
 * and custom themes) lives in <ThemeGalleryDialog />.
 */
import { useEffect, useMemo, useState } from "react";
import { Sparkles, ChevronDown, ChevronUp, Check } from "lucide-react";
import { TEMPLATE_PRESETS } from "@/lib/templates/presets";
import { applyTemplate, activeTemplateId } from "@/lib/templates/apply";
import { useCustomTemplates } from "@/stores/custom-templates.store";
import { useWorkspace } from "@/features/workspace/workspace.store";
import { ThemeGalleryDialog } from "./ThemeGalleryDialog";
import { cn } from "@/lib/utils";

import { useThemeFavorites } from "@/stores/theme-favorites.store";

const QUICK_IDS = [
  "sunset",
  "aurora",
  "sunrise",
  "ocean",
  "galaxy",
];

export function TemplatesStrip() {
  const wsActiveTemplate = useWorkspace((s) => s.activeTemplateId);
  const wsThemesOpen = useWorkspace((s) => s.textFormatThemesOpen);
  const setTextFormatThemesOpen = useWorkspace((s) => s.setTextFormatThemesOpen);
  const setActiveTemplateId = useWorkspace((s) => s.setActiveTemplateId);
  const wsGalleryOpen = useWorkspace((s) => s.galleryOpen);
  const setGalleryOpen = useWorkspace((s) => s.setGalleryOpen);
  const [open, setOpen] = useState(() => wsThemesOpen);
  const [active, setActive] = useState<string | null>(wsActiveTemplate ?? activeTemplateId());
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const customCount = useCustomTemplates((s) => s.templates.length);
  const recents = useThemeFavorites((s) => s.recents);
  const customThemes = useCustomTemplates((s) => s.templates);

  const quick = useMemo(() => {
    // Combine recents with default quick IDs
    const allIds = Array.from(new Set([...recents, ...QUICK_IDS]));
    
    return allIds.map((id) => {
      // Check built-in themes
      const builtin = TEMPLATE_PRESETS.find((t) => t.id === id);
      if (builtin) return builtin;
      // Check custom themes
      const custom = customThemes.find((t) => t.id === id);
      if (custom) return custom;
      return null;
    }).filter((t): t is NonNullable<typeof t> => !!t).slice(0, 10);
  }, [recents, customThemes]);

  // Sync to workspace store
  useEffect(() => {
    setTextFormatThemesOpen(open);
  }, [open]);
  useEffect(() => {
    setActiveTemplateId(active);
  }, [active]);

  return (
    <div className="border-b border-border bg-muted/10">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground hover:bg-accent/40"
      >
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        <span>Themes</span>
        <span className="ml-1 rounded bg-muted px-1 text-[9px] normal-case tracking-normal">
          {TEMPLATE_PRESETS.length}
          {customCount > 0 ? ` +${customCount}` : ""}
        </span>
        {active && (
          <span className="ml-2 truncate text-[10px] font-medium normal-case tracking-normal text-primary">
            {TEMPLATE_PRESETS.find((t) => t.id === active)?.name ?? "Custom"}
          </span>
        )}
        <span className="ml-auto">
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </span>
      </button>
      {open && (
        <div className="px-3 pb-1.5 pt-1">
          <div className="flex gap-2 overflow-x-auto pb-0.5">
            {quick.map((t) => {
              const isActive = active === t.id;
              const bgStyle: React.CSSProperties = {
                background: t.background.gradient ?? t.background.color ?? "#000",
              };
              const textColor = t.text.color ?? "#ffffff";
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    applyTemplate(t.id);
                    setActive(t.id);
                  }}
                  onMouseEnter={() => setHoveredId(t.id)}
                  onMouseLeave={() => setHoveredId((prev) => (prev === t.id ? null : prev))}
                  title={`${t.name} — ${t.description}`}
                  className={cn(
                    "group relative flex w-[112px] shrink-0 cursor-pointer flex-col overflow-hidden rounded-md border text-left transition",
                    isActive
                      ? "border-primary ring-2 ring-primary/40"
                      : "border-border hover:border-primary/60",
                  )}
                >
                  <div className="relative flex h-12 items-center justify-center" style={bgStyle}>
                    {t.background.gradient && (
                      <div className="pointer-events-none absolute inset-0" style={{ background: t.background.gradient }} />
                    )}
                    <span
                      className="relative z-10 text-[18px] font-bold leading-none"
                      style={{
                        color: textColor,
                        fontFamily: t.text.fontFamily,
                        textShadow: t.text.shadow ? "0 1px 3px rgba(0,0,0,.6)" : undefined,
                      }}
                    >
                      Aa
                    </span>
                  </div>
                  <div className="flex items-center gap-1 bg-card px-1.5 py-1 text-[10px] font-medium">
                    <span className="truncate">{t.name}</span>
                    {isActive && <Check className="ml-auto h-3 w-3 shrink-0 text-primary" />}
                  </div>
                </button>
              );
            })}
          </div>
          {/* Safe theme audition box — preview before applying live */}
          {(() => {
            const previewPreset = hoveredId ? quick.find((q) => q.id === hoveredId) : null;
            if (!previewPreset) return null;
            return (
              <div
                className="relative mt-1.5 flex aspect-[16/7] w-full flex-col items-center justify-center overflow-hidden rounded-md border border-primary/40 px-3 text-center"
                style={{
                  background:
                    previewPreset.background.gradient ?? previewPreset.background.color ?? "#000",
                }}
              >
                <span className="absolute left-1.5 top-1 rounded bg-black/55 px-1.5 py-px text-[8px] font-bold uppercase tracking-wider text-white/90">
                  Preview · {previewPreset.name}
                </span>
                <span
                  className="text-[11px] font-semibold opacity-80"
                  style={{
                    color: previewPreset.perGroup?.reference?.color ?? previewPreset.text.color ?? "#fff",
                  }}
                >
                  யோவான் 3:16 · John 3:16
                </span>
                <span
                  className="mt-0.5 line-clamp-2 text-[13px] font-bold leading-snug"
                  style={{
                    color: previewPreset.text.color ?? "#ffffff",
                    fontFamily: previewPreset.text.fontFamily,
                    textShadow: previewPreset.text.shadow ? "0 1px 4px rgba(0,0,0,.7)" : undefined,
                  }}
                >
                  தேவன் தம்முடைய ஒரேபேறான குமாரனை…
                </span>
              </div>
            );
          })()}
        </div>
      )}
      <ThemeGalleryDialog
        open={wsGalleryOpen}
        onOpenChange={(v) => {
          setGalleryOpen(v);
          if (!v) setActive(activeTemplateId());
        }}
      />
    </div>
  );
}
