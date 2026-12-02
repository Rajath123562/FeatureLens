import React, { useState, useEffect, useCallback, useMemo } from "react";
import { ColumnDef } from "@tanstack/react-table";
import { PanelGroup, Panel, PanelResizeHandle } from "react-resizable-panels";
import { m } from "motion/react";
import { apiFetch } from "../api";
import { FeatureItem, RunItem, SurfaceProps } from "../types";
import {
  ActionButton,
  DataTable,
  PageHeader,
  SplitDiffView,
  StatusBadge,
} from "../components/Primitives";

export function SurfaceP10Simulator({ connected, onNotify }: SurfaceProps) {
  const [scenarios, setScenarios] = useState<any[]>([]);
  const [result, setResult] = useState<any>(null);

  useEffect(() => {
    if (!connected) return;
    apiFetch<any[]>("/api/v1/simulator/scenarios").then((res) => {
      if (res.ok && Array.isArray(res.data)) setScenarios(res.data);
    });
  }, [connected]);

  const runScenario = async (scenarioId: string) => {
    const res = await apiFetch("/api/v1/simulator/run", {
      method: "POST",
      body: JSON.stringify({ scenarioId }),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Simulation blocked");
      return;
    }
    setResult(res.data);
    onNotify("info", `Scenario ${scenarioId}: ${res.data?.status}`);
  };

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Real User Simulator & Personas"
        description="Multi-context browser verification and network failure scenarios"
      />

      <div className="fl-stack-sm">
        {scenarios.map((s) => (
          <div key={s.id} className="fl-card fl-row-between-center">
            <div className="fl-stack-xs">
              <div className="fl-title-sm">{s.name}</div>
              <div className="fl-kpi-sub">Category: {s.kind}</div>
            </div>
            <ActionButton
              variant="subtle"
              className="fl-btn-xs"
              onClick={() => runScenario(s.id)}
            >
              Evaluate Scenario
            </ActionButton>
          </div>
        ))}
        {scenarios.length === 0 && (
          <div className="fl-card fl-muted-md">
            Connect LocalServer to list approved simulation scenarios.
          </div>
        )}
      </div>

      <div aria-live="polite">
        {result && (
          <div className="fl-card fl-stack-sm">
            <div className="fl-row-wrap">
              <strong>{result.scenarioId}</strong>
              <StatusBadge label={result.status || "UNKNOWN"} />
              <span className="fl-muted-sm">
                Target: <code className="fl-mono">{result.targetBaseUrl}</code>
              </span>
            </div>
            {result.result && (
              <div className="fl-secondary-sm tabular-nums">
                Contexts launched: {result.result.contextsLaunched} ·
                Interactions: {result.result.interactionsCount}
              </div>
            )}
            {Array.isArray(result.result?.observations) &&
              result.result.observations.map((obs: string, i: number) => (
                <div key={i} className="fl-mono-sm">
                  • {obs}
                </div>
              ))}
            {(result.error || result.result?.error) && (
              <div className="fl-text-fail fl-secondary-sm">
                {result.error || result.result?.error}
              </div>
            )}
          </div>
        )}
      </div>
    </m.div>
  );
}

export function SurfaceP11Tests({
  connected,
  isProfessional,
  onNavigate,
}: SurfaceProps) {
  const [tests, setTests] = useState<any[]>([]);

  useEffect(() => {
    if (!connected) return;
    apiFetch<any[]>("/api/v1/tests").then((res) => {
      if (res.ok && Array.isArray(res.data)) setTests(res.data);
    });
  }, [connected]);

  const columns = useMemo<ColumnDef<any>[]>(() => {
    const cols: ColumnDef<any>[] = [
      {
        accessorKey: "featureName",
        header: "Feature",
        cell: ({ row }) => (
          <span className="fl-title-sm">{row.original.featureName}</span>
        ),
      },
      {
        accessorKey: "approvalStatus",
        header: "Status",
        cell: ({ row }) => (
          <StatusBadge label={row.original.approvalStatus || "DRAFT_ONLY"} />
        ),
      },
      {
        accessorKey: "version",
        header: "Version",
        cell: ({ row }) => (
          <span className="tabular-nums">
            {row.original.version ? `v${row.original.version}` : "-"}
          </span>
        ),
      },
    ];
    if (isProfessional) {
      cols.push({
        accessorKey: "sha256",
        header: "Canonical Hash",
        cell: ({ row }) => (
          <span className="fl-mono tabular-nums">
            {row.original.sha256 ? row.original.sha256.slice(0, 14) : "-"}
          </span>
        ),
      });
    }
    return cols;
  }, [isProfessional]);

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Test Registry & Assertions"
        description="Protected workflow definitions & hashes stored in SQLite"
        actions={
          <ActionButton onClick={() => onNavigate("P25")}>
            Open Workflow Draft Editor
          </ActionButton>
        }
      />

      <DataTable
        data={tests}
        columns={columns}
        caption="Test Registry and Assertions"
        getRowId={(t, idx) => t.workflowVersionId || `${t.featureId}-${idx}`}
        emptyMessage="No registered workflow assertions yet. Create a feature and protect a workflow draft."
      />
    </m.div>
  );
}

export function SurfaceP12Verification({
  runs,
  project,
  connected,
  onNotify,
  onRefreshProject,
  onNavigate,
}: SurfaceProps & { runs: RunItem[] }) {
  const [running, setRunning] = useState(false);

  const runVerification = async () => {
    setRunning(true);
    const res = await apiFetch("/api/v1/runs/start", {
      method: "POST",
      body: JSON.stringify({ scope: "all" }),
    });
    setRunning(false);
    if (!res.ok) {
      onNotify("error", res.error?.message || "Verification failed to execute");
      return;
    }
    onNotify("success", `Verification finished: ${res.data?.verdict}`);
    onRefreshProject();
  };

  const columns = useMemo<ColumnDef<RunItem>[]>(
    () => [
      {
        accessorKey: "id",
        header: "Run ID",
        cell: ({ row }) => (
          <span className="fl-mono tabular-nums">
            {row.original.id.slice(0, 12)}
          </span>
        ),
      },
      {
        accessorKey: "mode",
        header: "Mode",
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge label={row.original.status} />,
      },
      {
        accessorKey: "integrity_status",
        header: "Integrity",
      },
      {
        id: "actions",
        header: "Action",
        enableSorting: false,
        cell: () => (
          <ActionButton
            variant="subtle"
            className="fl-btn-xs"
            onClick={() => onNavigate("P20")}
          >
            Timeline
          </ActionButton>
        ),
      },
    ],
    [onNavigate],
  );

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Verification Runs"
        description="Deterministic Chromium replay history and assertion verdicts"
        actions={
          <ActionButton
            variant="primary"
            onClick={runVerification}
            disabled={!connected || running || !project?.trust?.approved}
            disabledReason="Project trust approval required"
            testId="p12.runAll"
          >
            {running ? "Running Replay..." : "Execute Verification"}
          </ActionButton>
        }
      />

      <div aria-live="polite" className="fl-sr-only">
        {running
          ? "Executing Chromium verification runs"
          : `${runs.length} runs loaded`}
      </div>

      <DataTable
        data={runs}
        columns={columns}
        caption="Verification Runs"
        getRowId={(r) => r.id}
        emptyMessage="No runs recorded yet."
      />
    </m.div>
  );
}

export function SurfaceP13TimeMachine({
  connected,
  features = [],
  onNotify,
}: SurfaceProps & { features?: FeatureItem[] }) {
  const [history, setHistory] = useState<{
    investigations: any[];
    commits: any[];
  }>({ investigations: [], commits: [] });
  const [goodRef, setGoodRef] = useState("HEAD~1");
  const [badRef, setBadRef] = useState("HEAD");
  const [featureId, setFeatureId] = useState("");
  const [jobState, setJobState] = useState<any>(null);
  const [running, setRunning] = useState(false);

  const loadHistory = useCallback(() => {
    if (!connected) return;
    apiFetch<{ investigations: any[]; commits: any[] }>(
      "/api/v1/time-machine/history",
    ).then((res) => {
      if (res.ok && res.data) setHistory(res.data);
    });
  }, [connected]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!featureId && features.length > 0) {
      setFeatureId(features[0]!.id);
    }
  }, [features, featureId]);

  const startBisectJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected) return;
    setRunning(true);
    const res = await apiFetch<{ jobId: string; state: string }>(
      "/api/v2/history/jobs",
      {
        method: "POST",
        body: JSON.stringify({
          goodRef: goodRef.trim() || "HEAD~1",
          badRef: badRef.trim() || "HEAD",
          featureId,
        }),
      },
    );
    if (!res.ok || !res.data?.jobId) {
      setRunning(false);
      onNotify("error", res.error?.message || "Failed to start bisect job");
      return;
    }

    const jobId = res.data.jobId;
    setJobState({ id: jobId, state: res.data.state });

    // Poll until terminal state with bounded iterations
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 350));
      const poll = await apiFetch<any>(`/api/v2/jobs/${jobId}`);
      if (poll.ok && poll.data) {
        setJobState(poll.data);
        if (
          poll.data.state !== "QUEUED" &&
          poll.data.state !== "RUNNING" &&
          poll.data.state !== "CANCELLING"
        ) {
          break;
        }
      }
    }
    setRunning(false);
    loadHistory();
  };

  const trials: any[] = jobState?.result?.trials || [];

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Bug Time Machine (Git Commit History)"
        description="Isolated worktree regression bisect against real Playwright replay outcomes"
      />

      <form onSubmit={startBisectJob} className="fl-card fl-row-wrap">
        <input
          value={goodRef}
          onChange={(e) => setGoodRef(e.target.value)}
          aria-label="Known good Git ref"
          placeholder="Good ref (e.g. HEAD~3)"
          className="fl-input fl-mono-sm fl-input-grow"
        />
        <input
          value={badRef}
          onChange={(e) => setBadRef(e.target.value)}
          aria-label="Known bad Git ref"
          placeholder="Bad ref (e.g. HEAD)"
          className="fl-input fl-mono-sm fl-input-grow"
        />
        <select
          aria-label="Feature workflow for bisect"
          value={featureId}
          onChange={(e) => setFeatureId(e.target.value)}
          className="fl-select fl-input-grow"
        >
          {features.length === 0 && (
            <option value="">No approved workflows</option>
          )}
          {features.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <ActionButton
          type="submit"
          variant="primary"
          disabled={!connected || running}
          testId="p13.startBisect"
        >
          {running ? "Bisecting..." : "Run Worktree Bisect"}
        </ActionButton>
      </form>

      <div aria-live="polite">
        {jobState && (
          <div className="fl-card fl-stack-sm">
            <div className="fl-row-between-center">
              <div className="fl-title-sm fl-mono">
                Bisect Job {jobState.id?.slice(0, 12)}
              </div>
              <StatusBadge label={jobState.state || "QUEUED"} />
            </div>
            {jobState.result?.firstBadCommit && (
              <div className="fl-code-box">
                First bad commit: {jobState.result.firstBadCommit} (parent:{" "}
                {jobState.result.parentOfFirstBad || "-"})
              </div>
            )}
            {jobState.error && (
              <div className="fl-text-fail fl-secondary-sm">
                {jobState.error.message || jobState.error.code}
              </div>
            )}
            {trials.length > 0 && (
              <div className="fl-table-wrap">
                <table className="fl-table">
                  <thead>
                    <tr>
                      <th>Commit</th>
                      <th>Outcome</th>
                      <th>Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trials.map((t, idx) => (
                      <tr key={`${t.commit}-${idx}`}>
                        <td className="fl-mono-sm">{t.commit?.slice(0, 10)}</td>
                        <td>
                          <StatusBadge label={t.outcome} />
                        </td>
                        <td className="tabular-nums fl-muted-sm">
                          {t.durationMs}ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="fl-table-wrap">
        <div className="fl-table-header">
          <span className="tabular-nums">
            Recent Repository Commits ({history.commits.length})
          </span>
        </div>
        {history.commits.length === 0 ? (
          <div className="fl-card fl-muted-md">
            No Git commit history available.
          </div>
        ) : (
          <table className="fl-table">
            <thead>
              <tr>
                <th>Commit</th>
                <th>Subject</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {history.commits.map((c) => (
                <tr key={c.hash}>
                  <td className="fl-mono-sm fl-text-accent">
                    {c.hash?.slice(0, 8)}
                  </td>
                  <td>{c.subject}</td>
                  <td className="fl-muted-sm tabular-nums">
                    {c.date ? new Date(c.date).toLocaleString() : "-"}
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

export function SurfaceP14RepairArena({ connected, onNotify }: SurfaceProps) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [jobState, setJobState] = useState<any>(null);
  const [running, setRunning] = useState(false);
  const [baseRef, setBaseRef] = useState("HEAD");
  const [patchA, setPatchA] = useState(
    "--- a/src/handler.ts\n+++ b/src/handler.ts\n@@ -1 +1 @@\n-return false;\n+return true;",
  );
  const [patchB, setPatchB] = useState(
    "--- a/src/alt.ts\n+++ b/src/alt.ts\n@@ -1 +1 @@\n-return true;\n+return false;",
  );

  const loadJobs = useCallback(async () => {
    if (!connected) return;
    const res = await apiFetch<any[]>("/api/v1/arena/jobs");
    if (res.ok && Array.isArray(res.data)) setJobs(res.data);
  }, [connected]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const countDiffLines = (p: string) =>
    p
      .split(/\r?\n/)
      .filter(
        (l) =>
          (l.startsWith("+") && !l.startsWith("+++")) ||
          (l.startsWith("-") && !l.startsWith("---")),
      ).length;

  const evaluateCandidatePatches = async () => {
    if (!connected) return;
    setRunning(true);
    const res = await apiFetch<{ jobId: string; state: string }>(
      "/api/v2/arena/jobs",
      {
        method: "POST",
        body: JSON.stringify({
          baseRef: baseRef.trim() || "HEAD",
          candidates: [
            {
              id: "cand-a",
              name: "Candidate Patch A",
              patchContent: patchA,
              linesChanged: Math.max(1, countDiffLines(patchA)),
            },
            {
              id: "cand-b",
              name: "Candidate Patch B",
              patchContent: patchB,
              linesChanged: Math.max(1, countDiffLines(patchB)),
            },
          ],
        }),
      },
    );
    if (!res.ok || !res.data?.jobId) {
      setRunning(false);
      onNotify("error", res.error?.message || "Repair Arena blocked");
      return;
    }

    const jobId = res.data.jobId;
    setJobState({ id: jobId, state: res.data.state });

    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 300));
      const poll = await apiFetch<any>(`/api/v2/jobs/${jobId}`);
      if (poll.ok && poll.data) {
        setJobState(poll.data);
        if (
          poll.data.state !== "QUEUED" &&
          poll.data.state !== "RUNNING" &&
          poll.data.state !== "CANCELLING"
        ) {
          break;
        }
      }
    }
    setRunning(false);
    loadJobs();
  };

  const comparison = jobState?.result;

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Agent Repair Arena"
        description="Isolated worktree patch application and deterministic replay evaluation"
        actions={
          <div className="fl-row-wrap">
            <input
              value={baseRef}
              onChange={(e) => setBaseRef(e.target.value)}
              aria-label="Base Git ref for Repair Arena"
              placeholder="Base ref (e.g. HEAD)"
              className="fl-input fl-mono-sm"
            />
            <ActionButton
              variant="primary"
              onClick={evaluateCandidatePatches}
              disabled={!connected || running}
              testId="p14.evaluate"
            >
              {running
                ? "Evaluating Worktrees..."
                : "Evaluate Candidate Patches"}
            </ActionButton>
          </div>
        }
      />

      <div className="fl-split-2">
        <label className="fl-card fl-stack-sm">
          <span className="fl-label-sm">Candidate Patch A (Unified Diff)</span>
          <textarea
            rows={5}
            value={patchA}
            onChange={(e) => setPatchA(e.target.value)}
            className="fl-textarea"
          />
        </label>
        <label className="fl-card fl-stack-sm">
          <span className="fl-label-sm">Candidate Patch B (Unified Diff)</span>
          <textarea
            rows={5}
            value={patchB}
            onChange={(e) => setPatchB(e.target.value)}
            className="fl-textarea"
          />
        </label>
      </div>

      <SplitDiffView
        oldValue={patchA}
        newValue={patchB}
        leftTitle="Candidate Patch A"
        rightTitle="Candidate Patch B"
      />

      <div aria-live="polite">
        {comparison && (
          <div className="fl-card fl-stack-sm">
            <div className="fl-row-between-center">
              <div className="fl-title-sm">
                Verdict: {comparison.verdict} — {comparison.rationale}
              </div>
              <StatusBadge label={comparison.verdict || "COMPLETE"} />
            </div>
            {(comparison.candidates || []).map((c: any) => (
              <div
                key={c.candidateId}
                className="fl-section-divider fl-row-between-center fl-secondary-sm"
              >
                <span>
                  {c.name}: score{" "}
                  <span className="tabular-nums">{c.score}</span>
                </span>
                <StatusBadge
                  label={
                    c.disqualified
                      ? `DISQUALIFIED: ${c.disqualificationReason}`
                      : "INTACT"
                  }
                  tone={c.disqualified ? "fail" : "pass"}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="fl-card fl-secondary-sm tabular-nums">
        Recorded Arena Jobs: {jobs.length}
      </div>
    </m.div>
  );
}

export function SurfaceP20Timeline({
  runs,
  connected,
}: SurfaceProps & { runs: RunItem[] }) {
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [timeline, setTimeline] = useState<any>(null);

  useEffect(() => {
    if (!selectedRunId && runs.length > 0) {
      setSelectedRunId(runs[0]!.id);
    }
  }, [runs, selectedRunId]);

  useEffect(() => {
    if (!connected || !selectedRunId) return;
    apiFetch(`/api/v1/runs/${selectedRunId}/timeline`).then((res) => {
      if (res.ok) setTimeline(res.data);
    });
  }, [connected, selectedRunId]);

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Execution Timeline & Step Trace"
        description="Ordered replay steps and assertion comparisons from SQLite"
        actions={
          runs.length > 0 ? (
            <select
              aria-label="Select verification run"
              value={selectedRunId}
              onChange={(e) => setSelectedRunId(e.target.value)}
              className="fl-select fl-mono-sm"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id.slice(0, 12)} ({r.status})
                </option>
              ))}
            </select>
          ) : undefined
        }
      />

      <div aria-live="polite">
        {!timeline ? (
          <div className="fl-card fl-muted-md">
            No verification run selected or executed yet.
          </div>
        ) : (
          <div className="fl-split-panel-wrap">
            <PanelGroup
              direction="horizontal"
              autoSaveId="fl-p20-timeline-split"
            >
              <Panel defaultSize={40} minSize={25}>
                <div className="fl-card fl-stack-sm">
                  <div className="fl-title-sm fl-mono">
                    Run {timeline.run.id.slice(0, 12)}
                  </div>
                  <StatusBadge label={timeline.run.status} />
                  <div className="fl-muted-sm tabular-nums">
                    Scope: {timeline.run.mode} · Steps:{" "}
                    {(timeline.stepResults || []).length}
                  </div>
                </div>
              </Panel>
              <PanelResizeHandle className="fl-panel-handle" />
              <Panel defaultSize={60} minSize={35}>
                <div className="fl-card fl-stack-sm">
                  {(timeline.stepResults || []).length === 0 ? (
                    <div className="fl-muted-md">
                      0 recorded step results in this run.
                    </div>
                  ) : (
                    (timeline.stepResults || []).map((s: any) => (
                      <div
                        key={s.id}
                        className="fl-section-divider fl-row-between-center fl-mono-sm tabular-nums"
                      >
                        <span>Step #{s.ordinal}</span>
                        <StatusBadge label={s.verdict} />
                        <span className="fl-muted-sm">{s.duration_ms}ms</span>
                      </div>
                    ))
                  )}
                </div>
              </Panel>
            </PanelGroup>
          </div>
        )}
      </div>
    </m.div>
  );
}

export function SurfaceP25Draft({
  features,
  connected,
  onNotify,
  onRefreshProject,
}: SurfaceProps & { features: FeatureItem[] }) {
  const [selectedFeatureId, setSelectedFeatureId] = useState("");
  const [targetUrl, setTargetUrl] = useState("/");
  const [expectedTitle, setExpectedTitle] = useState("FeatureLens");
  const [reason, setReason] = useState("Initial protected baseline");

  useEffect(() => {
    if (!selectedFeatureId && features.length > 0) {
      setSelectedFeatureId(features[0]!.id);
    }
  }, [features, selectedFeatureId]);

  const handleProtect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFeatureId) {
      onNotify("error", "Create or select a feature first.");
      return;
    }
    const res = await apiFetch(
      `/api/v1/features/${selectedFeatureId}/protect`,
      {
        method: "POST",
        body: JSON.stringify({
          reason,
          steps: [
            {
              id: "step-goto",
              ordinal: 0,
              type: "goto",
              value: { literal: targetUrl },
            },
            {
              id: "step-assert",
              ordinal: 1,
              type: "assert",
              assertion: {
                type: "text_contains",
                target: { kind: "css", value: "body" },
                expected: expectedTitle,
              },
            },
          ],
        }),
      },
    );
    if (!res.ok) {
      onNotify("error", res.error?.message || "Protection failed");
      return;
    }
    onNotify(
      "success",
      `Protected workflow version v${res.data?.version} saved with SHA-256 ${res.data?.sha256?.slice(0, 12)}`,
    );
    onRefreshProject();
  };

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Workflow Draft & Assertion Editor"
        description="Author deterministic steps and explicit assertions, then promote to immutable baseline"
      />

      <form onSubmit={handleProtect} className="fl-card fl-stack-md">
        <label className="fl-stack-xs">
          <span className="fl-label-sm">Target Feature</span>
          <select
            value={selectedFeatureId}
            onChange={(e) => setSelectedFeatureId(e.target.value)}
            className="fl-input-inset"
          >
            {features.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>

        <label className="fl-stack-xs">
          <span className="fl-label-sm">Step 1 (goto path)</span>
          <input
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            className="fl-input-inset fl-mono-sm"
          />
        </label>

        <label className="fl-stack-xs">
          <span className="fl-label-sm">Step 2 (assert body contains)</span>
          <input
            value={expectedTitle}
            onChange={(e) => setExpectedTitle(e.target.value)}
            className="fl-input-inset"
          />
        </label>

        <label className="fl-stack-xs">
          <span className="fl-label-sm">Approval Reason</span>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="fl-input-inset"
          />
        </label>

        <ActionButton
          type="submit"
          variant="primary"
          disabled={!connected || features.length === 0}
          className="fl-align-start"
        >
          Save & Protect Baseline
        </ActionButton>
      </form>
    </m.div>
  );
}
