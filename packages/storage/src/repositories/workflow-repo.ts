import { DatabaseManager } from "../db.js";
import {
  Workflow,
  computeCanonicalHash,
  canonicalJsonStringify,
} from "@featurelens/core";
import crypto from "node:crypto";

export interface WorkflowVersionRecord {
  id: string;
  feature_id: string;
  version: number;
  status: string;
  canonical_json: string;
  sha256: string;
  approved_at: string | null;
  approval_reason: string | null;
  source_commit: string | null;
  source_fingerprint: string | null;
  config_hash: string | null;
  fixture_id: string | null;
}

export class WorkflowRepository {
  private db: DatabaseManager;

  constructor(db: DatabaseManager) {
    this.db = db;
  }

  public saveVersion(params: {
    featureId: string;
    version: number;
    status: "draft" | "candidate" | "approved";
    workflow: Workflow;
    approvedAt?: string;
    approvalReason?: string;
    sourceCommit?: string;
    sourceFingerprint?: string;
    configHash?: string;
    fixtureId?: string;
  }): WorkflowVersionRecord {
    const id = crypto.randomUUID();
    const canonicalJson = canonicalJsonStringify(params.workflow);
    const sha256 = computeCanonicalHash(params.workflow);

    const stmt = this.db.prepare(`
      INSERT INTO workflow_versions (
        id, feature_id, version, status, canonical_json, sha256,
        approved_at, approval_reason, source_commit, source_fingerprint,
        config_hash, fixture_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      params.featureId,
      params.version,
      params.status,
      canonicalJson,
      sha256,
      params.approvedAt ?? null,
      params.approvalReason ?? null,
      params.sourceCommit ?? null,
      params.sourceFingerprint ?? null,
      params.configHash ?? null,
      params.fixtureId ?? params.workflow.fixture.id,
    );

    return {
      id,
      feature_id: params.featureId,
      version: params.version,
      status: params.status,
      canonical_json: canonicalJson,
      sha256,
      approved_at: params.approvedAt ?? null,
      approval_reason: params.approvalReason ?? null,
      source_commit: params.sourceCommit ?? null,
      source_fingerprint: params.sourceFingerprint ?? null,
      config_hash: params.configHash ?? null,
      fixture_id: params.fixtureId ?? params.workflow.fixture.id,
    };
  }

  public getVersion(
    featureId: string,
    version: number,
  ): WorkflowVersionRecord | null {
    const stmt = this.db.prepare(
      "SELECT * FROM workflow_versions WHERE feature_id = ? AND version = ?",
    );
    const row = stmt.get(featureId, version) as
      WorkflowVersionRecord | undefined;
    return row ?? null;
  }

  public getLatestApprovedVersion(
    featureId: string,
  ): WorkflowVersionRecord | null {
    const stmt = this.db.prepare(
      "SELECT * FROM workflow_versions WHERE feature_id = ? AND status = 'approved' ORDER BY version DESC LIMIT 1",
    );
    const row = stmt.get(featureId) as WorkflowVersionRecord | undefined;
    return row ?? null;
  }

  public listVersions(featureId: string): WorkflowVersionRecord[] {
    const stmt = this.db.prepare(
      "SELECT * FROM workflow_versions WHERE feature_id = ? ORDER BY version ASC",
    );
    return stmt.all(featureId) as unknown as WorkflowVersionRecord[];
  }

  public saveApproval(params: {
    workflowVersionId: string;
    reason: string;
    previousHash: string | null;
    currentHash: string;
    actorLabel: string;
  }): void {
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const stmt = this.db.prepare(
      "INSERT INTO approvals (id, workflow_version_id, reason, previous_hash, current_hash, timestamp, actor_label) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    stmt.run(
      id,
      params.workflowVersionId,
      params.reason,
      params.previousHash,
      params.currentHash,
      timestamp,
      params.actorLabel,
    );
  }
}
