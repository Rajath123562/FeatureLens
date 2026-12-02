import React, { useState, useEffect, useCallback, useMemo } from "react";
import { ColumnDef } from "@tanstack/react-table";
import { PanelGroup, Panel, PanelResizeHandle } from "react-resizable-panels";
import { m } from "motion/react";
import {
  Plus,
  Play,
  Eye,
  Search,
  Download,
  AlertTriangle,
  Crosshair,
  Code2,
  List,
  Activity,
} from "lucide-react";
import { apiFetch } from "../api";
import { FeatureItem, RunItem, SurfaceProps } from "../types";
import {
  ActionButton,
  DataTable,
  PageHeader,
  StatusBadge,
} from "../components/Primitives";
import {
  ArchGraphFlow,
  GraphEntityItem,
  GraphRelationItem,
} from "../components/ArchGraphFlow";

export function SurfaceP01Overview({
  project,
  connected,
  isProfessional,
  features,
  runs,
  onNavigate,
  onNotify,
}: SurfaceProps & { features: FeatureItem[]; runs: RunItem[] }) {
  const failingRuns = runs.filter(
    (r) => r.status === "FAILED" || r.status === "INCOMPLETE",
  ).length;
  const latestRun = runs[0];
  const trustApproved = Boolean(project?.trust?.approved);

  const triggerVerification = async () => {
    const res = await apiFetch("/api/v1/runs/start", {
      method: "POST",
      body: JSON.stringify({ scope: "all" }),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Verification could not start");
      return;
    }
    onNotify(
      "success",
      `Verification finished: ${res.data?.verdict || "COMPLETE"}`,
    );
    onNavigate("P12");
  };

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-xl"
    >
      <PageHeader
        title="Workspace Overview"
        description={
          connected
            ? `Project root: ${project?.projectDir || "-"}`
            : "Backend server disconnected — run featurelens open to connect."
        }
        actions={
          <ActionButton
            onClick={() => onNavigate("P24")}
            testId="p01.onboarding"
          >
            Project Setup
          </ActionButton>
        }
      />

      {!connected && (
        <div role="status" aria-live="polite" className="fl-banner-warn">
          LocalServer API unreachable or missing bearer token. Open via{" "}
          <code>featurelens open</code> URL (with <code>#token=...</code>) for
          live SQLite state.
        </div>
      )}

      {connected && !trustApproved && (
        <div role="status" aria-live="polite" className="fl-banner-warn">
          Execution blocked: project trust has not been approved. Review and
          approve trust in Onboarding or Settings.
        </div>
      )}

      <div className="fl-kpi-grid">
        <div className="fl-card">
          <div className="fl-kpi-label">Recorded Features</div>
          <div className="fl-kpi-value tabular-nums">{features.length}</div>
          <div
            className={`fl-kpi-sub ${features.length > 0 ? "fl-text-pass" : "fl-text-unknown"}`}
          >
            {features.length > 0
              ? "Persisted in SQLite"
              : "No features recorded yet"}
          </div>
        </div>

        <div className="fl-card">
          <div className="fl-kpi-label">Open Failures</div>
          <div
            className={`fl-kpi-value tabular-nums ${failingRuns > 0 ? "fl-text-fail" : ""}`}
          >
            {failingRuns}
          </div>
          <div className="fl-kpi-sub tabular-nums">
            {runs.length > 0
              ? `Across ${runs.length} recorded run(s)`
              : "No runs recorded"}
          </div>
        </div>

        <div className="fl-card">
          <div className="fl-kpi-label">Latest Run Verdict</div>
          <div
            className={`fl-kpi-value-sm ${
              latestRun
                ? latestRun.status.startsWith("PASSED")
                  ? "fl-text-pass"
                  : "fl-text-warn"
                : "fl-text-unknown"
            }`}
          >
            {latestRun ? latestRun.status : "NOT_RUN"}
          </div>
          <div className="fl-kpi-sub">
            {latestRun
              ? new Date(latestRun.created_at).toLocaleString()
              : "Run verification to generate verdict"}
          </div>
        </div>

        <div className="fl-card">
          <div className="fl-kpi-label">Trust Status</div>
          <div
            className={`fl-kpi-value-sm ${trustApproved ? "fl-text-pass" : "fl-text-warn"}`}
          >
            {trustApproved ? "TRUSTED" : "UNTRUSTED"}
          </div>
          {isProfessional && (
            <div className="fl-kpi-sub fl-mono">
              {project?.trust?.fingerprint?.slice(0, 12) || "unconfigured"}
            </div>
          )}
        </div>
      </div>

      <div className="fl-row-wrap-gap3">
        <ActionButton
          variant="primary"
          onClick={() => onNavigate("P04")}
          testId="p01.record"
        >
          <Plus size={16} />
          <span>Record Feature</span>
        </ActionButton>

        <ActionButton
          onClick={triggerVerification}
          disabled={!connected || !trustApproved}
          disabledReason="Trust approval required before executing runs"
          testId="p01.verify"
        >
          <Play size={16} />
          <span>Run Verification</span>
        </ActionButton>

        <ActionButton onClick={() => onNavigate("P19")} testId="p01.openWatch">
          <Eye size={16} />
          <span>Continuous Watch</span>
        </ActionButton>
      </div>

      <div className="fl-table-wrap">
        <div className="fl-table-header">
          <span className="tabular-nums">
            Recent Verification Runs ({runs.length})
          </span>
        </div>
        {runs.length === 0 ? (
          <div className="fl-card fl-muted-md">
            No verification runs recorded yet. Approve trust and click Run
            Verification to capture a run.
          </div>
        ) : (
          <table className="fl-table">
            <caption className="fl-sr-only">Recent Verification Runs</caption>
            <thead>
              <tr>
                <th>Run ID</th>
                <th>Scope</th>
                <th>Verdict</th>
                {isProfessional && <th>Revision</th>}
                <th>Integrity</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="fl-mono tabular-nums">{r.id.slice(0, 12)}</td>
                  <td>{r.mode}</td>
                  <td>
                    <StatusBadge label={r.status} />
                  </td>
                  {isProfessional && (
                    <td className="fl-mono tabular-nums">
                      {r.head_fingerprint}
                    </td>
                  )}
                  <td>{r.integrity_status}</td>
                  <td className="fl-muted-sm tabular-nums">
                    {new Date(r.created_at).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </m.div>
  );
}

export function SurfaceP02Features({
  features,
  connected,
  isProfessional,
  onInspect,
  onNotify,
  onRefreshProject,
  onNavigate,
}: SurfaceProps & { features: FeatureItem[] }) {
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "map">("list");
  const [candidates, setCandidates] = useState<
    Array<{
      id: string;
      kind: string;
      identifier: string;
      filePath: string;
      status: string;
    }>
  >([]);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [exportedMarkdown, setExportedMarkdown] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    if (!connected) return;
    apiFetch<{ candidates: any[] }>("/api/v1/graph").then((res) => {
      if (res.ok && res.data?.candidates) setCandidates(res.data.candidates);
    });
  }, [connected]);

  const filtered = useMemo(
    () =>
      features.filter((f) =>
        f.name.toLowerCase().includes(search.toLowerCase()),
      ),
    [features, search],
  );

  const handleCreateFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const res = await apiFetch("/api/v1/features", {
      method: "POST",
      body: JSON.stringify({
        name: newName.trim(),
        description: newDesc.trim(),
      }),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Failed to create feature");
      return;
    }
    setNewName("");
    setNewDesc("");
    setStatusMessage(`Created feature ${res.data?.name}`);
    onNotify("success", `Feature '${res.data?.name}' persisted to SQLite`);
    onRefreshProject();
  };

  const handleExportDocs = async () => {
    const res = await apiFetch<{
      markdown: string;
      artifact: { relativePath: string };
    }>("/api/v1/export-docs", { method: "POST" });
    if (!res.ok) {
      onNotify(
        "error",
        res.error?.message || "Architecture docs export failed",
      );
      return;
    }
    setExportedMarkdown(res.data?.markdown || "");
    setStatusMessage("Exported deterministic architecture documentation");
    onNotify(
      "success",
      `Exported deterministic architecture docs to ${res.data?.artifact?.relativePath}`,
    );
  };

  const handleCheckFeature = async () => {
    setStatusMessage("Running impact-selected workflow check...");
    const res = await apiFetch("/api/v1/runs/start", {
      method: "POST",
      body: JSON.stringify({ scope: "selected" }),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Check failed");
      return;
    }
    setStatusMessage(`Check finished with verdict: ${res.data?.verdict}`);
    onNotify("info", `Check finished with verdict: ${res.data?.verdict}`);
  };

  const columns = useMemo<ColumnDef<FeatureItem>[]>(() => {
    const cols: ColumnDef<FeatureItem>[] = [
      {
        accessorKey: "name",
        header: "Feature Name",
        cell: ({ row }) => (
          <div>
            <div className="fl-title-sm">{row.original.name}</div>
            <div className="fl-muted-sm">
              {row.original.description || "No description"}
            </div>
          </div>
        ),
      },
    ];
    if (isProfessional) {
      cols.push({
        accessorKey: "id",
        header: "ID",
        cell: ({ row }) => (
          <span className="fl-mono tabular-nums">
            {row.original.id.slice(0, 10)}
          </span>
        ),
      });
    }
    cols.push(
      {
        accessorKey: "created_at",
        header: "Created",
        cell: ({ row }) => (
          <span className="fl-muted-sm tabular-nums">
            {new Date(row.original.created_at).toLocaleDateString()}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Action",
        enableSorting: false,
        cell: ({ row }) => {
          const f = row.original;
          return (
            <div className="fl-row-wrap">
              <ActionButton
                variant="subtle"
                className="fl-btn-xs"
                onClick={() =>
                  onInspect({
                    title: f.name,
                    kind: "Feature Record",
                    provenance: "OBSERVED",
                    details: f.description,
                  })
                }
              >
                Inspect
              </ActionButton>
              <ActionButton
                className="fl-btn-xs"
                onClick={async () => {
                  const res = await apiFetch(
                    `/api/v1/features/${f.id}/archive`,
                    { method: "POST" },
                  );
                  if (!res.ok) {
                    onNotify("error", res.error?.message || "Archive failed");
                    return;
                  }
                  onNotify("info", `Archived feature '${f.name}'.`);
                  onRefreshProject();
                }}
              >
                Archive
              </ActionButton>
            </div>
          );
        },
      },
    );
    return cols;
  }, [isProfessional, onInspect, onNotify, onRefreshProject]);

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Features & Application Explorer"
        description="Recorded features and discovered unverified entry points"
        actions={
          <>
            <ActionButton onClick={handleCheckFeature}>
              Check Feature
            </ActionButton>
            <ActionButton
              variant={viewMode === "list" ? "subtle" : "default"}
              ariaLabel="list"
              onClick={() => setViewMode("list")}
            >
              <List size={14} />
              <span>list</span>
            </ActionButton>
            <ActionButton
              variant={viewMode === "map" ? "subtle" : "default"}
              ariaLabel="map"
              onClick={() => setViewMode("map")}
            >
              <Activity size={14} />
              <span>map</span>
            </ActionButton>
            <ActionButton onClick={handleExportDocs} testId="p02.exportDocs">
              <Download size={14} />
              <span>Export Docs</span>
            </ActionButton>
          </>
        }
      />

      <div aria-live="polite" className="fl-sr-only">
        {statusMessage}
      </div>

      <form onSubmit={handleCreateFeature} className="fl-row-wrap">
        <input
          placeholder="New feature name..."
          aria-label="New feature name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          data-testid="p02.newFeatureName"
          className="fl-input fl-input-grow"
        />
        <input
          placeholder="Description..."
          aria-label="New feature description"
          value={newDesc}
          onChange={(e) => setNewDesc(e.target.value)}
          className="fl-input fl-input-grow-2"
        />
        <ActionButton
          type="submit"
          variant="primary"
          testId="p02.createFeature"
        >
          Add Feature
        </ActionButton>
      </form>

      <div className="fl-search-box">
        <Search size={14} className="fl-search-box-icon" />
        <input
          data-testid="p02.search"
          aria-label="Search features"
          placeholder="Search features..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="fl-search-box-input"
        />
      </div>

      {viewMode === "map" ? (
        <div className="fl-card fl-stack-md">
          <div className="fl-row-between-center">
            <h2 className="fl-title-md">Feature Dependency Map</h2>
            <ActionButton variant="subtle" onClick={() => onNavigate("P03")}>
              Open Full Graph
            </ActionButton>
          </div>
          <div className="fl-row-wrap">
            {filtered.map((f) => (
              <button
                key={f.id}
                type="button"
                className="fl-btn"
                onClick={() =>
                  onInspect({
                    title: f.name,
                    kind: "Feature Node",
                    provenance: "OBSERVED",
                    details: f.description,
                  })
                }
              >
                DOM: {f.name}
              </button>
            ))}
            {filtered.length === 0 && (
              <span className="fl-muted-md">
                No recorded features match filter.
              </span>
            )}
          </div>
        </div>
      ) : (
        <DataTable
          data={filtered}
          columns={columns}
          caption="Recorded Features"
          getRowId={(row) => row.id}
          emptyMessage="No features recorded yet. Add one above or record a browser flow."
        />
      )}

      <div className="fl-card-dashed-warn fl-stack-sm">
        <div className="fl-row fl-text-warn fl-title-sm">
          <AlertTriangle size={16} />
          <span className="tabular-nums">
            Candidate Unverified Routes & Controls ({candidates.length})
          </span>
        </div>
        <p className="fl-secondary-sm">
          Static AST scan results without recorded workflow assertions (status:
          UNVERIFIED):
        </p>
        <div className="fl-row-wrap">
          {candidates.slice(0, 12).map((c) => (
            <span key={c.id} className="fl-code-box">
              {c.identifier} ({c.filePath})
            </span>
          ))}
          {candidates.length === 0 && (
            <span className="fl-muted-sm">
              No unverified route candidates detected.
            </span>
          )}
        </div>
      </div>

      {exportedMarkdown && <pre className="fl-pre">{exportedMarkdown}</pre>}
    </m.div>
  );
}

export function SurfaceP03Graph({
  connected,
  isProfessional,
  onInspect,
}: SurfaceProps) {
  const [graphData, setGraphData] = useState<{
    entities: GraphEntityItem[];
    relations: GraphRelationItem[];
    stats?: any;
  } | null>(null);
  const [listView, setListView] = useState(false);
  const [provFilter, setProvFilter] = useState<
    "ALL" | "OBSERVED" | "STATIC" | "UNKNOWN"
  >("ALL");
  const [selectedEntity, setSelectedEntity] = useState<GraphEntityItem | null>(
    null,
  );

  useEffect(() => {
    if (!connected) return;
    const ctrl = new AbortController();
    apiFetch<{
      entities: GraphEntityItem[];
      relations: GraphRelationItem[];
      stats: any;
    }>("/api/v1/graph", { signal: ctrl.signal }).then((res) => {
      if (res.ok && res.data) setGraphData(res.data);
    });
    return () => ctrl.abort();
  }, [connected]);

  const entities = graphData?.entities || [];
  const relations = graphData?.relations || [];
  const filteredEntities = useMemo(
    () =>
      entities.filter((ent) => {
        if (provFilter === "ALL") return true;
        const prov = String(ent.metadata?.provenance || "STATIC").toUpperCase();
        return prov === provFilter;
      }),
    [entities, provFilter],
  );

  const handleInspectEntity = useCallback(
    (details: any) => {
      const matched = entities.find((e) => e.stableKey === details.title);
      if (matched) setSelectedEntity(matched);
      onInspect(details);
    },
    [entities, onInspect],
  );

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Living Architecture Graph"
        description={
          graphData?.stats
            ? `${graphData.stats.entitiesCount} entities, ${graphData.stats.relationsCount} edges (${graphData.stats.observedCount} observed, ${graphData.stats.staticCount} static)`
            : "Persisted runtime + AST dependency graph"
        }
        actions={
          <div className="fl-row-wrap-gap3">
            <StatusBadge label="OBSERVED" tone="accent" />
            <StatusBadge label="STATIC" tone="unknown" />
            <StatusBadge label="UNKNOWN" tone="warn" />
            <select
              aria-label="Filter graph provenance"
              value={provFilter}
              onChange={(e) => setProvFilter(e.target.value as any)}
              className="fl-select"
            >
              <option value="ALL">All Provenance</option>
              <option value="OBSERVED">Observed</option>
              <option value="STATIC">Static AST</option>
              <option value="UNKNOWN">Unknown</option>
            </select>
            <ActionButton onClick={() => setListView(!listView)}>
              {listView ? "Graph View" : "List Alternative"}
            </ActionButton>
          </div>
        }
      />

      <div aria-live="polite" className="fl-sr-only">
        {selectedEntity
          ? `Selected node ${selectedEntity.kind} ${selectedEntity.stableKey}`
          : `${filteredEntities.length} graph entities loaded`}
      </div>

      {entities.length === 0 ? (
        <div className="fl-card fl-muted-md">
          {connected
            ? "No source entities or runtime spans indexed yet."
            : "Connect LocalServer to inspect the project graph."}
        </div>
      ) : listView ? (
        <div className="fl-table-wrap">
          <table className="fl-table">
            <caption className="fl-sr-only">Architecture Graph Nodes</caption>
            <thead>
              <tr>
                <th>Kind</th>
                <th>Key</th>
                <th>Provenance</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntities.slice(0, 50).map((ent) => {
                const prov =
                  ent.metadata?.provenance === "OBSERVED"
                    ? "OBSERVED"
                    : ent.metadata?.provenance === "UNKNOWN"
                      ? "UNKNOWN"
                      : "STATIC";
                return (
                  <tr key={ent.id}>
                    <td className="fl-mono-sm">{ent.kind}</td>
                    <td className="fl-mono-sm">{ent.stableKey}</td>
                    <td>
                      <StatusBadge label={prov} />
                    </td>
                    <td>
                      <ActionButton
                        variant="subtle"
                        className="fl-btn-xs"
                        onClick={() =>
                          handleInspectEntity({
                            title: ent.stableKey,
                            kind: ent.kind,
                            sourceFile:
                              ent.metadata?.sourceFile || ent.stableKey,
                            provenance: prov,
                          })
                        }
                      >
                        Inspect
                      </ActionButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="fl-split-panel-wrap">
          <PanelGroup direction="horizontal" autoSaveId="fl-p03-graph-split">
            <Panel defaultSize={70} minSize={45}>
              <div className="fl-card fl-stack-md">
                <ArchGraphFlow
                  entities={filteredEntities}
                  relations={relations}
                  onInspect={handleInspectEntity}
                />
                {isProfessional && relations.length > 0 && (
                  <div className="fl-section-divider fl-muted-sm tabular-nums">
                    Observed/Static Edges: {relations.length}
                  </div>
                )}
              </div>
            </Panel>
            <PanelResizeHandle className="fl-panel-handle" />
            <Panel defaultSize={30} minSize={20}>
              <div className="fl-card fl-stack-sm fl-max-scroll-sm">
                <div className="fl-label-xs">
                  Accessible Node List ({filteredEntities.length})
                </div>
                {filteredEntities.slice(0, 36).map((ent) => {
                  const prov =
                    ent.metadata?.provenance === "OBSERVED"
                      ? "OBSERVED"
                      : ent.metadata?.provenance === "UNKNOWN"
                        ? "UNKNOWN"
                        : "STATIC";
                  return (
                    <button
                      key={ent.id}
                      type="button"
                      onClick={() =>
                        handleInspectEntity({
                          title: ent.stableKey,
                          kind: ent.kind,
                          sourceFile: ent.metadata?.sourceFile || ent.stableKey,
                          provenance: prov,
                        })
                      }
                      className="fl-btn fl-stack-xs fl-node-list-item"
                    >
                      <span className="fl-label-xs">
                        {ent.kind} · {prov}
                      </span>
                      <span className="fl-mono-sm">{ent.stableKey}</span>
                    </button>
                  );
                })}
              </div>
            </Panel>
          </PanelGroup>
        </div>
      )}
    </m.div>
  );
}

export function SurfaceP04Inspector({
  project,
  connected,
  onNotify,
}: SurfaceProps) {
  const [doctor, setDoctor] = useState<any>(null);
  const [attachStatus, setAttachStatus] = useState("");

  useEffect(() => {
    if (!connected) return;
    apiFetch("/api/v1/doctor").then((res) => {
      if (res.ok) setDoctor(res.data);
    });
  }, [connected]);

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Live Browser Inspector & Recorder Dock"
        description="Managed browser attachment & verified step capture"
      />

      <div aria-live="polite" className="fl-sr-only">
        {attachStatus}
      </div>

      <div className="fl-card fl-row-between-center">
        <div className="fl-stack-xs">
          <div className="fl-label-xs">Configured Target URL</div>
          <div className="fl-title-sm fl-mono">
            {project?.config?.app?.baseUrl || "Not configured"}
          </div>
          <div className="fl-muted-sm">
            Mode: {project?.config?.app?.mode || "-"} · Trust:{" "}
            {project?.trust?.approved ? "APPROVED" : "UNTRUSTED"}
          </div>
        </div>
        <ActionButton
          variant="primary"
          testId="p04.attach"
          onClick={() => {
            if (!project?.trust?.approved) {
              const msg =
                "Cannot attach browser inspector: workspace trust must be approved first.";
              setAttachStatus(msg);
              onNotify("error", msg);
            } else {
              const msg = `Ready to inspect ${project.config.app.baseUrl} via BrowserRecorder (CLI: featurelens open)`;
              setAttachStatus(msg);
              onNotify("info", msg);
            }
          }}
        >
          <Crosshair size={14} />
          <span>Check Attachment Readiness</span>
        </ActionButton>
      </div>

      {doctor && (
        <div className="fl-card fl-stack-xs fl-mono-sm">
          <div>Node.js: {doctor.nodeVersion}</div>
          <div>Git: {doctor.gitVersion || "Not installed"}</div>
          <div>
            Config File:{" "}
            {doctor.configFound ? "Present" : "Missing (run featurelens init)"}
          </div>
        </div>
      )}
    </m.div>
  );
}

export function SurfaceP05ClickToCode({
  connected,
  onInspect,
  onNotify,
}: SurfaceProps) {
  const [marker, setMarker] = useState("apps/workbench/src/App.tsx:1:1");
  const [result, setResult] = useState<any>(null);

  const inspectMarker = useCallback(async () => {
    if (!connected) {
      onNotify(
        "error",
        "LocalServer disconnected — cannot inspect source files safely.",
      );
      return;
    }
    const res = await apiFetch(
      `/api/v1/c2c/inspect?marker=${encodeURIComponent(marker)}`,
    );
    if (!res.ok) {
      onNotify("error", res.error?.message || "Inspection failed");
      return;
    }
    setResult(res.data);
    onInspect({
      title: res.data?.filePath || marker,
      kind: "Click-to-Code Target",
      sourceFile: res.data?.filePath,
      sourceLine: res.data?.line,
      sourceCol: res.data?.column,
      provenance: res.data?.provenance || "UNKNOWN",
      details: res.data?.error || res.data?.snippet,
    });
  }, [connected, marker, onInspect, onNotify]);

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Click to Code (Source Coordinate Resolver)"
        description="Resolves source markers strictly inside project root and rejects path traversal"
      />

      <div className="fl-row-wrap">
        <input
          value={marker}
          onChange={(e) => setMarker(e.target.value)}
          aria-label="Source marker path"
          placeholder="relative/path.tsx:line:col"
          className="fl-input fl-input-grow fl-mono-sm"
        />
        <ActionButton
          variant="primary"
          onClick={inspectMarker}
          testId="p05.openEditor"
        >
          <Code2 size={14} />
          <span>Resolve Source</span>
        </ActionButton>
      </div>

      <div aria-live="polite">
        {result && (
          <div className="fl-card fl-stack-sm">
            <div>
              <StatusBadge
                label={`${result.provenance}${result.isStale ? " (STALE)" : ""}`}
                tone={result.provenance === "OBSERVED" ? "pass" : "unknown"}
              />
            </div>
            {result.error ? (
              <div className="fl-text-fail">{result.error}</div>
            ) : (
              <div className="fl-stack-sm">
                <div className="fl-mono fl-title-sm">
                  {result.filePath}:{result.line}:{result.column || 1}
                </div>
                {result.snippet && (
                  <pre className="fl-pre">{result.snippet}</pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </m.div>
  );
}
