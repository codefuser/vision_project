import { useEffect, useRef, useState } from "react";
import { Group, Panel, Separator, type PanelImperativeHandle } from "react-resizable-panels";
import { LivePreviewPanel } from "./LivePreviewPanel";
import { TextFormattingPanel } from "./TextFormattingPanel";
import { WorkspaceTabsPanel } from "./WorkspaceTabsPanel";
import { WorkspaceStatusBar } from "./WorkspaceStatusBar";
import { RunSheetPanel } from "./RunSheetPanel";
import { StageAndCountdownDialog } from "./StageAndCountdownDialog";
import { CloudSyncDialog } from "./CloudSyncDialog";
import { SermonNotesDialog } from "@/features/bible/SermonNotesDrawer";
import { FocusManagerProvider } from "./focus-manager";
import { useWorkspace, type PanelVisibility } from "./workspace.store";
import { useProjection } from "@/stores/projection.store";
import { formatCountdown, initLiveExtrasChannel, useLiveExtras } from "@/stores/live-extras.store";
import { startStageRelay } from "@/lib/sync/stage-relay";
import { cn } from "@/lib/utils";

/**
 * Dockable, resizable workspace for the Project page.
 *
 *   ┌──────────────────────┬──────────────────────┐
 *   │  Live Preview        │                      │
 *   ├──────────────────────┤   Workspace Tabs     │
 *   │  Text Formatting     │   (Media / Bible /   │
 *   │  (collapsible)       │    Songs / Text)     │
 *   └──────────────────────┴──────────────────────┘
 *
 * • Every divider is drag-resizable.
 * • Layout (panel sizes) persists via the workspace zustand store.
 * • Panel visibility, active tab, and the bottom-panel collapsed state
 *   persist via the workspace zustand store.
 * • The bottom Text Formatting panel is collapsible — when collapsed it
 *   shrinks to its header strip, handing all extra vertical space to the
 *   Live Preview while remaining one click from re-expansion.
 */
const TEXT_FORMAT_COLLAPSED_SIZE = 6;
const TEXT_FORMAT_DEFAULT_SIZE = 40;

const LEFT_MIN_WIDTH = 280;
const LEFT_MAX_WIDTH = 600;
const RIGHT_MIN_WIDTH = 320;
const TABS_COLLAPSED_WIDTH = 48;

export function ProjectionWorkspace() {
  const { visible, showPanel } = useWorkspace();
  const textFormatCollapsed = useWorkspace((s) => s.textFormatCollapsed);
  const setTextFormatCollapsed = useWorkspace((s) => s.setTextFormatCollapsed);
  const tabsCollapsed = useWorkspace((s) => s.tabsCollapsed);
  const leftPanelWidth = useWorkspace((s) => s.leftPanelWidth);
  const leftPanelLayout = useWorkspace((s) => s.leftPanelLayout) ?? undefined;
  const setLeftPanelWidth = useWorkspace((s) => s.setLeftPanelWidth);
  const setLeftPanelLayout = useWorkspace((s) => s.setLeftPanelLayout);
  const [isDraggingHorizontal, setIsDraggingHorizontal] = useState(false);
  const [runSheetOpen, setRunSheetOpen] = useState(false);
  const [stageDialogOpen, setStageDialogOpen] = useState(false);
  const [sermonNotesOpen, setSermonNotesOpen] = useState(false);
  const [cloudSyncOpen, setCloudSyncOpen] = useState(false);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  const init = useProjection((s) => s.init);
  const send = useProjection((s) => s.send);
  const textOverlay = useProjection((s) => s.state?.textOverlay ?? null);
  const countdown = useLiveExtras((s) => s.countdown);
  const pauseCountdown = useLiveExtras((s) => s.pauseCountdown);

  useEffect(() => {
    init();
    initLiveExtrasChannel();
    send({ type: "PING" });
    if (useLiveExtras.getState().relayActive) {
      startStageRelay();
    }
  }, [init, send]);

  // Automatically record projected text overlays for Alt+Z Recall Previous
  useEffect(() => {
    if (textOverlay && textOverlay.kind !== "announcement") {
      useLiveExtras.getState().pushRecall(textOverlay);
    }
  }, [textOverlay]);

  // Live countdown ticker when projecting countdown to the main projector
  useEffect(() => {
    if (!countdown.running || !countdown.projectToMain || !countdown.targetTs) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((countdown.targetTs! - Date.now()) / 1000));
      send({
        type: "LOAD_TEXT",
        overlay: {
          reference: countdown.label || "Service starts in",
          text: formatCountdown(rem),
          kind: "announcement",
        },
      });
      if (rem <= 0) {
        pauseCountdown();
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [countdown.running, countdown.projectToMain, countdown.targetTs, countdown.label, send, pauseCountdown]);

  const allHidden = !visible.preview && !visible.textFormat && !visible.tabs;
  const leftVisible = visible.preview || visible.textFormat;

  const leftLayout = visible.preview && visible.textFormat ? leftPanelLayout : undefined;

  const outerKey = `outer-${leftVisible ? 1 : 0}-${visible.tabs ? 1 : 0}-${tabsCollapsed ? "c" : "o"}`;
  const leftKey = `left-${visible.preview ? 1 : 0}-${visible.textFormat ? 1 : 0}`;
  const rightWidth = visible.tabs && tabsCollapsed ? TABS_COLLAPSED_WIDTH : undefined;

  // Drive the bottom panel size from the persisted collapsed flag.
  // CRITICAL: skip the very first reconcile pass. On mount, react-resizable-panels
  // applies our saved `defaultLayout` (e.g. preview 50%, text-format 50%). If we
  // immediately call expand()/collapse() here we override that saved geometry and
  // snap to defaultSize (text-format 40 / preview 60) — which manifested as
  // "Preview collapses, Text Formatting expands" on reload. We only act on
  // subsequent user-initiated toggles.
  const textFormatPanelRef = useRef<PanelImperativeHandle | null>(null);
  const didHydrateRef = useRef(false);
  useEffect(() => {
    if (!didHydrateRef.current) {
      didHydrateRef.current = true;
      return;
    }
    const p = textFormatPanelRef.current;
    if (!p) return;
    try {
      if (textFormatCollapsed && !p.isCollapsed()) p.collapse();
      if (!textFormatCollapsed && p.isCollapsed()) p.expand();
    } catch {
      /* panel handle not ready yet — next layout pass will reconcile */
    }
  }, [textFormatCollapsed, visible.textFormat, visible.preview]);

  const startHorizontalDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDraggingHorizontal(true);

    const updateWidth = (clientX: number) => {
      const workspace = workspaceRef.current;
      if (!workspace) return;
      const bounds = workspace.getBoundingClientRect();
      const reservedRightWidth =
        visible.tabs && tabsCollapsed ? TABS_COLLAPSED_WIDTH : visible.tabs ? RIGHT_MIN_WIDTH : 0;
      const maxLeftWidth = Math.min(
        LEFT_MAX_WIDTH,
        Math.max(LEFT_MIN_WIDTH, bounds.width - reservedRightWidth),
      );
      const nextWidth = Math.min(Math.max(clientX - bounds.left, LEFT_MIN_WIDTH), maxLeftWidth);
      setLeftPanelWidth(nextWidth);
    };

    updateWidth(event.clientX);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onPointerMove = (moveEvent: PointerEvent) => updateWidth(moveEvent.clientX);
    const stopDragging = () => {
      setIsDraggingHorizontal(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", stopDragging);
      window.removeEventListener("pointercancel", stopDragging);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", stopDragging, { once: true });
    window.addEventListener("pointercancel", stopDragging, { once: true });
  };

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <FocusManagerProvider>
      <div className="flex h-full min-h-0 flex-col bg-background">
        <div className="min-h-0 flex-1">
          {allHidden ? (
            <EmptyDock onShow={showPanel} visible={visible} />
          ) : (
            <div key={outerKey} ref={workspaceRef} className="flex h-full min-w-0 overflow-hidden">
              {leftVisible && (
                <div
                  data-workspace-left-panel
                  style={
                    visible.tabs
                      ? { width: leftPanelWidth, minWidth: LEFT_MIN_WIDTH }
                      : { minWidth: LEFT_MIN_WIDTH }
                  }
                  className={cn("h-full min-h-0 min-w-0", visible.tabs ? "shrink-0" : "flex-1")}
                >
                  {mounted && (
                    <Group
                      key={leftKey}
                      orientation="vertical"
                      className="h-full"
                      defaultLayout={leftLayout}
                      onLayoutChanged={(l) => {
                        if (visible.preview && visible.textFormat) setLeftPanelLayout(l);
                      }}
                    >
                      {visible.preview && (
                        <Panel id="preview" defaultSize={60} minSize={8} className="min-h-0">
                          <LivePreviewPanel />
                        </Panel>
                      )}
                      {visible.preview && visible.textFormat && (
                        <VHandle
                          onDoubleClick={() => {
                            setTextFormatCollapsed(false);
                            textFormatPanelRef.current?.resize(TEXT_FORMAT_DEFAULT_SIZE);
                          }}
                        />
                      )}
                      {visible.textFormat && (
                        <Panel
                          id="text-format"
                          panelRef={(handle) => {
                            textFormatPanelRef.current =
                              handle as typeof textFormatPanelRef.current;
                          }}
                          defaultSize={
                            textFormatCollapsed
                              ? TEXT_FORMAT_COLLAPSED_SIZE
                              : TEXT_FORMAT_DEFAULT_SIZE
                          }
                          minSize={6}
                          collapsible
                          collapsedSize={TEXT_FORMAT_COLLAPSED_SIZE}
                          onResize={(size) => {
                            const isCollapsed =
                              size.asPercentage <= TEXT_FORMAT_COLLAPSED_SIZE + 0.5;
                            if (isCollapsed !== textFormatCollapsed) {
                              setTextFormatCollapsed(isCollapsed);
                            }
                          }}
                          className="min-h-0"
                        >
                          <TextFormattingPanel />
                        </Panel>
                      )}
                    </Group>
                  )}
                </div>
              )}
              {leftVisible && visible.tabs && (
                <HHandle
                  onPointerDown={startHorizontalDrag}
                  onDoubleClick={() => setLeftPanelWidth(380)}
                  active={isDraggingHorizontal}
                />
              )}
              {visible.tabs && (
                <div
                  data-workspace-right-panel
                  style={
                    rightWidth
                      ? { width: rightWidth, minWidth: rightWidth }
                      : { minWidth: RIGHT_MIN_WIDTH }
                  }
                  className={cn(
                    "h-full min-h-0 min-w-0 overflow-hidden",
                    rightWidth ? "shrink-0" : "flex-1",
                  )}
                >
                  <WorkspaceTabsPanel />
                </div>
              )}
            </div>
          )}
        </div>

        <WorkspaceStatusBar
          runSheetOpen={runSheetOpen}
          onToggleRunSheet={() => setRunSheetOpen((v) => !v)}
          onOpenStageControls={() => setStageDialogOpen(true)}
          onOpenSermonNotes={() => setSermonNotesOpen(true)}
          onOpenCloudSync={() => setCloudSyncOpen(true)}
        />

        <RunSheetPanel open={runSheetOpen} onClose={() => setRunSheetOpen(false)} />
        <StageAndCountdownDialog open={stageDialogOpen} onOpenChange={setStageDialogOpen} />
        <SermonNotesDialog open={sermonNotesOpen} onOpenChange={setSermonNotesOpen} />
        <CloudSyncDialog open={cloudSyncOpen} onOpenChange={setCloudSyncOpen} />
      </div>
    </FocusManagerProvider>
  );
}

function HHandle({
  onPointerDown,
  onDoubleClick,
  active,
}: {
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onDoubleClick?: () => void;
  active: boolean;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      title="Drag to resize · Double-click to reset"
      className={cn(
        "group relative w-1.5 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-primary/35",
        active && "bg-primary/60",
      )}
    >
      <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-primary/70" />
    </div>
  );
}
function VHandle({ onDoubleClick }: { onDoubleClick?: () => void }) {
  return (
    <Separator
      onDoubleClick={onDoubleClick}
      title="Drag to resize · Double-click to reset"
      className="group relative h-1.5 bg-transparent transition-colors data-[separator-state=hover]:bg-primary/35 data-[separator-state=drag]:bg-primary/60 hover:bg-primary/35"
    >
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border transition-colors group-hover:bg-primary/70" />
    </Separator>
  );
}

function EmptyDock({
  onShow,
  visible,
}: {
  onShow: (k: keyof PanelVisibility) => void;
  visible: PanelVisibility;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground">
      <div>All panels are collapsed.</div>
      <div className="flex flex-wrap justify-center gap-2">
        {!visible.preview && (
          <button
            onClick={() => onShow("preview")}
            className="cursor-pointer rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
          >
            Show Preview
          </button>
        )}
        {!visible.textFormat && (
          <button
            onClick={() => onShow("textFormat")}
            className="cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-accent"
          >
            Show Text Formatting
          </button>
        )}
        {!visible.tabs && (
          <button
            onClick={() => onShow("tabs")}
            className="cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-accent"
          >
            Show Workspace Tabs
          </button>
        )}
      </div>
    </div>
  );
}
