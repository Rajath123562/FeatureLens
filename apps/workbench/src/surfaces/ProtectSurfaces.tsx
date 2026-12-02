import React, { useState, useEffect, useCallback } from "react";
import { PanelGroup, Panel, PanelResizeHandle } from "react-resizable-panels";
import { m } from "motion/react";
import { RefreshCw } from "lucide-react";
import { apiFetch } from "../api";
import { SurfaceProps } from "../types";
import {
  ActionButton,
  GraphiteTabs,
  PageHeader,
  SplitDiffView,
  StatusBadge,
} from "../components/Primitives";

export function SurfaceP06Radar({
  connected,
  isProfessional,
  onNavigate,
  onNotify,
}: SurfaceProps) {
  const [baseRef, setBaseRef] = useState("");
  const [radarData, setRadarData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const analyze = useCallback(
    async (refOverride?: string) => {
      if (!connected) return;
      setLoading(true);
      const res = await apiFetch("/api/v1/radar/analyze", {
        method: "POST",
        body: JSON.stringify({ baseRef: refOverride ?? baseRef }),
      });
      setLoading(false);
      if (!res.ok) {
        onNotify("error", res.error?.message || "Impact analysis failed");
        return;
      }
      setRadarData(res.data);
    },
    [connected, onNotify],
  );

  useEffect(() => {
    analyze("");
  }, [analyze]);

  const changedFiles = radarData?.changedFiles || [];
  const summary = radarData?.analysis?.summary;

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Git Impact & Risks"
        description="AST blast radius analysis against recorded workflow baselines"
        actions={
          <ActionButton
            variant="primary"
            onClick={() => onNavigate("P12")}
            testId="p06.runReplay"
          >
            Open Verification Runs
          </ActionButton>
        }
      />

      <div className="fl-row-wrap">
        <input
          value={baseRef}
          onChange={(e) => setBaseRef(e.target.value)}
          aria-label="Base Git ref for diff"
          placeholder="Optional base ref (e.g. origin/main)"
          className="fl-input fl-input-grow fl-mono-sm"
        />
        <ActionButton
          onClick={() => analyze()}
          disabled={!connected || loading}
        >
          <RefreshCw size={14} />
          <span>{loading ? "Analyzing..." : "Analyze Git Diff"}</span>
        </ActionButton>
      </div>

      <div className="fl-split-2" aria-live="polite">
        <div className="fl-card fl-stack-xs">
          <div className="fl-kpi-label">Impact Summary</div>
          <div className="fl-kpi-value-sm tabular-nums">
            {summary
              ? `${summary.selectedCount} / ${summary.totalWorkflows} workflows selected`
              : "Awaiting analysis"}
          </div>
          {isProfessional && summary && (
            <div className="fl-secondary-sm tabular-nums">
              Direct: {summary.directCount} · Indirect: {summary.indirectCount}{" "}
              · Global: {summary.globalCount} · Unknown: {summary.unknownCount}
            </div>
          )}
        </div>

        <div className="fl-card fl-stack-sm">
          <div className="fl-kpi-label tabular-nums">
            Changed Files ({changedFiles.length})
          </div>
          <div className="fl-stack-xs fl-max-scroll-sm">
            {changedFiles.map((f: any) => (
              <div key={f.path} className="fl-code-box">
                [{f.status}] {f.path}
              </div>
            ))}
            {changedFiles.length === 0 && (
              <div className="fl-muted-sm">
                Working tree clean relative to {radarData?.baseRef || "HEAD"}.
              </div>
            )}
          </div>
        </div>
      </div>
    </m.div>
  );
}

export function SurfaceP07Diff({ connected, onNotify }: SurfaceProps) {
  const [diffState, setDiffState] = useState<any>(null);
  const [domainFilter, setDomainFilter] = useState<string>("ALL");

  const loadDiff = useCallback(() => {
    if (!connected) return;
    apiFetch("/api/v1/diff").then((res) => {
      if (res.ok) setDiffState(res.data);
    });
  }, [connected]);

  useEffect(() => {
    loadDiff();
  }, [loadDiff]);

  const captureSnapshotFromLatestRun = async () => {
    const runsRes = await apiFetch<any[]>("/api/v1/runs");
    const latestRun =
      runsRes.ok && Array.isArray(runsRes.data) ? runsRes.data[0] : null;
    if (!latestRun) {
      onNotify(
        "error",
        "Run verification first before capturing a behaviour snapshot.",
      );
      return;
    }
    const snapRes = await apiFetch("/api/v2/snapshots", {
      method: "POST",
      body: JSON.stringify({ runId: latestRun.id }),
    });
    if (!snapRes.ok) {
      onNotify("error", snapRes.error?.message || "Failed to capture snapshot");
      return;
    }
    onNotify(
      "success",
      `Captured behaviour snapshot ${snapRes.data?.snapshotId}`,
    );
    loadDiff();
  };

  const items = (diffState?.diff?.items || []).filter(
    (item: any) =>
      domainFilter === "ALL" ||
      String(item.domain).toUpperCase() === domainFilter,
  );

  const baselineJson = JSON.stringify(
    items.map((i: any) => ({
      domain: i.domain,
      key: i.key,
      expected: i.baseline ?? i.expected ?? "baseline",
    })),
    null,
    2,
  );
  const candidateJson = JSON.stringify(
    items.map((i: any) => ({
      domain: i.domain,
      key: i.key,
      actual: i.candidate ?? i.actual ?? i.change,
      verdict: i.verdict,
    })),
    null,
    2,
  );

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Multi-Domain Behaviour Diff"
        description="Compares aligned baseline and candidate execution snapshots across DOM, Network, and Database"
        actions={
          <ActionButton
            variant="primary"
            onClick={captureSnapshotFromLatestRun}
            disabled={!connected}
          >
            Capture Snapshot
          </ActionButton>
        }
      />

      <GraphiteTabs
        value={domainFilter}
        onValueChange={setDomainFilter}
        ariaLabel="Filter behaviour diff domain"
        items={[
          { value: "ALL", label: "ALL" },
          { value: "DOM", label: "DOM" },
          { value: "NETWORK", label: "NETWORK" },
          { value: "DATABASE", label: "DATABASE" },
          { value: "VISUAL", label: "VISUAL" },
          { value: "PERFORMANCE", label: "PERFORMANCE" },
          { value: "ACCESSIBILITY", label: "ACCESSIBILITY" },
        ]}
      />

      <div aria-live="polite">
        {!diffState?.comparable ? (
          <div className="fl-card fl-muted-md">
            {diffState?.reason ||
              "Capture at least 2 behaviour snapshots to compute a multidomain diff."}
          </div>
        ) : (
          <div className="fl-split-panel-wrap">
            <PanelGroup direction="horizontal" autoSaveId="fl-p07-diff-split">
              <Panel defaultSize={45} minSize={30}>
                <div className="fl-card fl-stack-sm">
                  <div className="fl-title-sm tabular-nums">
                    Total: {diffState.diff.summary.total} · Changed:{" "}
                    {diffState.diff.summary.changed} · Failed:{" "}
                    {diffState.diff.summary.failed}
                  </div>
                  {items.map((item: any) => (
                    <div
                      key={item.id}
                      className="fl-section-divider fl-mono-sm"
                    >
                      <strong>
                        [{item.domain}] {item.key}
                      </strong>
                      : {item.change} ({item.verdict}) — {item.reason}
                    </div>
                  ))}
                </div>
              </Panel>
              <PanelResizeHandle className="fl-panel-handle" />
              <Panel defaultSize={55} minSize={35}>
                <div className="fl-card">
                  <SplitDiffView
                    oldValue={baselineJson}
                    newValue={candidateJson}
                    leftTitle="Baseline Snapshot"
                    rightTitle="Candidate Snapshot"
                  />
                </div>
              </Panel>
            </PanelGroup>
          </div>
        )}
      </div>
    </m.div>
  );
}

export function SurfaceP08Regressions({
  connected,
  onInspect,
  onNavigate,
  onNotify,
}: SurfaceProps) {
  const [regressions, setRegressions] = useState<any[]>([]);
  const [diagnosis, setDiagnosis] = useState<any>(null);

  useEffect(() => {
    if (!connected) return;
    apiFetch<any[]>("/api/v1/regressions").then((res) => {
      if (res.ok && Array.isArray(res.data)) setRegressions(res.data);
    });
  }, [connected]);

  const runDiagnosis = async (workflowId: string) => {
    const res = await apiFetch("/api/v1/regressions/diagnose", {
      method: "POST",
      body: JSON.stringify({ workflowId }),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Root cause analysis failed");
      return;
    }
    setDiagnosis(res.data);
    onInspect({
      title: `Diagnosis: ${workflowId}`,
      kind: "Root Cause Assistant",
      provenance: "INFERRED",
      details: res.data?.summary,
    });
  };

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Regressions & Incident Diagnosis"
        description="Active failing workflows and deterministic suspect file ranking"
      />

      <div className="fl-card fl-row-between-center" aria-live="polite">
        <div>
          <StatusBadge
            label={
              regressions.length === 0
                ? "0 OPEN FAILURES"
                : `${regressions.length} REGRESSION(S)`
            }
            tone={regressions.length === 0 ? "pass" : "fail"}
          />
        </div>

        <ActionButton
          onClick={() =>
            runDiagnosis(regressions[0]?.workflow_version_id || "workspace")
          }
          testId="p08.diagnose"
        >
          Run Root Cause Diagnostic
        </ActionButton>
      </div>

      {diagnosis && (
        <div className="fl-card fl-stack-sm" aria-live="polite">
          <div className="fl-row-between-center">
            <div className="fl-title-sm">{diagnosis.summary}</div>
            <ActionButton
              variant="subtle"
              className="fl-btn-xs"
              onClick={() => onNavigate("P15")}
            >
              Open Agent Context Studio
            </ActionButton>
          </div>
          {(diagnosis.rankedCandidates || []).map((c: any) => (
            <div
              key={c.filePath}
              className="fl-row-between-center fl-mono-sm fl-section-divider"
            >
              <span>
                {c.filePath} (Score {c.score}, {c.confidence}) —{" "}
                {(c.reasons || []).join("; ")}
              </span>
              <ActionButton
                className="fl-btn-xs"
                onClick={() =>
                  onInspect({
                    title: c.filePath,
                    kind: "Suspect Source File",
                    sourceFile: c.filePath,
                    provenance: "INFERRED",
                    details: (c.reasons || []).join("; "),
                  })
                }
              >
                Inspect
              </ActionButton>
            </div>
          ))}
        </div>
      )}
    </m.div>
  );
}

export function SurfaceP09Contracts({ connected, onNotify }: SurfaceProps) {
  const [contracts, setContracts] = useState<any[]>([]);
  const [name, setName] = useState("");

  const loadContracts = useCallback(async () => {
    if (!connected) return;
    const res = await apiFetch<any[]>("/api/v1/contracts");
    if (res.ok && Array.isArray(res.data)) setContracts(res.data);
  }, [connected]);

  useEffect(() => {
    loadContracts();
  }, [loadContracts]);

  const createDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await apiFetch("/api/v1/contracts", {
      method: "POST",
      body: JSON.stringify({
        name: name.trim(),
        reason: "Created via Workbench UI",
      }),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Failed to create contract");
      return;
    }
    setName("");
    onNotify("success", `Created draft contract ${res.data?.id}`);
    loadContracts();
  };

  const approveContract = async (id: string, expectedSha256: string) => {
    const res = await apiFetch(`/api/v1/contracts/${id}/approve`, {
      method: "POST",
      body: JSON.stringify({
        expectedSha256,
        reason: "Approved via Workbench UI",
      }),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Contract approval blocked");
      return;
    }
    onNotify("success", `Approved contract ${id}`);
    loadContracts();
  };

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Change Contracts & Guardians"
        description="Hash-verified API/DB/Behaviour change contracts persisted in SQLite"
      />

      <form onSubmit={createDraft} className="fl-row-wrap">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="New change contract name"
          placeholder="New change contract name..."
          className="fl-input fl-input-grow"
        />
        <ActionButton type="submit" variant="primary">
          Draft Contract
        </ActionButton>
      </form>

      <div aria-live="polite">
        {contracts.length === 0 ? (
          <div className="fl-card fl-muted-md">
            No change contracts defined yet.
          </div>
        ) : (
          <div className="fl-stack-md">
            {contracts.map((c) => (
              <div key={c.id} className="fl-card fl-row-between-center">
                <div className="fl-stack-xs">
                  <div>
                    <StatusBadge
                      label={`${c.status || "DRAFT"} (v${c.version || 1})`}
                      tone={c.status === "APPROVED" ? "pass" : "warn"}
                    />
                  </div>
                  <div className="fl-title-sm">{c.name}</div>
                  <div className="fl-mono-sm fl-muted-sm tabular-nums">
                    Hash: {c.sha256?.slice(0, 16) || "-"}
                  </div>
                </div>
                <div className="fl-row-wrap">
                  <ActionButton
                    variant="subtle"
                    onClick={() => approveContract(c.id, c.sha256)}
                    testId="p09.approveContract"
                    disabled={c.status === "REVOKED"}
                    disabledReason="Revoked contract requires new draft revision"
                  >
                    Approve Contract
                  </ActionButton>
                  <ActionButton
                    variant="danger"
                    onClick={async () => {
                      const res = await apiFetch(
                        `/api/v1/contracts/${c.id}/revoke`,
                        {
                          method: "POST",
                          body: JSON.stringify({
                            expectedSha256: c.sha256,
                            reason: "Revoked via Workbench UI",
                          }),
                        },
                      );
                      if (!res.ok) {
                        onNotify(
                          "error",
                          res.error?.message || "Revoke failed",
                        );
                        return;
                      }
                      onNotify("info", `Revoked contract ${c.id}`);
                      loadContracts();
                    }}
                    disabled={c.status === "REVOKED"}
                  >
                    Revoke
                  </ActionButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </m.div>
  );
}

export function SurfaceP19Watch({ connected, onNotify }: SurfaceProps) {
  const [watchStatus, setWatchStatus] = useState<any>(null);

  const loadWatch = useCallback(async () => {
    if (!connected) return;
    const res = await apiFetch("/api/v1/watch/status");
    if (res.ok) setWatchStatus(res.data);
  }, [connected]);

  useEffect(() => {
    loadWatch();
  }, [loadWatch]);

  const toggle = async () => {
    const res = await apiFetch("/api/v1/watch/toggle", { method: "POST" });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Could not toggle watcher");
      return;
    }
    onNotify("info", `Watcher state: ${res.data?.state}`);
    loadWatch();
  };

  const state = watchStatus?.state || "PAUSED";
  const events = watchStatus?.events || [];

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Continuous Watch Engine"
        description={`State: ${state} · Debounce: ${watchStatus?.debounceMs || 300}ms`}
        actions={
          <ActionButton
            variant={
              state === "PAUSED" || state === "STOPPED" ? "primary" : "default"
            }
            onClick={toggle}
            testId="p19.startWatch"
          >
            {state === "PAUSED" || state === "STOPPED"
              ? "Resume Watch"
              : "Pause Watch"}
          </ActionButton>
        }
      />

      <div className="fl-card fl-stack-sm" aria-live="polite">
        <div className="fl-kpi-label tabular-nums">
          Persisted Watch Events ({events.length})
        </div>
        {events.length === 0 ? (
          <div className="fl-muted-sm">No watch events logged yet.</div>
        ) : (
          events.map((ev: any) => (
            <div
              key={ev.id}
              className="fl-section-divider fl-mono-sm tabular-nums"
            >
              [{ev.state}] {ev.reason} ({new Date(ev.at).toLocaleTimeString()})
            </div>
          ))
        )}
      </div>
    </m.div>
  );
}
