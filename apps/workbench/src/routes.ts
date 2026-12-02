export type PageId =
  | "P01"
  | "P02"
  | "P03"
  | "P04"
  | "P05"
  | "P06"
  | "P07"
  | "P08"
  | "P09"
  | "P10"
  | "P11"
  | "P12"
  | "P13"
  | "P14"
  | "P15"
  | "P16"
  | "P17"
  | "P18"
  | "P19"
  | "P20"
  | "P21"
  | "P22"
  | "P23"
  | "P24"
  | "P25";

export type NavGroupId =
  "Explore" | "Protect" | "Test" | "Fix" | "Intelligence" | "Setup";

export interface SurfaceRoute {
  id: PageId;
  label: string;
  shortLabel: string;
  group: NavGroupId;
  route: string;
  aliases: string[];
  showInRail: boolean;
}

export const SURFACE_ROUTES: SurfaceRoute[] = [
  {
    id: "P01",
    label: "Workspace Overview",
    shortLabel: "Workspace",
    group: "Explore",
    route: "/",
    aliases: ["/overview", "/workspace"],
    showInRail: true,
  },
  {
    id: "P02",
    label: "Features & Explorer",
    shortLabel: "Features",
    group: "Explore",
    route: "/features",
    aliases: ["/explorer", "/app-explorer"],
    showInRail: true,
  },
  {
    id: "P03",
    label: "Application Graph",
    shortLabel: "Graph",
    group: "Explore",
    route: "/graph",
    aliases: ["/architecture-graph"],
    showInRail: true,
  },
  {
    id: "P04",
    label: "Live Inspector",
    shortLabel: "Inspector",
    group: "Explore",
    route: "/live-inspector",
    aliases: ["/inspector", "/dock"],
    showInRail: true,
  },
  {
    id: "P05",
    label: "Click to Code",
    shortLabel: "Click-to-Code",
    group: "Explore",
    route: "/click-to-code",
    aliases: ["/c2c"],
    showInRail: true,
  },

  {
    id: "P06",
    label: "Git Impact & Risks",
    shortLabel: "Changes",
    group: "Protect",
    route: "/impact-radar",
    aliases: ["/radar", "/impact", "/changes"],
    showInRail: true,
  },
  {
    id: "P07",
    label: "Behaviour Diff",
    shortLabel: "Diff",
    group: "Protect",
    route: "/behaviour-diff",
    aliases: ["/diff"],
    showInRail: true,
  },
  {
    id: "P08",
    label: "Regressions",
    shortLabel: "Regressions",
    group: "Protect",
    route: "/regressions",
    aliases: ["/issues", "/incidents"],
    showInRail: true,
  },
  {
    id: "P09",
    label: "Change Contracts",
    shortLabel: "Contracts",
    group: "Protect",
    route: "/contracts",
    aliases: ["/change-contracts"],
    showInRail: true,
  },
  {
    id: "P19",
    label: "Continuous Watch",
    shortLabel: "Watch",
    group: "Protect",
    route: "/watch",
    aliases: ["/continuous-watch"],
    showInRail: true,
  },

  {
    id: "P10",
    label: "Real User Simulator",
    shortLabel: "Simulator",
    group: "Test",
    route: "/simulator",
    aliases: ["/personas"],
    showInRail: true,
  },
  {
    id: "P11",
    label: "Tests",
    shortLabel: "Tests",
    group: "Test",
    route: "/tests",
    aliases: ["/test-registry"],
    showInRail: true,
  },
  {
    id: "P12",
    label: "Verification Runs",
    shortLabel: "Runs",
    group: "Test",
    route: "/verification",
    aliases: ["/runs", "/verify"],
    showInRail: true,
  },
  {
    id: "P20",
    label: "Execution Timeline",
    shortLabel: "Timeline",
    group: "Test",
    route: "/timeline",
    aliases: ["/trace"],
    showInRail: true,
  },

  {
    id: "P13",
    label: "Bug Time Machine",
    shortLabel: "Time Machine",
    group: "Fix",
    route: "/time-machine",
    aliases: ["/bisect", "/history-investigation"],
    showInRail: true,
  },
  {
    id: "P14",
    label: "Repair Arena",
    shortLabel: "Repair Arena",
    group: "Fix",
    route: "/repair-arena",
    aliases: ["/arena", "/patches"],
    showInRail: true,
  },
  {
    id: "P25",
    label: "Workflow Draft",
    shortLabel: "Draft",
    group: "Fix",
    route: "/draft",
    aliases: ["/workflow-editor"],
    showInRail: true,
  },

  {
    id: "P15",
    label: "Agent Context",
    shortLabel: "Context",
    group: "Intelligence",
    route: "/agent-context",
    aliases: ["/context-studio", "/prompt"],
    showInRail: true,
  },
  {
    id: "P16",
    label: "Evidence Passport",
    shortLabel: "Passport",
    group: "Intelligence",
    route: "/passport",
    aliases: ["/evidence-passport"],
    showInRail: true,
  },
  {
    id: "P17",
    label: "Release Intelligence",
    shortLabel: "Release",
    group: "Intelligence",
    route: "/release",
    aliases: ["/release-intelligence", "/readiness"],
    showInRail: true,
  },
  {
    id: "P21",
    label: "Evidence Detail",
    shortLabel: "Evidence",
    group: "Intelligence",
    route: "/evidence",
    aliases: ["/artifacts"],
    showInRail: true,
  },
  {
    id: "P18",
    label: "Settings",
    shortLabel: "Settings",
    group: "Intelligence",
    route: "/settings",
    aliases: ["/config", "/preferences"],
    showInRail: true,
  },
  {
    id: "P24",
    label: "Project Onboarding",
    shortLabel: "Onboarding",
    group: "Setup",
    route: "/onboarding",
    aliases: ["/setup", "/welcome"],
    showInRail: true,
  },
  {
    id: "P23",
    label: "Release Gate Detail",
    shortLabel: "Gate Detail",
    group: "Intelligence",
    route: "/release/gate",
    aliases: ["/gate-detail"],
    showInRail: false,
  },
];

export function resolveRouteToPage(pathname: string): {
  page: PageId;
  gateId?: string;
} {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean.startsWith("/release/gate/")) {
    return {
      page: "P23",
      gateId: decodeURIComponent(clean.slice("/release/gate/".length)),
    };
  }
  for (const r of SURFACE_ROUTES) {
    if (r.route === clean || r.aliases.includes(clean)) {
      return { page: r.id };
    }
  }
  return { page: "P01" };
}

export function getRouteForPage(page: PageId, gateId?: string): string {
  if (page === "P23" && gateId) {
    return `/release/gate/${encodeURIComponent(gateId)}`;
  }
  return SURFACE_ROUTES.find((r) => r.id === page)?.route || "/";
}
