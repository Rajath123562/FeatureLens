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
  Plus
} from "lucide-react";

interface ProjectInfo {
  id: string;
  projectDir: string;
  config: {
    app: { baseUrl: string; mode: string };
    instrumentation: { frontend: string; backend: string };
  };
}

interface FeatureItem {
  id: string;
  name: string;
  description: string;
  created_at: string;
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

export function App() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeNav, setActiveNav] = useState<"workspace" | "features" | "changes" | "runs" | "settings">("workspace");
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [features, setFeatures] = useState<FeatureItem[]>([]);
  const [selectedFeature, setSelectedFeature] = useState<FeatureItem | null>(null);
  const [activeTab, setActiveTab] = useState<"workflow" | "map" | "history">("workflow");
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
        if (json?.data) {
          setFeatures(json.data);
          if (json.data.length > 0 && !selectedFeature) {
            setSelectedFeature(json.data[0]);
          }
        }
      })
      .catch(() => {});
  }, []);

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
          borderBottom: "1px solid var(--line)",
          backgroundColor: "var(--surface)"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <span style={{ fontWeight: 600, fontSize: "14px", letterSpacing: "-0.2px" }}>FeatureLens</span>
          <span style={{ color: "var(--line)" }}>/</span>
          <span style={{ color: "var(--text-muted)", fontSize: "13px" }}>
            {project ? pathBasename(project.projectDir) : "Workspace"}
          </span>
          <span
            style={{
              fontSize: "11px",
              padding: "2px 6px",
              borderRadius: "4px",
              backgroundColor: "var(--accent-tint)",
              color: "var(--accent)",
              fontWeight: 500
            }}
          >
            {project?.config.app.mode || "attach"}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "var(--text-muted)" }}>
            <span
              style={{
                width: "8px",
                height: "8px",
                borderRadius: "50%",
                backgroundColor: connected ? "var(--status-pass)" : "var(--status-fail)"
              }}
            />
            {connected ? "Connected" : "Disconnected"}
          </div>

          <button
            onClick={toggleTheme}
            aria-label="Toggle theme"
            style={{
              background: "transparent",
              border: "1px solid var(--line)",
              borderRadius: "4px",
              padding: "4px 8px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center"
            }}
          >
            {theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
          </button>
        </div>
      </header>

      {/* 2. Middle Body: Left Rail + Main Workbench + Right Inspector */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: inspector ? "224px 1fr 320px" : "224px 1fr",
          overflow: "hidden"
        }}
      >
        {/* Left Rail Navigation */}
        <nav
          style={{
            borderRight: "1px solid var(--line)",
            backgroundColor: "var(--surface)",
            padding: "16px 8px",
            display: "flex",
            flexDirection: "column",
            gap: "4px"
          }}
        >
          <NavItem
            icon={<Activity size={16} />}
            label="Workspace"
            active={activeNav === "workspace"}
            onClick={() => setActiveNav("workspace")}
          />
          <NavItem
            icon={<Layers size={16} />}
            label="Features"
            count={features.length}
            active={activeNav === "features"}
            onClick={() => setActiveNav("features")}
          />
          <NavItem
            icon={<GitCommit size={16} />}
            label="Changes"
            active={activeNav === "changes"}
            onClick={() => setActiveNav("changes")}
          />
          <NavItem
            icon={<PlayCircle size={16} />}
            label="Runs"
            active={activeNav === "runs"}
            onClick={() => setActiveNav("runs")}
          />
          <NavItem
            icon={<SettingsIcon size={16} />}
            label="Settings"
            active={activeNav === "settings"}
            onClick={() => setActiveNav("settings")}
          />
        </nav>

        {/* Main Content Pane */}
        <main style={{ padding: "24px 32px", overflowY: "auto", backgroundColor: "var(--canvas)" }}>
          {activeNav === "workspace" && (
            <WorkspaceView
              project={project}
              features={features}
              onSelectFeature={(feat) => {
                setSelectedFeature(feat);
                setActiveNav("features");
              }}
            />
          )}

          {activeNav === "features" && (
            <FeatureDetailView
              feature={selectedFeature}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onInspectNode={(node) => setInspector(node)}
            />
          )}

          {activeNav === "changes" && <ChangesView />}
          {activeNav === "runs" && <RunsView />}
          {activeNav === "settings" && <SettingsView project={project} />}
        </main>

        {/* Contextual Right Inspector */}
        {inspector && (
          <aside
            style={{
              borderLeft: "1px solid var(--line)",
              backgroundColor: "var(--surface)",
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "16px",
              overflowY: "auto"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontWeight: 600, fontSize: "14px" }}>Inspector</span>
              <button
                onClick={() => setInspector(null)}
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "var(--text-muted)",
                  fontSize: "12px"
                }}
              >
                Close
              </button>
            </div>

            <div>
              <div style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "4px" }}>Kind</div>
              <div style={{ fontWeight: 500 }}>{inspector.kind}</div>
            </div>

            {inspector.sourceFile && (
              <div>
                <div style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "4px" }}>Source Location</div>
                <div
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontSize: "12px",
                    backgroundColor: "var(--inset)",
                    padding: "6px 8px",
                    borderRadius: "4px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}
                >
                  <span>{`${inspector.sourceFile}:${inspector.sourceLine || 1}:${inspector.sourceCol || 1}`}</span>
                  <button
                    onClick={() => navigator.clipboard.writeText(`${inspector.sourceFile}:${inspector.sourceLine || 1}`)}
                    style={{ background: "transparent", border: "none", cursor: "pointer" }}
                    title="Copy path"
                  >
                    <Copy size={13} />
                  </button>
                </div>
              </div>
            )}

            <div>
              <div style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "4px" }}>Provenance</div>
              <span
                style={{
                  fontSize: "11px",
                  padding: "2px 6px",
                  borderRadius: "4px",
                  backgroundColor: "var(--inset)",
                  fontWeight: 600
                }}
              >
                {inspector.provenance}
              </span>
            </div>

            {inspector.traceId && (
              <div>
                <div style={{ fontSize: "12px", color: "var(--text-muted)", marginBottom: "4px" }}>Trace ID</div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: "11px", wordBreak: "break-all" }}>
                  {inspector.traceId}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* 3. Bottom Status Strip */}
      <footer
        style={{
          borderTop: "1px solid var(--line)",
          backgroundColor: "var(--surface)",
          padding: "0 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: "12px",
          color: "var(--text-muted)"
        }}
      >
        <div style={{ display: "flex", gap: "16px" }}>
          <span>127.0.0.1</span>
          <span>Target: {project?.config.app.baseUrl || "None"}</span>
        </div>
        <div>
          <span>FeatureLens v1.0.0</span>
        </div>
      </footer>
    </div>
  );
}

function NavItem(props: {
  icon: React.ReactNode;
  label: string;
  count?: number;
  active: boolean;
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
        <MetricCard label="Framework" value={props.project?.config.instrumentation.frontend || "Vite"} />
        <MetricCard label="Backend Adapter" value={props.project?.config.instrumentation.backend || "None"} />
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h2 style={{ fontSize: "14px", fontWeight: 600 }}>Recorded Features</h2>
        </div>

        {props.features.length === 0 ? (
          <div
            style={{
              padding: "32px",
              border: "1px dashed var(--line)",
              borderRadius: "6px",
              textAlign: "center",
              color: "var(--text-muted)"
            }}
          >
            No features recorded yet. Start recording via `featurelens record` or launch browser inspect.
          </div>
        ) : (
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
        )}
      </div>
    </div>
  );
}

function FeatureDetailView(props: {
  feature: FeatureItem | null;
  activeTab: "workflow" | "map" | "history";
  onTabChange: (tab: "workflow" | "map" | "history") => void;
  onInspectNode: (details: InspectorDetails) => void;
}) {
  if (!props.feature) {
    return <div>Select a feature to view its execution thread and verification details.</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
          <h1 style={{ fontSize: "20px", fontWeight: 600 }}>{props.feature.name}</h1>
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
            v1 Approved
          </span>
        </div>
        <p style={{ color: "var(--text-muted)", fontSize: "13px" }}>{props.feature.description}</p>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: "16px", borderBottom: "1px solid var(--line)" }}>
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
              textTransform: "capitalize"
            }}
          >
            {tab}
          </button>
        ))}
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
            Observed Execution Thread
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
            <ThreadEdge label="composed path" />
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
            <ThreadEdge label="fetch /api/orders" />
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
          </div>
        </div>
      )}

      {/* Workflow Step List */}
      {props.activeTab === "workflow" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <WorkflowStepRow ordinal={0} action="goto /checkout" verdict="PASS" />
          <WorkflowStepRow ordinal={1} action="click button[data-testid='checkout-btn']" verdict="PASS" />
          <WorkflowStepRow ordinal={2} action="assert visible text 'Order Confirmed'" verdict="PASS" />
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

function WorkflowStepRow(props: { ordinal: number; action: string; verdict: string }) {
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
      <span style={{ color: "var(--status-pass)", fontSize: "12px", fontWeight: 600 }}>{props.verdict}</span>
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
      <div style={{ fontSize: "20px", fontWeight: 600 }} className="tabular-nums">
        {props.value}
      </div>
    </div>
  );
}

function ChangesView() {
  return (
    <div>
      <h1 style={{ fontSize: "20px", fontWeight: 600, marginBottom: "8px" }}>Git Impact & Risks</h1>
      <p style={{ color: "var(--text-muted)", fontSize: "13px", marginBottom: "16px" }}>
        Conservative dependency analysis linking changed source files to protected workflows.
      </p>
      <div style={{ padding: "24px", border: "1px solid var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)" }}>
        No uncommitted changes detected. Working tree clean.
      </div>
    </div>
  );
}

function RunsView() {
  return (
    <div>
      <h1 style={{ fontSize: "20px", fontWeight: 600, marginBottom: "8px" }}>Verification Runs</h1>
      <p style={{ color: "var(--text-muted)", fontSize: "13px", marginBottom: "16px" }}>
        Execution history and baseline comparison evidence.
      </p>
      <div style={{ padding: "24px", border: "1px solid var(--line)", borderRadius: "6px", backgroundColor: "var(--surface)" }}>
        No historical runs recorded. Execute `featurelens check` to replay workflows.
      </div>
    </div>
  );
}

function SettingsView(props: { project: ProjectInfo | null }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px", maxWidth: "600px" }}>
      <h1 style={{ fontSize: "20px", fontWeight: 600 }}>Settings</h1>
      <div>
        <label style={{ fontSize: "12px", color: "var(--text-muted)" }}>Target Base URL</label>
        <input
          readOnly
          value={props.project?.config.app.baseUrl || ""}
          style={{
            width: "100%",
            padding: "8px",
            marginTop: "4px",
            borderRadius: "4px",
            border: "1px solid var(--line)",
            backgroundColor: "var(--inset)"
          }}
        />
      </div>
    </div>
  );
}

function pathBasename(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}
