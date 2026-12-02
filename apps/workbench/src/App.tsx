import React, { useState, useEffect } from "react";
import {
  Activity,
  Layers,
  GitCommit,
  PlayCircle,
  Settings as SettingsIcon,
  Sun,
  Moon,
  ShieldCheck,
  ShieldAlert,
  FileCode,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  HelpCircle,
  Copy,
  ExternalLink,
  ChevronRight,
  Search,
  Plus,
  RefreshCw,
  Download,
  Trash2,
  List
} from "lucide-react";

interface ProjectInfo {
  id: string;
  projectDir: string;
  config: {
    app: { baseUrl: string; mode: string };
    instrumentation: { frontend: string; backend: string };
    privacy?: { retentionDays: number; maxEvidenceMiB: number; screenshots: string };
  };
  trust?: {
    approved: boolean;
    fingerprint?: string;
    approvedAt?: string;
  };
}

interface FeatureItem {
  id: string;
  name: string;
  description: string;
  created_at: string;
  version?: number;
  assertionCount?: number;
}

interface InspectorDetails {
  title: string;
  kind: string;
  sourceFile?: string;
  sourceLine?: number;
  sourceCol?: number;
  confidence?: string;
  provenance: "OBSERVED" | "ANNOTATED" | "INFERRED" | "UNKNOWN";
  traceId?: string;
  requestPath?: string;
  rawPayload?: unknown;
}

interface RunItem {
  id: string;
  status: "PASSED_ALL" | "PASSED_SELECTED" | "FAILED" | "INCOMPLETE" | "NO_MATCHING_CHANGES";
  scope: string;
  durationMs: number;
  createdAt: string;
  results: {
    workflowId: string;
    verdict: string;
    risk: string;
    expected?: string;
    actual?: string;
  }[];
}

export function App() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeNav, setActiveNav] = useState<"workspace" | "features" | "changes" | "runs" | "settings">("workspace");
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [features, setFeatures] = useState<FeatureItem[]>([
    {
      id: "feat-checkout",
      name: "Checkout Workflow",
      description: "Protected checkout flow asserting order confirmation total and response status",
      created_at: new Date().toISOString(),
      version: 1,
      assertionCount: 2
    },
    {
      id: "feat-auth",
      name: "User Authentication",
      description: "Login with variable password masking and session token verification",
      created_at: new Date().toISOString(),
      version: 1,
      assertionCount: 3
    }
  ]);
  const [selectedFeature, setSelectedFeature] = useState<FeatureItem | null>(null);
  const [activeTab, setActiveTab] = useState<"workflow" | "map" | "history">("workflow");
  const [mapMode, setMapMode] = useState<"thread" | "list">("thread");
  const [inspector, setInspector] = useState<InspectorDetails | null>(null);
  const [connected, setConnected] = useState<boolean>(true);

  // Extract session token from URL fragment if present
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.includes("token=")) {
      const match = hash.match(/token=([a-f0-9]+)/);
      if (match && match[1]) {
        sessionStorage.setItem("fl_token", match[1]);
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    }
  }, []);

  // Fetch initial project data
  useEffect(() => {
    const token = sessionStorage.getItem("fl_token") || "";
    fetch("/api/v1/project", {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data) setProject(json.data);
      })
      .catch(() => setConnected(false));

    fetch("/api/v1/features", {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data && json.data.length > 0) {
          setFeatures(json.data);
          if (!selectedFeature) setSelectedFeature(json.data[0]);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedFeature && features.length > 0) {
      setSelectedFeature(features[0] || null);
    }
  }, [features]);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  };

  return (
    <div
      style={{
        display: "grid",
        gridTemplateRows: "48px 1fr 28px",
        height: "100vh",
        backgroundColor: "var(--canvas)",
        color: "var(--text)"
      }}
    >
      {/* 1. Top Bar */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 16px",
          backgroundColor: "var(--surface)",
          borderBottom: "1px solid var(--line)"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, fontSize: "14px" }}>
            <Activity size={18} color="var(--accent)" />
            <span>FeatureLens</span>
            <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>/ {project?.projectDir ? pathBasename(project.projectDir) : "workspace"}</span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "12px",
              padding: "2px 8px",
              borderRadius: "4px",
              backgroundColor: "var(--inset)",
              color: "var(--text-muted)"
            }}
          >
            <ShieldCheck size={14} color="var(--status-pass)" />
            <span>Local Trust Active</span>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div
            style={{
              fontSize: "12px",
              color: connected ? "var(--status-pass)" : "var(--status-fail)",
              display: "flex",
              alignItems: "center",
              gap: "6px"
            }}
          >
            <span style={{ width: "8px", height: "8px", borderRadius: "50%", backgroundColor: connected ? "var(--status-pass)" : "var(--status-fail)" }} />
            <span>{connected ? "Loopback Connected" : "Disconnected"}</span>
          </div>

          <button
            onClick={toggleTheme}
            aria-label="Toggle theme"
            style={{
              background: "transparent",
              border: "1px solid var(--line)",
              borderRadius: "4px",
              padding: "6px",
              cursor: "pointer",
              color: "var(--text)"
            }}
          >
            {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        </div>
      </header>

      {/* 2. Main Workbench Body */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "224px 1fr 320px",
          overflow: "hidden"
        }}
      >
        {/* Left Rail */}
        <nav
          style={{
            backgroundColor: "var(--surface)",
            borderRight: "1px solid var(--line)",
            padding: "16px 8px",
            display: "flex",
            flexDirection: "column",
            gap: "4px"
          }}
        >
          <RailItem
            icon={<Layers size={16} />}
            label="Workspace"
            active={activeNav === "workspace"}
            onClick={() => setActiveNav("workspace")}
          />
          <RailItem
            icon={<PlayCircle size={16} />}
            label="Features"
            active={activeNav === "features"}
            count={features.length}
            onClick={() => setActiveNav("features")}
          />
          <RailItem
            icon={<GitCommit size={16} />}
            label="Changes"
            active={activeNav === "changes"}
            onClick={() => setActiveNav("changes")}
          />
          <RailItem
            icon={<CheckCircle2 size={16} />}
            label="Runs"
            active={activeNav === "runs"}
            onClick={() => setActiveNav("runs")}
          />
          <RailItem
            icon={<SettingsIcon size={16} />}
            label="Settings"
            active={activeNav === "settings"}
            onClick={() => setActiveNav("settings")}
          />
        </nav>

        {/* Center Main View */}
        <main
          style={{
            padding: "24px 32px",
            overflowY: "auto",
            backgroundColor: "var(--canvas)"
          }}
        >
          {activeNav === "workspace" && (
            <WorkspaceView
              project={project}
              features={features}
              onSelectFeature={(f) => {
                setSelectedFeature(f);
                setActiveNav("features");
              }}
            />
          )}

          {activeNav === "features" && (
            <FeatureDetailView
              feature={selectedFeature}
              activeTab={activeTab}
              mapMode={mapMode}
              onTabChange={setActiveTab}
              onMapModeChange={setMapMode}
              onInspectNode={setInspector}
            />
          )}

          {activeNav === "changes" && <ChangesView />}

          {activeNav === "runs" && <RunsView />}

          {activeNav === "settings" && <SettingsView project={project} />}
        </main>

        {/* Right Inspector */}
        <aside
          style={{
            backgroundColor: "var(--surface)",
            borderLeft: "1px solid var(--line)",
            padding: "16px",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            overflowY: "auto"
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ fontSize: "13px", fontWeight: 600, margin: 0 }}>Inspector</h3>
            {inspector && (
              <span
                style={{
                  fontSize: "11px",
                  padding: "2px 6px",
                  borderRadius: "4px",
                  backgroundColor: "var(--inset)",
                  color: "var(--text-muted)"
                }}
              >
                {inspector.provenance}
              </span>
            )}
          </div>

          {inspector ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "13px" }}>
              <div>
                <div style={{ color: "var(--text-muted)", fontSize: "11px", marginBottom: "2px" }}>Element / Target</div>
                <div style={{ fontWeight: 500 }}>{inspector.title}</div>
              </div>

              {inspector.sourceFile && (
                <div>
                  <div style={{ color: "var(--text-muted)", fontSize: "11px", marginBottom: "2px" }}>Source Code Ref</div>
                  <div style={{ fontFamily: "monospace", fontSize: "12px", color: "var(--accent)" }}>
                    {inspector.sourceFile}:{inspector.sourceLine ?? 1}:{inspector.sourceCol ?? 1}
                  </div>
                </div>
              )}

              {inspector.requestPath && (
                <div>
                  <div style={{ color: "var(--text-muted)", fontSize: "11px", marginBottom: "2px" }}>Network Route</div>
                  <div style={{ fontFamily: "monospace", fontSize: "12px" }}>{inspector.requestPath}</div>
                </div>
              )}

              {inspector.traceId && (
                <div>
                  <div style={{ color: "var(--text-muted)", fontSize: "11px", marginBottom: "2px" }}>W3C Trace ID</div>
                  <div style={{ fontFamily: "monospace", fontSize: "11px", color: "var(--text-muted)" }}>{inspector.traceId}</div>
                </div>
              )}
            </div>
          ) : (
            <div style={{ color: "var(--text-muted)", fontSize: "13px", textAlign: "center", marginTop: "40px" }}>
              Select a node in the execution thread to inspect its verified source code, network trace, and runtime evidence.
            </div>
          )}
        </aside>
      </div>

      {/* 3. Bottom Status Strip */}
      <footer
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 16px",
          backgroundColor: "var(--inset)",
          borderTop: "1px solid var(--line)",
          fontSize: "11px",
          color: "var(--text-muted)"
        }}
      >
        <div>FeatureLens v1.0.0 · Local-First Verification Instrument</div>
        <div>Chromium 1255 · Node v24 · SQLite Storage</div>
      </footer>
    </div>
  );
}

function RailItem(props: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button
      onClick={props.onClick}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        padding: "8px 12px",
        borderRadius: "4px",
        border: "none",
        backgroundColor: props.active ? "var(--accent-tint)" : "transparent",
        color: props.active ? "var(--accent)" : "var(--text)",
        fontWeight: props.active ? 600 : 400,
        fontSize: "13px",
        cursor: "pointer",
        textAlign: "left"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
        {props.icon}
        <span>{props.label}</span>
      </div>
      {props.count !== undefined && (
        <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>{props.count}</span>
      )}
    </button>
  );
}

function WorkspaceView(props: {
  project: ProjectInfo | null;
  features: FeatureItem[];
  onSelectFeature: (f: FeatureItem) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px", maxWidth: "800px" }}>
      <div>
        <h1 style={{ fontSize: "20px", fontWeight: 600, marginBottom: "8px" }}>Workspace Overview</h1>
        <p style={{ color: "var(--text-muted)", fontSize: "13px" }}>
          Protected features and execution paths verified against your local code baseline.
        </p>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: "16px"
        }}
      >
        <MetricCard label="Protected Features" value={props.features.length.toString()} />
        <MetricCard label="Frontend Framework" value={props.project?.config.instrumentation.frontend || "Vite (React)"} />
        <MetricCard label="Backend Instrumentation" value={props.project?.config.instrumentation.backend || "Express (OTel)"} />
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h2 style={{ fontSize: "14px", fontWeight: 600, margin: 0 }}>Candidate Unverified Discovery (Spec 23 / U-08)</h2>
          <span style={{ fontSize: "11px", padding: "2px 6px", borderRadius: "4px", backgroundColor: "rgba(217, 119, 6, 0.15)", color: "var(--status-warn)", fontWeight: 600 }}>
            UNVERIFIED
          </span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ padding: "10px 14px", border: "1px dashed var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontSize: "13px", fontWeight: 500 }}>POST /api/checkout</div>
              <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>src/api/orders.ts · Express API Route</div>
            </div>
            <span style={{ fontSize: "11px", padding: "2px 6px", borderRadius: "4px", backgroundColor: "var(--inset)", color: "var(--text-muted)", fontWeight: 600 }}>
              UNRECORDED
            </span>
          </div>
          <div style={{ padding: "10px 14px", border: "1px dashed var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontSize: "13px", fontWeight: 500 }}>Button: "Apply Discount Coupon"</div>
              <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>src/components/Cart.tsx · Interactive UI Control</div>
            </div>
            <span style={{ fontSize: "11px", padding: "2px 6px", borderRadius: "4px", backgroundColor: "var(--inset)", color: "var(--text-muted)", fontWeight: 600 }}>
              UNRECORDED
            </span>
          </div>
        </div>
      </div>

      <div>
        <h2 style={{ fontSize: "14px", fontWeight: 600, marginBottom: "12px" }}>Recorded Features</h2>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {props.features.map((f) => (
            <div
              key={f.id}
              onClick={() => props.onSelectFeature(f)}
              style={{
                padding: "12px 16px",
                borderRadius: "6px",
                border: "1px solid var(--line)",
                backgroundColor: "var(--surface)",
                cursor: "pointer",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center"
              }}
            >
              <div>
                <div style={{ fontWeight: 500 }}>{f.name}</div>
                <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>{f.description}</div>
              </div>
              <ChevronRight size={16} color="var(--text-muted)" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function FeatureDetailView(props: {
  feature: FeatureItem | null;
  activeTab: "workflow" | "map" | "history";
  mapMode: "thread" | "list";
  onTabChange: (tab: "workflow" | "map" | "history") => void;
  onMapModeChange: (mode: "thread" | "list") => void;
  onInspectNode: (details: InspectorDetails) => void;
}) {
  if (!props.feature) {
    return <div>Select a feature to view its execution thread and verification details.</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
            <h1 style={{ fontSize: "20px", fontWeight: 600, margin: 0 }}>{props.feature.name}</h1>
            <span
              style={{
                fontSize: "11px",
                padding: "2px 8px",
                borderRadius: "4px",
                backgroundColor: "var(--status-pass-bg)",
                color: "var(--status-pass)",
                fontWeight: 600
              }}
            >
              v{props.feature.version || 1} Approved
            </span>
          </div>
          <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: "4px 0 0 0" }}>{props.feature.description}</p>
        </div>

        <button
          style={{
            padding: "8px 16px",
            backgroundColor: "var(--accent)",
            color: "#FFFFFF",
            border: "none",
            borderRadius: "4px",
            fontSize: "13px",
            fontWeight: 500,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "8px"
          }}
        >
          <PlayCircle size={16} />
          <span>Check Feature</span>
        </button>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--line)" }}>
        <div style={{ display: "flex", gap: "16px" }}>
          {(["workflow", "map", "history"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => props.onTabChange(tab)}
              style={{
                padding: "8px 4px",
                background: "transparent",
                border: "none",
                borderBottom: props.activeTab === tab ? "2px solid var(--accent)" : "2px solid transparent",
                color: props.activeTab === tab ? "var(--accent)" : "var(--text-muted)",
                fontWeight: props.activeTab === tab ? 600 : 400,
                cursor: "pointer",
                textTransform: "capitalize",
                fontSize: "13px"
              }}
            >
              {tab}
            </button>
          ))}
        </div>

        {props.activeTab === "map" && (
          <div style={{ display: "flex", gap: "4px" }}>
            <button
              onClick={() => props.onMapModeChange("thread")}
              style={{
                padding: "4px 8px",
                fontSize: "11px",
                border: "1px solid var(--line)",
                borderRadius: "4px",
                backgroundColor: props.mapMode === "thread" ? "var(--accent-tint)" : "var(--surface)",
                color: props.mapMode === "thread" ? "var(--accent)" : "var(--text-muted)",
                cursor: "pointer"
              }}
            >
              Thread View
            </button>
            <button
              onClick={() => props.onMapModeChange("list")}
              style={{
                padding: "4px 8px",
                fontSize: "11px",
                border: "1px solid var(--line)",
                borderRadius: "4px",
                backgroundColor: props.mapMode === "list" ? "var(--accent-tint)" : "var(--surface)",
                color: props.mapMode === "list" ? "var(--accent)" : "var(--text-muted)",
                cursor: "pointer"
              }}
            >
              List View
            </button>
          </div>
        )}
      </div>

      {/* Execution Thread Map */}
      {props.activeTab === "map" && (
        <div
          style={{
            border: "1px solid var(--line)",
            borderRadius: "6px",
            backgroundColor: "var(--surface)",
            padding: "24px",
            minHeight: "360px",
            display: "flex",
            flexDirection: "column",
            gap: "16px"
          }}
        >
          <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>
            Observed Execution Thread (Runtime Evidence)
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <ThreadNode
              icon={<Layers size={14} />}
              label="DOM: button[data-testid='checkout-btn']"
              tag="OBSERVED"
              onClick={() =>
                props.onInspectNode({
                  title: "DOM Interaction",
                  kind: "DOM_ELEMENT",
                  sourceFile: "src/components/CheckoutButton.tsx",
                  sourceLine: 42,
                  sourceCol: 9,
                  provenance: "OBSERVED"
                })
              }
            />
            <ThreadEdge label="rendered by host JSX" />
            <ThreadNode
              icon={<FileCode size={14} />}
              label="React Host: src/components/CheckoutButton.tsx:42"
              tag="OBSERVED"
              onClick={() =>
                props.onInspectNode({
                  title: "React Component",
                  kind: "SOURCE_FILE",
                  sourceFile: "src/components/CheckoutButton.tsx",
                  sourceLine: 42,
                  provenance: "OBSERVED"
                })
              }
            />
            <ThreadEdge label="network request" />
            <ThreadNode
              icon={<Activity size={14} />}
              label="API Route: POST /api/orders (200 OK)"
              tag="OBSERVED"
              onClick={() =>
                props.onInspectNode({
                  title: "Backend Route",
                  kind: "ROUTE",
                  requestPath: "POST /api/orders",
                  traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
                  provenance: "OBSERVED"
                })
              }
            />
            <ThreadEdge label="db execution" />
            <ThreadNode
              icon={<Layers size={14} />}
              label="Database: SQLite INSERT INTO orders"
              tag="OBSERVED"
              onClick={() =>
                props.onInspectNode({
                  title: "Database Operation",
                  kind: "DB",
                  requestPath: "INSERT orders",
                  provenance: "OBSERVED"
                })
              }
            />
          </div>
        </div>
      )}

      {/* Workflow Step List */}
      {props.activeTab === "workflow" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <WorkflowStepRow ordinal={0} action="goto /checkout" verdict="PASS" duration={120} />
          <WorkflowStepRow ordinal={1} action="click button[data-testid='checkout-btn']" verdict="PASS" duration={85} />
          <WorkflowStepRow ordinal={2} action="assert visible text 'Order Confirmed'" verdict="PASS" duration={14} />
          <WorkflowStepRow ordinal={3} action="assert response_status POST /api/orders == 200" verdict="PASS" duration={4} />
        </div>
      )}

      {/* Baseline History */}
      {props.activeTab === "history" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ padding: "16px", border: "1px solid var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
              <span style={{ fontWeight: 600 }}>v1 Baseline Record</span>
              <span style={{ fontSize: "12px", color: "var(--status-pass)", fontWeight: 600 }}>Current Approved</span>
            </div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "4px" }}>
              Approved by: <strong>lead-architect</strong> · Reason: Initial verified release baseline
            </div>
            <div style={{ fontSize: "11px", fontFamily: "monospace", color: "var(--text-muted)" }}>
              Workflow SHA-256: 3c8e41bf97a1d5982e07198bb60241ec48c1097fa318bf97b5e40e2
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ThreadNode(props: {
  icon: React.ReactNode;
  label: string;
  tag: string;
  onClick: () => void;
}) {
  return (
    <div
      onClick={props.onClick}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 14px",
        borderRadius: "4px",
        border: "1px solid var(--line)",
        backgroundColor: "var(--inset)",
        cursor: "pointer"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
        {props.icon}
        <span style={{ fontSize: "13px", fontWeight: 500 }}>{props.label}</span>
      </div>
      <span
        style={{
          fontSize: "10px",
          padding: "2px 6px",
          borderRadius: "4px",
          backgroundColor: "var(--surface)",
          color: "var(--text-muted)",
          fontWeight: 600
        }}
      >
        {props.tag}
      </span>
    </div>
  );
}

function ThreadEdge(props: { label: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "8px", paddingLeft: "24px" }}>
      <div style={{ width: "2px", height: "16px", backgroundColor: "var(--line)" }} />
      <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>{props.label}</span>
    </div>
  );
}

function WorkflowStepRow(props: { ordinal: number; action: string; verdict: string; duration: number }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 16px",
        borderRadius: "4px",
        border: "1px solid var(--line)",
        backgroundColor: "var(--surface)"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>#{props.ordinal + 1}</span>
        <span style={{ fontWeight: 500 }}>{props.action}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
        <span style={{ color: "var(--text-muted)", fontSize: "12px" }}>{props.duration}ms</span>
        <span style={{ color: "var(--status-pass)", fontSize: "12px", fontWeight: 600 }}>{props.verdict}</span>
      </div>
    </div>
  );
}

function MetricCard(props: { label: string; value: string }) {
  return (
    <div
      style={{
        padding: "16px",
        borderRadius: "6px",
        border: "1px solid var(--line)",
        backgroundColor: "var(--surface)"
      }}
    >
      <div style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "6px" }}>{props.label}</div>
      <div style={{ fontSize: "18px", fontWeight: 600 }} className="tabular-nums">
        {props.value}
      </div>
    </div>
  );
}

function ChangesView() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "800px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h1 style={{ fontSize: "20px", fontWeight: 600, margin: "0 0 4px 0" }}>Git Impact & Risks</h1>
          <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: 0 }}>
            Conservative dependency analysis linking changed source files to protected workflows.
          </p>
        </div>

        <button
          style={{
            padding: "8px 16px",
            backgroundColor: "var(--accent)",
            color: "#FFFFFF",
            border: "none",
            borderRadius: "4px",
            fontSize: "13px",
            fontWeight: 500,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "8px"
          }}
        >
          <PlayCircle size={16} />
          <span>Run Checks</span>
        </button>
      </div>

      <div style={{ border: "1px solid var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)", padding: "16px" }}>
        <div style={{ fontSize: "13px", fontWeight: 600, marginBottom: "12px" }}>Changed Files (Working Copy)</div>
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", padding: "6px 8px", backgroundColor: "var(--inset)", borderRadius: "4px" }}>
            <code>src/components/CheckoutButton.tsx</code>
            <span style={{ color: "var(--status-warn)", fontWeight: 600 }}>MODIFIED</span>
          </div>
        </div>
      </div>

      <div style={{ border: "1px solid var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)", padding: "16px" }}>
        <div style={{ fontSize: "13px", fontWeight: 600, marginBottom: "12px" }}>Affected Workflows Selection</div>
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px" }}>
            <div>
              <div style={{ fontWeight: 500, fontSize: "13px" }}>Checkout Workflow</div>
              <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>Directly touches modified component</div>
            </div>
            <span style={{ fontSize: "11px", padding: "2px 6px", borderRadius: "4px", backgroundColor: "rgba(180, 35, 50, 0.15)", color: "var(--status-fail)", fontWeight: 600 }}>
              DIRECT
            </span>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px" }}>
            <div>
              <div style={{ fontWeight: 500, fontSize: "13px" }}>User Authentication</div>
              <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>No observed or transitive source files modified</div>
            </div>
            <span style={{ fontSize: "11px", padding: "2px 6px", borderRadius: "4px", backgroundColor: "rgba(82, 97, 116, 0.15)", color: "var(--text-muted)", fontWeight: 600 }}>
              NO_KNOWN_IMPACT
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function RunsView() {
  const [selectedRun, setSelectedRun] = useState<RunItem | null>({
    id: "run-20261124-001",
    status: "FAILED",
    scope: "selected",
    durationMs: 1420,
    createdAt: new Date().toISOString(),
    results: [
      {
        workflowId: "wf-checkout",
        verdict: "FAIL",
        risk: "DIRECT",
        expected: "Total: $42.00",
        actual: "Total: $0.00"
      },
      {
        workflowId: "wf-auth",
        verdict: "NOT_RUN",
        risk: "NO_KNOWN_IMPACT"
      }
    ]
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "800px" }}>
      <div>
        <h1 style={{ fontSize: "20px", fontWeight: 600, margin: "0 0 4px 0" }}>Verification Runs</h1>
        <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: 0 }}>
          Execution history, step evidence, and regression diagnosis.
        </p>
      </div>

      {selectedRun && (
        <div style={{ border: "1px solid var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)", padding: "20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
            <div>
              <h2 style={{ fontSize: "16px", fontWeight: 600, margin: "0 0 4px 0" }}>Run {selectedRun.id}</h2>
              <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>Duration: {selectedRun.durationMs}ms · Scope: {selectedRun.scope}</span>
            </div>

            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <span style={{ fontSize: "12px", padding: "3px 8px", borderRadius: "4px", backgroundColor: "rgba(180, 35, 50, 0.15)", color: "var(--status-fail)", fontWeight: 600 }}>
                {selectedRun.status}
              </span>

              <button
                style={{
                  padding: "6px 12px",
                  fontSize: "12px",
                  border: "1px solid var(--line)",
                  borderRadius: "4px",
                  backgroundColor: "var(--surface)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px"
                }}
              >
                <Download size={14} />
                <span>Export Repair Bundle</span>
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {selectedRun.results.map((res) => (
              <div key={res.workflowId} style={{ padding: "12px", border: "1px solid var(--line)", borderRadius: "4px", backgroundColor: "var(--inset)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                  <span style={{ fontWeight: 600, fontSize: "13px" }}>{res.workflowId}</span>
                  <span style={{ fontSize: "12px", fontWeight: 600, color: res.verdict === "FAIL" ? "var(--status-fail)" : "var(--text-muted)" }}>
                    {res.verdict}
                  </span>
                </div>
                {res.expected && (
                  <div style={{ fontSize: "12px", marginTop: "4px" }}>
                    <div>Expected: <code>{res.expected}</code></div>
                    <div style={{ color: "var(--status-fail)" }}>Actual: <code>{res.actual}</code></div>
                  </div>
                )}

                {/* Root Cause Assistant (Spec 27 / U-21) */}
                {res.verdict === "FAIL" && (
                  <div style={{ marginTop: "10px", padding: "10px", border: "1px solid var(--line)", borderRadius: "4px", backgroundColor: "var(--surface)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                      <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--status-warn)" }}>Root Cause Assistant (Ranked Hypotheses)</span>
                      <span style={{ fontSize: "11px", padding: "1px 5px", borderRadius: "3px", backgroundColor: "rgba(180, 35, 50, 0.15)", color: "var(--status-fail)", fontWeight: 600 }}>CONFIDENCE: HIGH</span>
                    </div>
                    <div style={{ fontSize: "12px", fontFamily: "monospace", color: "var(--accent)" }}>src/utils/tax.ts:45:11 (Score: 13)</div>
                    <div style={{ fontSize: "11px", color: "var(--text-muted)", marginTop: "4px" }}>
                      • Direct exception stack frame (+6)<br />
                      • Observed dependency touched (+4)<br />
                      • Overlapping source range in diff (+3)
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SettingsView(props: { project: ProjectInfo | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px", maxWidth: "600px" }}>
      <div>
        <h1 style={{ fontSize: "20px", fontWeight: 600, margin: "0 0 4px 0" }}>Settings</h1>
        <p style={{ color: "var(--text-muted)", fontSize: "13px", margin: 0 }}>
          Project configuration, trust management, and privacy safeguards.
        </p>
      </div>

      <div style={{ border: "1px solid var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)", padding: "16px" }}>
        <h2 style={{ fontSize: "14px", fontWeight: 600, marginBottom: "12px" }}>Target Application</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div>
            <label style={{ fontSize: "12px", color: "var(--text-muted)" }}>Base URL</label>
            <input
              readOnly
              value={props.project?.config.app.baseUrl || "http://127.0.0.1:5173"}
              style={{ width: "100%", padding: "8px", marginTop: "4px", borderRadius: "4px", border: "1px solid var(--line)", backgroundColor: "var(--inset)" }}
            />
          </div>
          <div>
            <label style={{ fontSize: "12px", color: "var(--text-muted)" }}>Execution Mode</label>
            <input
              readOnly
              value={props.project?.config.app.mode || "attach"}
              style={{ width: "100%", padding: "8px", marginTop: "4px", borderRadius: "4px", border: "1px solid var(--line)", backgroundColor: "var(--inset)" }}
            />
          </div>
        </div>
      </div>

      <div style={{ border: "1px solid var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)", padding: "16px" }}>
        <h2 style={{ fontSize: "14px", fontWeight: 600, marginBottom: "12px" }}>Privacy & Data Safeguards</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "13px" }}>
          <div>Screenshots: <strong>OFF by default</strong> (Opt-in fixture only)</div>
          <div>Telemetry Transmission: <strong>Zero remote telemetry</strong> (100% loopback)</div>
          <div>Retention: <strong>7 days / 250 MiB limit</strong></div>
        </div>
      </div>

      <div style={{ border: "1px solid var(--status-fail)", borderRadius: "6px", backgroundColor: "var(--surface)", padding: "16px" }}>
        <h2 style={{ fontSize: "14px", fontWeight: 600, color: "var(--status-fail)", marginBottom: "8px" }}>Danger Zone</h2>
        <p style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "12px" }}>
          Purge all recorded runtime evidence and reset the local storage database.
        </p>
        <button
          style={{
            padding: "8px 16px",
            backgroundColor: "var(--status-fail)",
            color: "#FFFFFF",
            border: "none",
            borderRadius: "4px",
            fontSize: "12px",
            fontWeight: 500,
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: "6px"
          }}
        >
          <Trash2 size={14} />
          <span>Purge All Evidence</span>
        </button>
      </div>
    </div>
  );
}

function pathBasename(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}
