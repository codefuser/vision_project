import { Link, useRouterState } from "@tanstack/react-router";
import { VersoLynLogo } from "@/components/ui/VersoLynLogo";
import {
  FolderTree,
  ListVideo,
  MonitorPlay,
  Settings as SettingsIcon,
  Moon,
  Sun,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Keyboard,
  Code2,
  Route,
  Mail,
  History,
  Smartphone,
  Radio,
  ChevronDown,
  ExternalLink,
  Tv,
  LayoutTemplate,
  MonitorCheck,
  MonitorOff,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  getDisplayDiagnostics,
  requestScreenDetails,
  type ScreenInfo,
} from "@/lib/display/screen-manager";
import { memo, type ReactNode, useEffect, useRef, useState } from "react";
import { useSettings } from "@/stores/settings.store";
import { useProjection } from "@/stores/projection.store";
import { initLiveExtrasChannel, useLiveExtras } from "@/stores/live-extras.store";
import { projectionEngine } from "@/projection";
import { GlobalFavoritesPopover } from "@/components/GlobalFavoritesPopover";
import { AppStartupProvider } from "@/components/AppStartupProvider";
import { ShortcutTooltip } from "@/components/ShortcutTooltip";
import { useWorkspace } from "@/features/workspace/workspace.store";
import { WorkspaceViewMenu } from "@/features/workspace/WorkspaceViewMenu";
import { cn } from "@/lib/utils";
import { StartupScreen } from "@/components/StartupScreen";
import { useSessionHistory } from "@/features/history/session-history.store";
import { initBackupScheduler } from "@/lib/backup-scheduler";
import { useHostRemote } from "@/features/remote/remote-host.store";
import { RemoteControlDialog } from "@/features/remote/RemoteControlDialog";
import { useHostLiveQr } from "@/features/live-qr/live-qr-host.store";
import { LiveQrDialog } from "@/features/live-qr/components/LiveQrDialog";
import {
  useAuthStore,
  presenceTracker,
  ChurchBadge,
  AuthDialog,
  AuthScreen,
  AnnouncementPopup,
} from "@/features/auth";
const PRIMARY_NAV = [
  { to: "/library", label: "Library", icon: FolderTree, shortcutId: "nav.library" },
  { to: "/playlists", label: "Playlists", icon: ListVideo, shortcutId: "nav.playlists" },
  { to: "/history", label: "Service History", icon: History, shortcutId: "nav.history" },
  { to: "/project", label: "Project", icon: MonitorPlay, shortcutId: "nav.project" },
  { to: "/shortcuts", label: "Shortcuts", icon: Keyboard, shortcutId: "nav.shortcuts" },
] as const;

const DEVELOPER_NAV = [
  { to: "/developer-hub", label: "Developer", icon: Code2, shortcutId: "nav.developer-hub" },
  { to: "/roadmap", label: "Version History", icon: Route, shortcutId: "nav.roadmap" },
  { to: "/contact", label: "Contact", icon: Mail, shortcutId: "nav.contact" },
] as const;

const SETTINGS_NAV = {
  to: "/settings",
  label: "Settings",
  icon: SettingsIcon,
  shortcutId: "nav.settings",
} as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { settings, update } = useSettings();
  const { projectorOpen, openProjector, closeProjector, init } = useProjection();
  const collapsed = useWorkspace((s) => s.sidebarCollapsed);
  const setCollapsed = useWorkspace((s) => s.setSidebarCollapsed);
  const errorPageMode = useWorkspace((s) => s.errorPageMode);
  const activeSessionId = useSessionHistory((s) => s.activeSessionId);
  const { session, setDialogOpen } = useHostRemote();
  const {
    session: liveQrSession,
    isExpired: isLiveQrExpired,
    remainingTime: liveQrRemainingTime,
    setDialogOpen: setLiveQrDialogOpen,
  } = useHostLiveQr();
  const isLiveQrActive = Boolean(liveQrSession && !isLiveQrExpired);
  const isInitialized = useAuthStore((s) => s.isInitialized);
  const uiAccent = useLiveExtras((s) => s.uiAccent);
  const uiDensity = useLiveExtras((s) => s.uiDensity);
  const user = useAuthStore((s) => s.user);
  const profile = useAuthStore((s) => s.profile);
  const isAuth = Boolean(user || profile?.church_name);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (uiAccent === "default") document.documentElement.removeAttribute("data-accent");
    else document.documentElement.setAttribute("data-accent", uiAccent);
  }, [uiAccent]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.setAttribute("data-density", uiDensity);
  }, [uiDensity]);

  useEffect(() => {
    init();
    initLiveExtrasChannel();
    projectionEngine.bootstrap();
    initBackupScheduler();
    void useAuthStore.getState().init();
    presenceTracker.init();
  }, [init]);

  const [isHovered, setIsHovered] = useState(false);
  const hoverLeaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleMouseEnter = () => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      if (hoverLeaveTimerRef.current) {
        clearTimeout(hoverLeaveTimerRef.current);
        hoverLeaveTimerRef.current = null;
      }
      setIsHovered(true);
    }
  };

  const handleMouseLeave = () => {
    if (hoverLeaveTimerRef.current) {
      clearTimeout(hoverLeaveTimerRef.current);
    }
    hoverLeaveTimerRef.current = setTimeout(() => {
      setIsHovered(false);
    }, 120);
  };

  useEffect(() => {
    return () => {
      if (hoverLeaveTimerRef.current) {
        clearTimeout(hoverLeaveTimerRef.current);
      }
    };
  }, []);

  const isEffectiveCollapsed = collapsed && !isHovered;

  const cycleTheme = () => {
    const order: Array<typeof settings.theme> = ["light", "dark", "system"];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    void update({ theme: next });
  };

  const renderNavItem = (
    item: {
      to: string;
      label: string;
      icon: typeof FolderTree;
      shortcutId?: string;
    },
    badge?: React.ReactNode,
  ) => {
    const active = pathname === item.to || pathname.startsWith(item.to + "/");
    const Icon = item.icon;
    return (
      <NavItem
        key={item.to}
        item={item}
        active={active}
        icon={Icon}
        collapsed={isEffectiveCollapsed}
        badge={badge}
      />
    );
  };

  if (!isInitialized) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#080c16] text-white select-none">
        <div className="flex flex-col items-center gap-3 animate-pulse">
          <div className="h-12 w-12 rounded-2xl overflow-hidden shadow-lg shadow-blue-500/20 border border-blue-500/30">
            <VersoLynLogo className="h-full w-full" />
          </div>
          <div className="text-xs font-semibold tracking-wider uppercase text-slate-400">
            Initializing VersoLyn...
          </div>
        </div>
      </div>
    );
  }

  if (!isAuth) {
    return <AuthScreen />;
  }

  return (
    <StartupScreen onReady={() => {}}>
    <div className="flex h-screen bg-background text-foreground">
      {!errorPageMode && (
        <div
          className="relative shrink-0 select-none z-30"
          style={{ width: collapsed ? 56 : 224 }}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
        >
          <aside
            style={{ width: !collapsed || isHovered ? 224 : 56, willChange: "width" }}
            className={cn(
              "flex flex-col h-full overflow-hidden border-r border-border bg-sidebar transition-[width,box-shadow] duration-200 ease-out",
              collapsed && isHovered && "absolute top-0 bottom-0 left-0 z-40 shadow-2xl shadow-black/40 border-r border-border/80"
            )}
          >
            {/* Brand / toggle header — stable layout regardless of collapsed state */}
            <div className="flex h-14 shrink-0 items-center gap-2.5 overflow-hidden border-b border-sidebar-border px-2">
              <button
                type="button"
                onClick={collapsed ? () => setCollapsed(false) : undefined}
                aria-label={collapsed ? "Expand sidebar (keep open)" : "VersoLyn"}
                title={collapsed ? "Expand sidebar (keep open)" : "VersoLyn"}
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full p-0 bg-transparent transition-transform overflow-hidden",
                  collapsed ? "cursor-pointer hover:scale-105" : "cursor-default",
                )}
              >
                <VersoLynLogo className="h-full w-full rounded-full" />
              </button>

              <h1
                className={cn(
                  "min-w-0 flex-1 truncate whitespace-nowrap text-sm font-semibold tracking-tight text-sidebar-foreground transition-opacity duration-200",
                  isEffectiveCollapsed ? "pointer-events-none opacity-0" : "opacity-100",
                )}
              >
                VersoLyn
              </h1>
              <button
                type="button"
                onClick={() => setCollapsed(!collapsed)}
                title={collapsed ? "Keep sidebar open (Pin)" : "Collapse sidebar"}
                aria-label={collapsed ? "Keep sidebar open (Pin)" : "Collapse sidebar"}
                className={cn(
                  "inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-[opacity,colors] duration-200 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                  isEffectiveCollapsed ? "pointer-events-none opacity-0" : "opacity-100",
                )}
              >
                {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </button>
            </div>

            {/* Primary nav — icons always visible; labels fade with the effective state */}
            <nav className="flex-1 space-y-1 overflow-y-auto overflow-x-hidden p-2">
              {PRIMARY_NAV.map((item) => {
                // Attach a live recording dot to the History nav item
                const badge =
                  item.to === "/history" && activeSessionId ? (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-red-500"
                      title="Recording"
                      aria-label="Session recording"
                    />
                  ) : undefined;
                return renderNavItem(item, badge);
              })}
            </nav>

            {/* Developer Hub section */}
            <div className="overflow-hidden border-t border-sidebar-border/50 px-2 pt-1 pb-0">
              <div
                className={cn(
                  "mb-1 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/40 transition-opacity duration-200",
                  isEffectiveCollapsed ? "pointer-events-none opacity-0" : "opacity-100",
                )}
              >
                Developer
              </div>
              {DEVELOPER_NAV.map((item) => renderNavItem(item))}
            </div>

            {/* Pinned bottom: Settings */}
            <div className="overflow-hidden border-t border-sidebar-border/50 p-2">
              {renderNavItem(SETTINGS_NAV)}
              <div
                className={cn(
                  "mt-1 px-2.5 text-[10px] font-medium text-muted-foreground/40 transition-opacity duration-200 truncate",
                  isEffectiveCollapsed ? "pointer-events-none opacity-0" : "opacity-100",
                )}
              >
                VersoLyn
              </div>
            </div>
          </aside>
        </div>
      )}

      <div className="flex flex-1 flex-col overflow-hidden">
        <AppStartupProvider>
          {/* Integrated top bar — View dropdown on left (Project), projector + favorites + theme controls on right. */}
          <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 select-none">
            <div className="flex items-center gap-2">
              {(pathname === "/project" || pathname.startsWith("/project/")) && (
                <WorkspaceViewMenu />
              )}
            </div>
            <div className="flex items-center gap-2">
            <button
              onClick={() => setDialogOpen(true)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 cursor-pointer rounded-md border px-2 text-xs font-medium transition",
                session?.connectedDevices.length
                  ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25"
                  : session
                    ? "bg-amber-500/15 text-amber-400 border-amber-500/30 hover:bg-amber-500/25"
                    : "border-border/60 bg-background/40 text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
              title={
                session?.connectedDevices.length
                  ? `${session.connectedDevices.length} phone(s) connected`
                  : session
                    ? "Remote session active - waiting for device"
                    : "Remote Control via Mobile"
              }
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {session?.connectedDevices.length ? "Remote Connected" : "Remote Control"}
              </span>
              {session?.connectedDevices.length ? (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              ) : null}
            </button>
            <RemoteControlDialog />

            {/* Live Projection QR button (View-Only livestream) */}
            <button
              onClick={() => setLiveQrDialogOpen(true)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 cursor-pointer rounded-md border px-2 text-xs font-medium transition",
                isLiveQrActive
                  ? "bg-sky-500/15 text-sky-400 border-sky-500/30 hover:bg-sky-500/25"
                  : "border-border/60 bg-background/40 text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
              title={
                isLiveQrActive
                  ? `Live QR active (${liveQrRemainingTime} remaining) - Click to view/share`
                  : "Live Projection QR (View-Only)"
              }
            >
              <Radio className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {isLiveQrActive ? "Live QR Active" : "Live QR"}
              </span>
              {isLiveQrActive ? (
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse" />
              ) : null}
            </button>
            <LiveQrDialog />

            {/* Church Profile & Registration Badge */}
            <ChurchBadge />
            <AuthDialog />
            <AnnouncementPopup />

            <ProjectorToggleButton
              projectorOpen={projectorOpen}
              onToggle={() => (projectorOpen ? closeProjector() : void openProjector())}
              onOpenOnScreen={(screenId) => {
                if (typeof localStorage !== "undefined") {
                  localStorage.setItem("projector.preferredScreenId", screenId);
                }
                void openProjector(screenId);
              }}
              onClose={closeProjector}
            />
            <GlobalFavoritesPopover />
            <button
              onClick={cycleTheme}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition"
              aria-label="Toggle theme"
              title={`Theme: ${settings.theme}`}
            >
              {settings.theme === "dark" ? (
                <Moon className="h-4 w-4" />
              ) : settings.theme === "light" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Monitor className="h-4 w-4" />
              )}
            </button>
            </div>
          </header>
          <main className="flex-1 overflow-hidden">{children}</main>
        </AppStartupProvider>
      </div>
    </div></StartupScreen>
  );
}

const NavItem = memo(({
  item,
  active,
  icon: Icon,
  collapsed,
  badge,
}: {
  item: { to: string; label: string; shortcutId?: string };
  active: boolean;
  icon: typeof FolderTree;
  collapsed: boolean;
  badge?: React.ReactNode;
}) => {
  return (
    <ShortcutTooltip id={item.shortcutId ?? ""} label={item.label} side="right" disabled={!item.shortcutId}>
      <Link
        to={item.to}
        aria-label={item.label}
        className={cn(
          "relative flex h-9 cursor-pointer items-center gap-3 overflow-hidden rounded-md px-2.5 text-sm transition-colors duration-150",
          active
            ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-full before:bg-primary"
            : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
        )}
      >
        {/* Icon — with an absolute badge dot when sidebar is collapsed */}
        <span className="relative shrink-0">
          <Icon className="h-4 w-4" />
          {badge && collapsed && (
            <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-red-500" />
          )}
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate whitespace-nowrap transition-[opacity,transform] duration-200 ease-out",
            collapsed ? "pointer-events-none -translate-x-1 opacity-0" : "translate-x-0 opacity-100",
          )}
        >
          {item.label}
        </span>
        {/* Badge shown inline when sidebar is expanded */}
        {badge && !collapsed && (
          <span className="ml-auto shrink-0">{badge}</span>
        )}
      </Link>
    </ShortcutTooltip>
  );
});

function ProjectorToggleButton({
  projectorOpen,
  onToggle,
  onOpenOnScreen,
  onClose,
}: {
  projectorOpen: boolean;
  onToggle: () => void;
  onOpenOnScreen: (screenId: string) => void;
  onClose: () => void;
}) {
  const [screens, setScreens] = useState<ScreenInfo[]>([]);
  const [preferredId, setPreferredId] = useState<string | null>(() =>
    typeof localStorage !== "undefined"
      ? localStorage.getItem("projector.preferredScreenId")
      : null,
  );

  const loadScreens = (promptIfNeeded = false) => {
    void (async () => {
      if (promptIfNeeded) {
        await requestScreenDetails();
      }
      const diag = await getDisplayDiagnostics();
      setScreens(diag.all);
      if (typeof localStorage !== "undefined") {
        setPreferredId(localStorage.getItem("projector.preferredScreenId"));
      }
    })();
  };

  return (
    <div className="inline-flex items-center">
      <ShortcutTooltip
        id="projector.toggle"
        label={projectorOpen ? "Close Projector" : "Open Projector"}
      >
        <button
          onClick={onToggle}
          aria-label={projectorOpen ? "Close Projector" : "Open Projector"}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 cursor-pointer rounded-l-md px-2.5 text-xs font-semibold transition",
            projectorOpen
              ? "bg-destructive/15 text-destructive hover:bg-destructive/25"
              : "bg-primary text-primary-foreground hover:opacity-90",
          )}
        >
          <MonitorPlay className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {projectorOpen ? "Close Projector" : "Open Projector"}
          </span>
        </button>
      </ShortcutTooltip>
      <DropdownMenu onOpenChange={(open) => open && loadScreens(false)}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Projector output options"
            title="Projector & display options"
            className={cn(
              "inline-flex h-7 w-6 cursor-pointer items-center justify-center rounded-r-md border-l text-xs transition",
              projectorOpen
                ? "border-destructive/25 bg-destructive/15 text-destructive hover:bg-destructive/25"
                : "border-primary-foreground/20 bg-primary text-primary-foreground hover:opacity-90",
            )}
          >
            <ChevronDown className="h-3 w-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Projector Output
          </DropdownMenuLabel>
          <DropdownMenuItem onClick={onToggle} className="cursor-pointer gap-2 text-xs">
            {projectorOpen ? (
              <>
                <MonitorOff className="h-3.5 w-3.5 text-destructive" />
                <span>Close Projector</span>
              </>
            ) : (
              <>
                <MonitorPlay className="h-3.5 w-3.5 text-primary" />
                <span>Open Popup (Auto-Monitor)</span>
              </>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="cursor-pointer gap-2 text-xs">
            <a href="/project?projector=1" target="church-projector" rel="noopener">
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open in New Tab</span>
            </a>
          </DropdownMenuItem>
          {projectorOpen && (
            <DropdownMenuItem onClick={onClose} className="cursor-pointer gap-2 text-xs text-destructive">
              <MonitorOff className="h-3.5 w-3.5" />
              <span>Force Close Window</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Secondary Displays
          </DropdownMenuLabel>
          <DropdownMenuItem asChild className="cursor-pointer gap-2 text-xs">
            <a href="/stage" target="_blank" rel="noopener">
              <Tv className="h-3.5 w-3.5" />
              <span>Stage Confidence Monitor</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="cursor-pointer gap-2 text-xs">
            <a href="/lower-third" target="_blank" rel="noopener">
              <LayoutTemplate className="h-3.5 w-3.5" />
              <span>OBS Lower-Third Overlay</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="flex items-center justify-between text-[10px] uppercase tracking-wide text-muted-foreground">
            <span>Target Display</span>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                loadScreens(true);
              }}
              className="cursor-pointer text-[9px] font-semibold normal-case text-primary hover:underline"
            >
              Detect
            </button>
          </DropdownMenuLabel>
          {screens.length === 0 ? (
            <DropdownMenuItem
              onClick={() => loadScreens(true)}
              className="cursor-pointer gap-2 text-xs text-muted-foreground"
            >
              <MonitorCheck className="h-3.5 w-3.5" />
              <span>Detect connected displays…</span>
            </DropdownMenuItem>
          ) : (
            screens.map((sc) => (
              <DropdownMenuItem
                key={sc.id}
                onClick={() => {
                  setPreferredId(sc.id);
                  onOpenOnScreen(sc.id);
                }}
                className="cursor-pointer gap-2 text-xs"
              >
                <MonitorCheck
                  className={cn(
                    "h-3.5 w-3.5",
                    preferredId === sc.id ? "text-primary" : "opacity-40",
                  )}
                />
                <span className="flex-1 truncate">
                  {sc.label}
                  {sc.isPrimary ? " (Primary)" : ""}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {sc.width}×{sc.height}
                </span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
