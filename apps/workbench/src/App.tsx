import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Command } from "cmdk";
import {
  Activity,
  Layers,
  PlayCircle,
  Settings as SettingsIcon,
  Sun,
  Moon,
  ShieldCheck,
  FileCode,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ChevronRight,
  Search,
  Compass,
  Eye,
  Crosshair,
  Radar,
  GitCompare,
  History,
  FileCheck,
  UserCheck,
  Award,
  Cpu,
  Shield,
  Clock,
  Archive,
  Sliders,
  Code2,
  Rocket,
} from "lucide-react";
import {
  LazyMotion,
  domAnimation,
  MotionConfig,
  AnimatePresence,
  m,
} from "motion/react";
import { apiFetch, extractSessionToken, subscribeEventsStream } from "./api";
import {
  PageId,
  SURFACE_ROUTES,
  resolveRouteToPage,
  getRouteForPage,
} from "./routes";
import { FeatureItem, InspectorDetails, ProjectInfo, RunItem } from "./types";
import { SurfaceErrorBoundary, ErrorBanner } from "./components/Primitives";
import {
  SurfaceP01Overview,
  SurfaceP02Features,
  SurfaceP03Graph,
  SurfaceP04Inspector,
  SurfaceP05ClickToCode,
} from "./surfaces/ExploreSurfaces";
import {
  SurfaceP06Radar,
  SurfaceP07Diff,
  SurfaceP08Regressions,
  SurfaceP09Contracts,
  SurfaceP19Watch,
} from "./surfaces/ProtectSurfaces";
import {
  SurfaceP10Simulator,
  SurfaceP11Tests,
  SurfaceP12Verification,
  SurfaceP13TimeMachine,
  SurfaceP14RepairArena,
  SurfaceP20Timeline,
  SurfaceP25Draft,
} from "./surfaces/TestFixSurfaces";
import {
  SurfaceP15AgentContext,
  SurfaceP16Passport,
  SurfaceP17Release,
  SurfaceP18Settings,
  SurfaceP21Evidence,
  SurfaceP23GateDetail,
  SurfaceP24Onboarding,
} from "./surfaces/IntelligenceSurfaces";

const ICON_BY_PAGE: Record<PageId, any> = {
  P01: Compass,
  P02: Layers,
  P03: Activity,
  P04: Crosshair,
  P05: Code2,
  P06: Radar,
  P07: GitCompare,
  P08: AlertTriangle,
  P09: FileCheck,
  P10: UserCheck,
  P11: PlayCircle,
  P12: CheckCircle2,
  P13: History,
  P14: Award,
  P15: Cpu,
  P16: ShieldCheck,
  P17: Shield,
  P18: SettingsIcon,
  P19: Eye,
  P20: Clock,
  P21: Archive,
  P22: Search,
  P23: Shield,
  P24: Rocket,
  P25: FileCode,
};

export function App() {
  const initialRoute = resolveRouteToPage(
    typeof window !== "undefined" ? window.location.pathname : "/",
  );
  const [activePage, setActivePage] = useState<PageId>(initialRoute.page);
  const [selectedGateId, setSelectedGateId] = useState<string>(
    initialRoute.gateId || "U-52",
  );

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [isProfessional, setIsProfessional] = useState(true);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("fl_theme");
      if (saved === "dark" || saved === "light") return saved;
      if (window.matchMedia?.("(prefers-color-scheme: dark)")?.matches) {
        return "dark";
      }
    }
    return "light";
  });

  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1120 : true,
  );
  const [inspectorWidth, setInspectorWidth] = useState(340);
  const [inspector, setInspector] = useState<InspectorDetails | null>(null);
  const draggingSepRef = useRef(false);

  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const lastFocusRef = useRef<HTMLElement | null>(null);

  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [connected, setConnected] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [features, setFeatures] = useState<FeatureItem[]>([]);
  const [runs, setRuns] = useState<RunItem[]>([]);
  const [notice, setNotice] = useState<{
    kind: "info" | "success" | "error";
    message: string;
  } | null>(null);
  const fetchGenRef = useRef(0);
  const layoutLoadedForRef = useRef<string | null>(null);

  const notify = useCallback(
    (kind: "info" | "success" | "error", message: string) => {
      setNotice({ kind, message });
    },
    [],
  );

  const navigate = useCallback((page: PageId, gateId?: string) => {
    setActivePage(page);
    if (gateId) setSelectedGateId(gateId);
    setMobileRailOpen(false);
    const nextUrl = getRouteForPage(page, gateId);
    if (typeof window !== "undefined" && window.location.pathname !== nextUrl) {
      window.history.pushState({ page, gateId }, "", nextUrl);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const resolved = resolveRouteToPage(window.location.pathname);
      setActivePage(resolved.page);
      if (resolved.gateId) setSelectedGateId(resolved.gateId);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("fl_theme", theme);
    }
  }, [theme]);

  const loadWorkspaceData = useCallback(async (signal?: AbortSignal) => {
    const gen = ++fetchGenRef.current;
    extractSessionToken();
    const projRes = await apiFetch<ProjectInfo>("/api/v1/project", { signal });
    if (gen !== fetchGenRef.current || projRes.error?.code === "ABORTED") {
      return;
    }
    if (!projRes.ok || !projRes.data) {
      setConnected(false);
      setLoadError(projRes.error?.message || "LocalServer unavailable");
      setProject(null);
      setFeatures([]);
      setRuns([]);
      return;
    }
    setConnected(true);
    setLoadError(null);
    setProject(projRes.data);

    const [featRes, runsRes] = await Promise.all([
      apiFetch<FeatureItem[]>("/api/v1/features", { signal }),
      apiFetch<RunItem[]>("/api/v1/runs", { signal }),
    ]);
    if (gen !== fetchGenRef.current) return;
    if (featRes.ok && Array.isArray(featRes.data)) setFeatures(featRes.data);
    if (runsRes.ok && Array.isArray(runsRes.data)) setRuns(runsRes.data);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadWorkspaceData(controller.signal);
    return () => controller.abort();
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!project?.id || typeof window === "undefined") return;
    const key = `fl_layout:${project.id}`;
    if (layoutLoadedForRef.current !== project.id) {
      layoutLoadedForRef.current = project.id;
      try {
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (typeof parsed.railCollapsed === "boolean")
            setRailCollapsed(parsed.railCollapsed);
          if (typeof parsed.isProfessional === "boolean")
            setIsProfessional(parsed.isProfessional);
          if (typeof parsed.inspectorWidth === "number") {
            setInspectorWidth(
              Math.max(260, Math.min(480, parsed.inspectorWidth)),
            );
          }
        }
      } catch {
        // ignore corrupted layout store
      }
    } else {
      window.localStorage.setItem(
        key,
        JSON.stringify({ railCollapsed, isProfessional, inspectorWidth }),
      );
    }
  }, [project?.id, railCollapsed, isProfessional, inspectorWidth]);

  useEffect(() => {
    if (!connected) return;
    const unsubscribe = subscribeEventsStream((evName) => {
      if (
        evName === "run_completed" ||
        evName === "job_updated" ||
        evName === "watch_stabilized" ||
        evName === "collector_spans"
      ) {
        loadWorkspaceData();
      }
    });
    return unsubscribe;
  }, [connected, loadWorkspaceData]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!draggingSepRef.current) return;
      const next = Math.max(260, Math.min(480, window.innerWidth - e.clientX));
      setInspectorWidth(next);
    };
    const onPointerUp = () => {
      draggingSepRef.current = false;
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      setInspectorOpen(window.innerWidth > 1120);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        lastFocusRef.current = document.activeElement as HTMLElement | null;
        setPaletteQuery("");
        setIsPaletteOpen((prev) => !prev);
      } else if (e.key === "Escape" && mobileRailOpen) {
        setMobileRailOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileRailOpen]);

  const navGroups = useMemo(() => {
    const order = [
      "Explore",
      "Protect",
      "Test",
      "Fix",
      "Intelligence",
      "Setup",
    ] as const;
    return order.map((group) => ({
      label: group,
      items: SURFACE_ROUTES.filter((r) => r.group === group && r.showInRail),
    }));
  }, []);

  const handleToggleSidebar = () => {
    if (typeof window !== "undefined" && window.innerWidth <= 768) {
      setMobileRailOpen((prev) => !prev);
    } else {
      setRailCollapsed((prev) => !prev);
    }
  };

  const handleSeparatorKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setInspectorWidth((w) => Math.min(480, w + 16));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setInspectorWidth((w) => Math.max(260, w - 16));
    } else if (e.key === "Home") {
      e.preventDefault();
      setInspectorWidth(420);
    } else if (e.key === "End") {
      e.preventDefault();
      setInspectorWidth(320);
    }
  };

  const handleInspect = useCallback((details: InspectorDetails) => {
    setInspector(details);
    setInspectorOpen(true);
  }, []);

  const handlePaletteSelect = (pageId: PageId) => {
    navigate(pageId);
    setIsPaletteOpen(false);
    lastFocusRef.current?.focus();
  };

  const sharedProps = {
    project,
    connected,
    isProfessional,
    onNavigate: navigate,
    onInspect: handleInspect,
    onNotify: notify,
    onRefreshProject: loadWorkspaceData,
  };

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <Tooltip.Provider delayDuration={300}>
          <div className="fl-shell">
            <header className="fl-topbar">
              <div className="fl-row">
                <button
                  onClick={handleToggleSidebar}
                  aria-label="Toggle Sidebar"
                  title="Toggle Sidebar"
                  className="fl-icon-btn"
                >
                  <Compass size={18} />
                </button>

                <span className="fl-wordmark">FeatureLens</span>

                <span className="fl-project-crumb fl-crumb-sep">/</span>
                <span className="fl-project-crumb">
                  {project?.projectDir || "Local Workspace"}
                </span>
              </div>

              <div className="fl-row">
                <button
                  onClick={() => {
                    lastFocusRef.current =
                      document.activeElement as HTMLElement | null;
                    setPaletteQuery("");
                    setIsPaletteOpen(true);
                  }}
                  data-testid="p22.searchPalette"
                  aria-label="Quick Search"
                  className="fl-search-trigger"
                >
                  <Search size={14} />
                  <span className="fl-search-label">
                    Search project, gates, runs...
                  </span>
                  <kbd className="fl-search-kbd">Ctrl+K</kbd>
                </button>

                <button
                  onClick={() => setIsProfessional(!isProfessional)}
                  aria-label="Toggle Essential or Professional mode"
                  className={`fl-mode-btn ${isProfessional ? "is-active" : ""}`}
                >
                  <Sliders size={14} />
                  <span>{isProfessional ? "Professional" : "Essential"}</span>
                </button>

                <button
                  onClick={() => {
                    setRailCollapsed(false);
                    setInspectorWidth(340);
                    setIsProfessional(true);
                    if (project?.id && typeof window !== "undefined") {
                      window.localStorage.removeItem(`fl_layout:${project.id}`);
                    }
                    notify("info", "Workbench layout reset to defaults.");
                  }}
                  aria-label="Reset Layout"
                  title="Reset workspace panes"
                  className="fl-btn fl-btn-xs"
                >
                  Reset Layout
                </button>

                <button
                  onClick={() => setInspectorOpen((prev) => !prev)}
                  aria-label="Open Inspector"
                  title="Toggle Source Inspector"
                  className="fl-icon-btn"
                >
                  <Eye size={16} />
                </button>

                <button
                  onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                  aria-label="Toggle theme"
                  className="fl-icon-btn"
                >
                  {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
                </button>
              </div>
            </header>

            <div className="fl-body">
              <nav
                className={`fl-rail ${railCollapsed ? "is-collapsed" : ""} ${mobileRailOpen ? "is-mobile-open" : ""}`}
                aria-label="Primary navigation"
              >
                <div className="fl-rail-inner">
                  {navGroups.map((group) => (
                    <div key={group.label}>
                      {!railCollapsed && (
                        <div className="fl-rail-group-label">{group.label}</div>
                      )}
                      <div className="fl-rail-items">
                        {group.items.map((item) => {
                          const isActive = activePage === item.id;
                          const IconComponent =
                            ICON_BY_PAGE[item.id] || Compass;
                          return (
                            <button
                              key={item.id}
                              onClick={() => navigate(item.id)}
                              aria-label={item.shortLabel}
                              aria-current={isActive ? "page" : undefined}
                              className={`fl-nav-btn ${isActive ? "is-active" : ""}`}
                            >
                              {isActive && (
                                <m.span
                                  layoutId="fl-rail-active-pill"
                                  className="fl-nav-active-pill"
                                  transition={{
                                    duration: 0.16,
                                    ease: [0.16, 1, 0.3, 1],
                                  }}
                                />
                              )}
                              <IconComponent
                                size={16}
                                className="fl-shrink-0"
                              />
                              {!railCollapsed && (
                                <span className="fl-nav-label">
                                  {item.shortLabel}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </nav>

              <main className="fl-main">
                {loadError && !connected && (
                  <ErrorBanner
                    message={`Backend unreachable: ${loadError}`}
                    onRetry={() => loadWorkspaceData()}
                  />
                )}
                <div aria-live="polite">
                  <AnimatePresence>
                    {notice && (
                      <m.div
                        key="fl-notice"
                        role="status"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{
                          duration: 0.14,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        className={`fl-notice fl-notice--${notice.kind}`}
                      >
                        <span>{notice.message}</span>
                        <button
                          onClick={() => setNotice(null)}
                          aria-label="Dismiss notice"
                          className="fl-icon-btn"
                        >
                          Dismiss
                        </button>
                      </m.div>
                    )}
                  </AnimatePresence>
                </div>

                <m.div
                  key={activePage}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className="fl-stack-lg"
                >
                  <SurfaceErrorBoundary
                    surfaceKey={activePage}
                    onReset={() => navigate("P01")}
                  >
                    {activePage === "P01" && (
                      <SurfaceP01Overview
                        {...sharedProps}
                        features={features}
                        runs={runs}
                      />
                    )}
                    {activePage === "P02" && (
                      <SurfaceP02Features
                        {...sharedProps}
                        features={features}
                      />
                    )}
                    {activePage === "P03" && (
                      <SurfaceP03Graph {...sharedProps} />
                    )}
                    {activePage === "P04" && (
                      <SurfaceP04Inspector {...sharedProps} />
                    )}
                    {activePage === "P05" && (
                      <SurfaceP05ClickToCode {...sharedProps} />
                    )}
                    {activePage === "P06" && (
                      <SurfaceP06Radar {...sharedProps} />
                    )}
                    {activePage === "P07" && (
                      <SurfaceP07Diff {...sharedProps} />
                    )}
                    {activePage === "P08" && (
                      <SurfaceP08Regressions {...sharedProps} />
                    )}
                    {activePage === "P09" && (
                      <SurfaceP09Contracts {...sharedProps} />
                    )}
                    {activePage === "P10" && (
                      <SurfaceP10Simulator {...sharedProps} />
                    )}
                    {activePage === "P11" && (
                      <SurfaceP11Tests {...sharedProps} />
                    )}
                    {activePage === "P12" && (
                      <SurfaceP12Verification {...sharedProps} runs={runs} />
                    )}
                    {activePage === "P13" && (
                      <SurfaceP13TimeMachine
                        {...sharedProps}
                        features={features}
                      />
                    )}
                    {activePage === "P14" && (
                      <SurfaceP14RepairArena {...sharedProps} />
                    )}
                    {activePage === "P15" && (
                      <SurfaceP15AgentContext {...sharedProps} />
                    )}
                    {activePage === "P16" && (
                      <SurfaceP16Passport {...sharedProps} />
                    )}
                    {activePage === "P17" && (
                      <SurfaceP17Release {...sharedProps} />
                    )}
                    {activePage === "P18" && (
                      <SurfaceP18Settings
                        {...sharedProps}
                        theme={theme}
                        onThemeChange={setTheme}
                      />
                    )}
                    {activePage === "P19" && (
                      <SurfaceP19Watch {...sharedProps} />
                    )}
                    {activePage === "P20" && (
                      <SurfaceP20Timeline {...sharedProps} runs={runs} />
                    )}
                    {activePage === "P21" && (
                      <SurfaceP21Evidence {...sharedProps} />
                    )}
                    {activePage === "P23" && (
                      <SurfaceP23GateDetail
                        {...sharedProps}
                        gateId={selectedGateId}
                      />
                    )}
                    {activePage === "P24" && (
                      <SurfaceP24Onboarding {...sharedProps} />
                    )}
                    {activePage === "P25" && (
                      <SurfaceP25Draft {...sharedProps} features={features} />
                    )}
                  </SurfaceErrorBoundary>
                </m.div>
              </main>

              {isProfessional && inspectorOpen && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize Inspector"
                  aria-valuenow={inspectorWidth}
                  aria-valuemin={260}
                  aria-valuemax={480}
                  tabIndex={0}
                  onPointerDown={() => {
                    draggingSepRef.current = true;
                  }}
                  onKeyDown={handleSeparatorKeyDown}
                  className="fl-separator"
                />
              )}

              <aside
                aria-label="Inspector"
                className={`fl-inspector ${!inspectorOpen ? "is-closed" : ""}`}
                style={{
                  width:
                    inspectorOpen && isProfessional
                      ? `${inspectorWidth}px`
                      : inspectorOpen
                        ? "280px"
                        : "48px",
                }}
              >
                <div className="fl-row-between-center">
                  {inspectorOpen && (
                    <h2 className="fl-label-xs">Source Inspector</h2>
                  )}
                  <button
                    onClick={() => setInspectorOpen(!inspectorOpen)}
                    aria-label="Toggle Inspector"
                    className="fl-icon-btn"
                  >
                    <XCircle size={16} />
                  </button>
                </div>

                {inspectorOpen &&
                  (inspector ? (
                    <div className="fl-stack-md">
                      <div>
                        <h3 className="fl-title-sm">{inspector.title}</h3>
                        <span className="fl-secondary-sm">
                          {inspector.kind}
                        </span>
                      </div>

                      <div>
                        <span
                          className={`fl-badge ${inspector.provenance === "OBSERVED" ? "fl-badge--pass" : "fl-badge--unknown"}`}
                        >
                          Provenance: {inspector.provenance}
                        </span>
                      </div>

                      {inspector.sourceFile && (
                        <div className="fl-code-box">
                          {inspector.sourceFile}
                          {inspector.sourceLine
                            ? `:${inspector.sourceLine}`
                            : ""}
                          {inspector.sourceCol ? `:${inspector.sourceCol}` : ""}
                        </div>
                      )}

                      {inspector.details && (
                        <div className="fl-secondary-sm">
                          {inspector.details}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="fl-muted-md">
                      Select a feature, graph node, or marker to inspect.
                    </div>
                  ))}
              </aside>
            </div>

            <footer className="fl-statusbar">
              <div className="fl-row-lg">
                <span className="fl-row-sm">
                  <span
                    className={`fl-status-dot ${connected ? "is-pass" : "is-warn"}`}
                  />
                  {connected
                    ? "LocalServer Connected"
                    : "LocalServer Disconnected"}
                </span>
                <span>
                  Trust:{" "}
                  {project?.trust?.approved
                    ? `Approved (${project.trust.fingerprint?.slice(0, 8)})`
                    : "Untrusted"}
                </span>
              </div>

              <div className="fl-row-wrap-gap3">
                <span>SQLite v3 Schema</span>
                <span className="tabular-nums">
                  {features.length} Feature(s)
                </span>
              </div>
            </footer>

            {/* P22 Command Palette via @radix-ui/react-dialog + cmdk */}
            <Dialog.Root
              open={isPaletteOpen}
              onOpenChange={(open) => {
                setIsPaletteOpen(open);
                if (!open) {
                  setTimeout(() => lastFocusRef.current?.focus(), 0);
                }
              }}
            >
              <Dialog.Portal>
                <Dialog.Overlay className="fl-dialog-overlay" />
                <Dialog.Content
                  aria-label="Command Palette"
                  className="fl-dialog-content"
                >
                  <Dialog.Title className="fl-sr-only">
                    Command Palette
                  </Dialog.Title>
                  <Dialog.Description className="fl-sr-only">
                    Fuzzy search across FeatureLens surfaces, features, runs,
                    and actions.
                  </Dialog.Description>
                  <Command label="Command Palette">
                    <div className="fl-cmdk-input-wrap">
                      <Search size={16} className="fl-muted-sm" />
                      <Command.Input
                        autoFocus
                        value={paletteQuery}
                        onValueChange={setPaletteQuery}
                        placeholder="Type a page, feature, run, or action..."
                        className="fl-cmdk-input"
                      />
                      <kbd className="fl-search-kbd">ESC</kbd>
                    </div>
                    <Command.List className="fl-cmdk-list">
                      <Command.Empty className="fl-cmdk-empty">
                        No matching pages, features, or actions found.
                      </Command.Empty>

                      <Command.Group
                        heading="Surfaces"
                        className="fl-cmdk-group"
                      >
                        {SURFACE_ROUTES.filter(
                          (r) => r.id !== "P22" && r.id !== "P23",
                        ).map((r) => {
                          const Icon = ICON_BY_PAGE[r.id] || Compass;
                          return (
                            <Command.Item
                              key={`page:${r.id}`}
                              value={`${r.id} ${r.label} ${r.group} ${r.route}`}
                              onSelect={() => handlePaletteSelect(r.id)}
                              className="fl-cmdk-item"
                            >
                              <Icon size={16} />
                              <div className="fl-flex-1">
                                <div className="fl-title-sm">{r.label}</div>
                                <div className="fl-muted-sm">
                                  {r.group} · {r.route}
                                </div>
                              </div>
                              <ChevronRight size={14} />
                            </Command.Item>
                          );
                        })}
                      </Command.Group>

                      {features.length > 0 && (
                        <Command.Group
                          heading="Features"
                          className="fl-cmdk-group"
                        >
                          {features.map((f) => (
                            <Command.Item
                              key={`feat:${f.id}`}
                              value={`feature ${f.name} ${f.description || ""}`}
                              onSelect={() => handlePaletteSelect("P02")}
                              className="fl-cmdk-item"
                            >
                              <Layers size={16} />
                              <div className="fl-flex-1">
                                <div className="fl-title-sm">{f.name}</div>
                                <div className="fl-muted-sm">
                                  {f.description || f.id}
                                </div>
                              </div>
                              <ChevronRight size={14} />
                            </Command.Item>
                          ))}
                        </Command.Group>
                      )}

                      {runs.length > 0 && (
                        <Command.Group
                          heading="Recent Runs"
                          className="fl-cmdk-group"
                        >
                          {runs.slice(0, 8).map((r) => (
                            <Command.Item
                              key={`run:${r.id}`}
                              value={`run ${r.id} ${r.status} ${r.mode}`}
                              onSelect={() => handlePaletteSelect("P20")}
                              className="fl-cmdk-item"
                            >
                              <Clock size={16} />
                              <div className="fl-flex-1">
                                <div className="fl-title-sm">
                                  Run {r.id.slice(0, 12)} ({r.status})
                                </div>
                                <div className="fl-muted-sm">
                                  {r.mode} ·{" "}
                                  {new Date(r.created_at).toLocaleString()}
                                </div>
                              </div>
                              <ChevronRight size={14} />
                            </Command.Item>
                          ))}
                        </Command.Group>
                      )}

                      <Command.Group
                        heading="Actions"
                        className="fl-cmdk-group"
                      >
                        <Command.Item
                          value="action toggle theme dark light"
                          onSelect={() => {
                            setTheme(theme === "dark" ? "light" : "dark");
                            setIsPaletteOpen(false);
                          }}
                          className="fl-cmdk-item"
                        >
                          {theme === "dark" ? (
                            <Sun size={16} />
                          ) : (
                            <Moon size={16} />
                          )}
                          <span>
                            Switch to {theme === "dark" ? "Light" : "Dark"}{" "}
                            Theme
                          </span>
                        </Command.Item>
                        <Command.Item
                          value="action inspect bisect time machine"
                          onSelect={() => handlePaletteSelect("P13")}
                          className="fl-cmdk-item"
                        >
                          <History size={16} />
                          <span>Open Bug Time Machine (Git Bisect)</span>
                        </Command.Item>
                      </Command.Group>
                    </Command.List>
                  </Command>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </Tooltip.Provider>
      </MotionConfig>
    </LazyMotion>
  );
}

export default App;
