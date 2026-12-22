import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  LayoutGrid,
  MonitorPlay,
  SlidersHorizontal,
  Type as TypeIcon,
} from "lucide-react";
import { useWorkspace, type PanelVisibility } from "./workspace.store";
import { useLiveExtras, type UiAccent } from "@/stores/live-extras.store";
import { cn } from "@/lib/utils";

const ACCENTS: { id: UiAccent; label: string; swatch: string }[] = [
  { id: "default", label: "Default", swatch: "bg-slate-200 border-slate-400" },
  { id: "blue", label: "Blue", swatch: "bg-blue-500 border-blue-400" },
  { id: "indigo", label: "Indigo", swatch: "bg-indigo-500 border-indigo-400" },
  { id: "emerald", label: "Emerald", swatch: "bg-emerald-500 border-emerald-400" },
  { id: "amber", label: "Gold", swatch: "bg-amber-400 border-amber-300" },
  { id: "rose", label: "Rose", swatch: "bg-rose-500 border-rose-400" },
];

const VIEW_ITEMS: {
  key: keyof PanelVisibility;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  shortcut: string;
}[] = [
  {
    key: "preview",
    label: "Preview",
    description: "Live preview window",
    icon: MonitorPlay,
    shortcut: "Alt+Shift+P",
  },
  {
    key: "textFormat",
    label: "Text",
    description: "Text & theme formatting",
    icon: TypeIcon,
    shortcut: "Alt+Shift+T",
  },
  {
    key: "tabs",
    label: "Tabs",
    description: "File Manager, Bible, Songs & Text",
    icon: LayoutGrid,
    shortcut: "Alt+Shift+W",
  },
];

export function WorkspaceViewMenu() {
  const visible = useWorkspace((s) => s.visible);
  const togglePanel = useWorkspace((s) => s.togglePanel);
  const uiAccent = useLiveExtras((s) => s.uiAccent);
  const setUiAccent = useLiveExtras((s) => s.setUiAccent);
  const uiDensity = useLiveExtras((s) => s.uiDensity);
  const setUiDensity = useLiveExtras((s) => s.setUiDensity);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleMouseEnter = () => {
    clearCloseTimer();
    setOpen(true);
  };

  const handleMouseLeave = () => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
    }, 150);
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition",
          open
            ? "bg-accent text-foreground"
            : "bg-muted text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
        title="Show or hide workspace windows"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span>View</span>
        <ChevronDown
          className={cn("h-3 w-3 opacity-70 transition-transform duration-150", open && "rotate-180")}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Workspace panels"
          className="absolute left-0 top-full z-50 pt-1.5"
        >
          <div className="w-64 rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-xl">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
              Windows
            </div>
            <div className="space-y-0.5">
              {VIEW_ITEMS.map((item) => {
                const Icon = item.icon;
                const isVisible = visible[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={isVisible}
                    onClick={() => togglePanel(item.key)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs transition",
                      isVisible
                        ? "bg-primary/10 text-foreground hover:bg-primary/15"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded border transition",
                        isVisible
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-transparent",
                      )}
                    >
                      <Check className="h-3 w-3" />
                    </span>
                    <Icon className={cn("h-3.5 w-3.5 shrink-0", isVisible && "text-primary")} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{item.label}</div>
                      <div className="truncate text-[10px] text-muted-foreground/75">
                        {item.description}
                      </div>
                    </div>
                    <kbd className="shrink-0 rounded border border-border bg-background/80 px-1 py-0.5 font-mono text-[9px] text-muted-foreground">
                      {item.shortcut}
                    </kbd>
                  </button>
                );
              })}
            </div>

            <div className="my-1.5 border-t border-border/60" />

            {/* Accent Color Swatches */}
            <div className="px-2 py-1">
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                Accent Color
              </div>
              <div className="flex items-center gap-1.5">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    title={a.label}
                    onClick={() => setUiAccent(a.id)}
                    className={cn(
                      "h-5 w-5 cursor-pointer rounded-full border transition hover:scale-110",
                      a.swatch,
                      uiAccent === a.id && "ring-2 ring-primary ring-offset-2 ring-offset-popover",
                    )}
                  />
                ))}
              </div>
            </div>

            {/* Density Toggle */}
            <div className="px-2 pt-1.5 pb-1">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                Density
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(["comfortable", "compact"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setUiDensity(d)}
                    className={cn(
                      "cursor-pointer rounded border px-2 py-1 text-[10px] font-medium capitalize transition",
                      uiDensity === d
                        ? "border-primary bg-primary/15 text-primary font-semibold"
                        : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
