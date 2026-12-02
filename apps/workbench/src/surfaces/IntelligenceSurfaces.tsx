import React, { useState, useEffect, useCallback, useMemo } from "react";
import { ColumnDef } from "@tanstack/react-table";
import { m } from "motion/react";
import { apiFetch } from "../api";
import { SurfaceProps } from "../types";
import {
  ActionButton,
  ConfirmDialog,
  DataTable,
  PageHeader,
  StatusBadge,
} from "../components/Primitives";

export function SurfaceP15AgentContext({ connected }: SurfaceProps) {
  const [ctxData, setCtxData] = useState<any>(null);

  useEffect(() => {
    if (!connected) return;
    apiFetch("/api/v1/context/preview").then((res) => {
      if (res.ok) setCtxData(res.data);
    });
  }, [connected]);

  const context = ctxData?.context;
  const preflight = ctxData?.preflight;

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Agent Context Studio & Preflight"
        description="Bounded, secret-scrubbed agent handover bundle & change preflight"
      />

      <div aria-live="polite">
        {!context ? (
          <div className="fl-card fl-muted-md">
            Connect LocalServer to generate a live bounded context package.
          </div>
        ) : (
          <div className="fl-stack-md">
            <div className="fl-card fl-mono-sm tabular-nums">
              Estimated Tokens: {context.estimatedTokens} · Bytes:{" "}
              {context.byteSize} · Snippets:{" "}
              {context.sourceSnippets?.length || 0} · Omitted:{" "}
              {context.omittedFilesCount} · Redacted: {String(context.redacted)}
            </div>
            {preflight && (
              <div className="fl-card fl-stack-xs">
                <div className="fl-row-wrap">
                  <strong>Preflight Risk:</strong>
                  <StatusBadge label={preflight.riskLevel || "UNKNOWN"} />
                </div>
                <div className="fl-secondary-sm">
                  {preflight.recommendation}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </m.div>
  );
}

export function SurfaceP16Passport({ connected, onNotify }: SurfaceProps) {
  const [passportInfo, setPassportInfo] = useState<any>(null);

  const loadPassport = useCallback(() => {
    if (!connected) return;
    apiFetch("/api/v1/passport/show").then((res) => {
      if (res.ok) setPassportInfo(res.data);
    });
  }, [connected]);

  useEffect(() => {
    loadPassport();
  }, [loadPassport]);

  const generateForLatestRun = async () => {
    const runsRes = await apiFetch<any[]>("/api/v1/runs");
    const latestRun =
      runsRes.ok && Array.isArray(runsRes.data) ? runsRes.data[0] : null;
    if (!latestRun) {
      onNotify(
        "error",
        "Execute a verification run first to generate a passport.",
      );
      return;
    }
    const res = await apiFetch("/api/v2/passports", {
      method: "POST",
      body: JSON.stringify({ runId: latestRun.id }),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Failed to generate passport");
      return;
    }
    onNotify("success", `Generated Evidence Passport ${res.data?.passportId}`);
    loadPassport();
  };

  const passport = passportInfo?.passport;
  const verification = passportInfo?.verification;

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Evidence Passport Manifest"
        description="Cryptographically hashed execution manifest (hash integrity ≠ correctness proof)"
        actions={
          <ActionButton
            variant="primary"
            onClick={generateForLatestRun}
            disabled={!connected}
          >
            Generate Passport
          </ActionButton>
        }
      />

      <div className="fl-card fl-stack-sm" aria-live="polite">
        {!passport ? (
          <div className="fl-muted-md">
            No verification run or passport recorded yet.
          </div>
        ) : (
          <div className="fl-stack-xs">
            <div className="fl-mono-break">
              Passport ID: {passport.passportId}
            </div>
            <div className="fl-mono-break">SHA-256: {passport.sha256}</div>
            {passport.alg && (
              <div className="fl-mono-sm">Algorithm: {passport.alg}</div>
            )}
            <div>
              <StatusBadge
                label={`Integrity Check: ${verification?.valid ? "VALID" : "TAMPERED / INVALID"}`}
                tone={verification?.valid ? "pass" : "fail"}
              />
            </div>
          </div>
        )}
      </div>
    </m.div>
  );
}

interface GateSummaryRow {
  groupId: string;
  title: string;
  statusLabel: string;
  targetGateId: string;
}

export function SurfaceP17Release({ connected, onNavigate }: SurfaceProps) {
  const [verdictData, setVerdictData] = useState<any>(null);

  useEffect(() => {
    if (!connected) return;
    apiFetch("/api/v1/release/verdict").then((res) => {
      if (res.ok) setVerdictData(res.data);
    });
  }, [connected]);

  const gates = verdictData?.gates || [];
  const flCount = gates.filter(
    (g: any) => g.id.startsWith("FL-") && g.status === "PASS",
  ).length;
  const flTotal = gates.filter((g: any) => g.id.startsWith("FL-")).length;
  const uAutoPass = gates.filter(
    (g: any) => g.id.startsWith("U-") && g.id !== "U-52" && g.status === "PASS",
  ).length;
  const uAutoTotal = gates.filter(
    (g: any) => g.id.startsWith("U-") && g.id !== "U-52",
  ).length;
  const gCount = gates.filter(
    (g: any) => g.id.startsWith("G-") && g.status === "PASS",
  ).length;
  const gTotal = gates.filter((g: any) => g.id.startsWith("G-")).length;
  const u52Gate = gates.find((g: any) => g.id === "U-52");

  const rows: GateSummaryRow[] = useMemo(() => {
    if (gates.length === 0) return [];
    return [
      {
        groupId: "FL-00..FL-37",
        title: "Original Acceptance Gates",
        statusLabel: `${flCount}/${flTotal} PASS`,
        targetGateId: "FL-00",
      },
      {
        groupId: "U-01..U-51",
        title: "Automated Upgrade Gates",
        statusLabel: `${uAutoPass}/${uAutoTotal} PASS`,
        targetGateId: "U-01",
      },
      {
        groupId: "U-52",
        title: "Independent Human Beta Cohort (>= 20 testers)",
        statusLabel: u52Gate?.status || "UNVERIFIED",
        targetGateId: "U-52",
      },
      {
        groupId: "G-01..G-20",
        title: "Graphite UI Transformation Gates",
        statusLabel: `${gCount}/${gTotal} PASS`,
        targetGateId: "G-01",
      },
    ];
  }, [
    gates.length,
    flCount,
    flTotal,
    uAutoPass,
    uAutoTotal,
    u52Gate,
    gCount,
    gTotal,
  ]);

  const columns = useMemo<ColumnDef<GateSummaryRow>[]>(
    () => [
      {
        accessorKey: "groupId",
        header: "Gate Group",
        cell: ({ row }) => (
          <span className="fl-mono tabular-nums">{row.original.groupId}</span>
        ),
      },
      {
        accessorKey: "title",
        header: "Title",
      },
      {
        accessorKey: "statusLabel",
        header: "Status",
        cell: ({ row }) => (
          <span className="fl-title-sm tabular-nums">
            {row.original.statusLabel}
          </span>
        ),
      },
      {
        id: "action",
        header: "Action",
        enableSorting: false,
        cell: ({ row }) => (
          <ActionButton
            variant="subtle"
            className="fl-btn-xs"
            onClick={() => onNavigate("P23", row.original.targetGateId)}
          >
            Inspect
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
        title="Release Intelligence & Acceptance Gates"
        description="Combined gate audit read live from release-evidence manifest"
        actions={
          <div className="fl-row-wrap" aria-live="polite">
            <StatusBadge
              label={`UI UPGRADE: ${verdictData?.uiUpgradeVerdict || "UNVERIFIED"}`}
              tone={verdictData?.uiUpgradeVerdict === "READY" ? "pass" : "warn"}
            />
            <StatusBadge
              label={`FULL PRODUCT: ${verdictData?.fullProductVerdict || "NOT READY"}`}
              tone="warn"
            />
          </div>
        }
      />

      <DataTable
        data={rows}
        columns={columns}
        caption="Release Acceptance Gate Summary"
        getRowId={(r) => r.groupId}
        emptyMessage="No GATE_RESULTS.json loaded yet. Run npm run verify:release to evaluate gates."
      />
    </m.div>
  );
}

export function SurfaceP18Settings({
  project,
  connected,
  theme,
  onThemeChange,
  onNotify,
  onRefreshProject,
}: SurfaceProps & {
  theme: "dark" | "light";
  onThemeChange: (t: "dark" | "light") => void;
}) {
  const [purgePreview, setPurgePreview] = useState<{
    deletedCount: number;
    freedBytes: number;
  } | null>(null);
  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);
  const [baseUrlInput, setBaseUrlInput] = useState(
    project?.config?.app?.baseUrl || "http://127.0.0.1:5173",
  );
  const [retentionInput, setRetentionInput] = useState(
    String(project?.config?.privacy?.retentionDays ?? 7),
  );

  useEffect(() => {
    if (project?.config?.app?.baseUrl) {
      setBaseUrlInput(project.config.app.baseUrl);
    }
    if (project?.config?.privacy?.retentionDays !== undefined) {
      setRetentionInput(String(project.config.privacy.retentionDays));
    }
  }, [project?.config?.app?.baseUrl, project?.config?.privacy?.retentionDays]);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project?.config) return;
    const days = Math.max(1, Math.min(365, Number(retentionInput) || 7));
    const nextConfig = {
      ...project.config,
      app: { ...project.config.app, baseUrl: baseUrlInput.trim() },
      privacy: {
        ...project.config.privacy,
        retentionDays: days,
        maxEvidenceMiB: project.config.privacy?.maxEvidenceMiB ?? 250,
        screenshots: project.config.privacy?.screenshots ?? "off",
      },
    };
    const res = await apiFetch("/api/v1/settings", {
      method: "POST",
      body: JSON.stringify(nextConfig),
    });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Failed to save settings");
      return;
    }
    onNotify("success", "Workspace settings saved.");
    onRefreshProject();
  };

  const executePurge = async () => {
    const res = await apiFetch<{ deletedCount: number; freedBytes: number }>(
      "/api/v1/artifacts/purge",
      {
        method: "POST",
        body: JSON.stringify({
          dryRun: false,
          days: project?.config?.privacy?.retentionDays ?? 7,
        }),
      },
    );
    if (!res.ok) {
      onNotify("error", res.error?.message || "Purge failed");
      return;
    }
    if (res.data) {
      setPurgePreview(res.data);
      onNotify("info", `Purged ${res.data.deletedCount} expired artifact(s).`);
    }
  };

  const toggleTrust = async () => {
    const approved = Boolean(project?.trust?.approved);
    const endpoint = approved ? "/api/v1/trust/revoke" : "/api/v1/trust/grant";
    const res = await apiFetch(endpoint, { method: "POST" });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Failed to update trust");
      return;
    }
    onNotify(
      "success",
      approved ? "Project trust revoked." : "Project trust approved.",
    );
    onRefreshProject();
  };

  const previewPurge = async () => {
    const res = await apiFetch<{ deletedCount: number; freedBytes: number }>(
      "/api/v1/artifacts/purge",
      {
        method: "POST",
        body: JSON.stringify({
          dryRun: true,
          days: project?.config?.privacy?.retentionDays ?? 7,
        }),
      },
    );
    if (res.ok && res.data) setPurgePreview(res.data);
  };

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <PageHeader
        title="Settings"
        description="Workbench appearance, project trust lifecycle, and retention settings"
      />

      <div className="fl-card fl-stack-md">
        <div className="fl-row-between-center">
          <div>
            <div className="fl-title-sm">Theme Mode</div>
            <div className="fl-muted-sm">
              Current active appearance: {theme}
            </div>
          </div>
          <ActionButton
            onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}
            testId="p18.toggleTheme"
          >
            {theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          </ActionButton>
        </div>

        <div className="fl-section-divider fl-row-between-center">
          <div>
            <div className="fl-title-sm">Project Trust</div>
            <div className="fl-muted-sm fl-mono" aria-live="polite">
              {project?.trust?.approved
                ? `Approved (${project.trust.fingerprint?.slice(0, 12)})`
                : "Untrusted"}
            </div>
          </div>
          <ActionButton
            variant={project?.trust?.approved ? "danger" : "primary"}
            onClick={toggleTrust}
            disabled={!connected}
            testId="p18.revokeTrust"
          >
            {project?.trust?.approved ? "Revoke Trust" : "Approve Trust"}
          </ActionButton>
        </div>

        <div className="fl-section-divider fl-row-between-center">
          <div>
            <div className="fl-title-sm">
              Artifact Retention & Purge Preview
            </div>
            <div className="fl-muted-sm tabular-nums" aria-live="polite">
              Retention: {project?.config?.privacy?.retentionDays ?? 7} days ·{" "}
              {purgePreview
                ? `${purgePreview.deletedCount} expired artifact(s) (${purgePreview.freedBytes} B)`
                : "Dry-run preview"}
            </div>
          </div>
          <div className="fl-row-wrap">
            <ActionButton onClick={previewPurge} disabled={!connected}>
              Preview Expired Artifacts
            </ActionButton>
            <ActionButton
              variant="danger"
              onClick={() => setPurgeConfirmOpen(true)}
              disabled={!connected}
            >
              Purge Expired
            </ActionButton>
          </div>
        </div>

        <form
          onSubmit={saveSettings}
          className="fl-section-divider fl-row-wrap-gap3"
        >
          <label className="fl-stack-xs fl-input-grow">
            <span className="fl-label-sm">Target Base URL</span>
            <input
              value={baseUrlInput}
              onChange={(e) => setBaseUrlInput(e.target.value)}
              className="fl-input-inset fl-mono-sm"
            />
          </label>
          <label className="fl-stack-xs fl-input-num">
            <span className="fl-label-sm">Retention (Days)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={retentionInput}
              onChange={(e) => setRetentionInput(e.target.value)}
              className="fl-input-inset tabular-nums"
            />
          </label>
          <ActionButton type="submit" variant="primary" disabled={!connected}>
            Save Configuration
          </ActionButton>
        </form>

        <div className="fl-section-divider fl-muted-sm">
          Local-first React + Vite + Node + SQLite WAL workbench
        </div>
      </div>

      <ConfirmDialog
        open={purgeConfirmOpen}
        onOpenChange={setPurgeConfirmOpen}
        title="Purge Expired Artifacts?"
        description="This permanently deletes expired artifacts from .featurelens/artifacts/ according to your configured retention window."
        confirmLabel="Purge Expired"
        confirmVariant="danger"
        onConfirm={executePurge}
      />
    </m.div>
  );
}

export function SurfaceP21Evidence({ connected }: SurfaceProps) {
  const [artifacts, setArtifacts] = useState<any[]>([]);

  useEffect(() => {
    if (!connected) return;
    apiFetch<any[]>("/api/v1/artifacts").then((res) => {
      if (res.ok && Array.isArray(res.data)) setArtifacts(res.data);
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
        title="Evidence Center & Artifact Detail"
        description="SHA-256 verified artifacts inside .featurelens/artifacts/"
      />

      <div className="fl-table-wrap" aria-live="polite">
        {artifacts.length === 0 ? (
          <div className="fl-card fl-muted-md">
            No stored artifacts indexed in SQLite yet.
          </div>
        ) : (
          <table className="fl-table">
            <caption className="fl-sr-only">Stored Evidence Artifacts</caption>
            <thead>
              <tr>
                <th>Path</th>
                <th>MIME</th>
                <th>Size</th>
                <th>Redaction</th>
              </tr>
            </thead>
            <tbody>
              {artifacts.map((a) => (
                <tr key={a.id}>
                  <td className="fl-mono-sm">{a.relative_path}</td>
                  <td>{a.mime}</td>
                  <td className="tabular-nums">{a.size} B</td>
                  <td>
                    <StatusBadge label={a.redaction_status} />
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

export function SurfaceP23GateDetail({
  gateId,
  connected,
  onNavigate,
}: SurfaceProps & { gateId: string }) {
  const [gate, setGate] = useState<any>(null);

  useEffect(() => {
    if (!connected) return;
    apiFetch("/api/v1/release/verdict").then((res) => {
      if (res.ok && res.data?.gates) {
        const found = res.data.gates.find((g: any) => g.id === gateId);
        setGate(found || null);
      }
    });
  }, [connected, gateId]);

  return (
    <m.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14 }}
      className="fl-stack-lg"
    >
      <ActionButton
        variant="subtle"
        className="fl-align-start"
        onClick={() => onNavigate("P17")}
      >
        ← Back to Release Intelligence
      </ActionButton>
      <h1 className="fl-h1">Gate Detail: {gateId}</h1>
      <div className="fl-card" aria-live="polite">
        {!gate ? (
          <div className="fl-muted-md">
            Gate metadata unavailable without{" "}
            <code>release-evidence/graphite/GATE_RESULTS.json</code>.
          </div>
        ) : (
          <div className="fl-stack-xs">
            <div className="fl-title-sm">{gate.title}</div>
            <div>
              Status: <StatusBadge label={gate.status} />
            </div>
            <div>
              Evidence Path:{" "}
              <code className="fl-mono-sm">{gate.evidencePath}</code>
            </div>
            {gate.testSuite && (
              <div>
                Test Suite: <code className="fl-mono-sm">{gate.testSuite}</code>
              </div>
            )}
          </div>
        )}
      </div>
    </m.div>
  );
}

export function SurfaceP24Onboarding({
  project,
  connected,
  onNavigate,
  onNotify,
  onRefreshProject,
}: SurfaceProps) {
  const [doctor, setDoctor] = useState<any>(null);

  useEffect(() => {
    if (!connected) return;
    apiFetch("/api/v1/doctor").then((res) => {
      if (res.ok) setDoctor(res.data);
    });
  }, [connected]);

  const grantTrust = async () => {
    const res = await apiFetch("/api/v1/trust/grant", { method: "POST" });
    if (!res.ok) {
      onNotify("error", res.error?.message || "Failed to grant trust");
      return;
    }
    onNotify("success", "Trust granted for local workbench execution.");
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
        title="Project Onboarding Wizard"
        description="Step 1: Prerequisites → Step 2: Project Trust → Step 3: Record or Verify"
      />

      <div className="fl-card fl-stack-md" aria-live="polite">
        <div className="fl-stack-xs">
          <div className="fl-title-sm">1. Environment Prerequisites</div>
          <div className="fl-secondary-sm">
            {doctor
              ? `Node ${doctor.nodeVersion} · Git: ${doctor.gitInstalled ? doctor.gitVersion : "Missing"} · Config: ${doctor.configFound ? "Valid" : "Missing"}`
              : "Connect LocalServer to inspect environment."}
          </div>
        </div>

        <div className="fl-section-divider fl-stack-sm">
          <div className="fl-title-sm">2. Workspace Trust Approval</div>
          <div className="fl-row-wrap">
            <ActionButton
              variant="primary"
              onClick={grantTrust}
              disabled={!connected || Boolean(project?.trust?.approved)}
            >
              {project?.trust?.approved
                ? "Trust Approved"
                : "Approve Local Trust"}
            </ActionButton>
            <ActionButton
              onClick={() => onNavigate("P01")}
              testId="p24.startOnboarding"
            >
              Go to Workspace Overview
            </ActionButton>
          </div>
        </div>
      </div>
    </m.div>
  );
}
