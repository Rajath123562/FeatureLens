import crypto from "node:crypto";
import { canonicalJsonStringify } from "@featurelens/core";
import { DatabaseManager } from "../db.js";

export type MemoryType =
  | "decision"
  | "known_limitation"
  | "observed_relationship"
  | "verified_behavior"
  | "defect";
export type ReviewStatus = "DRAFT" | "REVIEWED" | "HISTORICAL" | "REVOKED";

export interface MemoryEntry {
  id: string;
  projectId: string;
  type: MemoryType;
  version: number;
  revision: string;
  sourceRef?: string;
  reviewStatus: ReviewStatus;
  canonicalJson: string;
  createdAt: string;
}

export class MemoryRepository {
  constructor(private db: DatabaseManager) {}

  public createEntry(
    projectId: string,
    type: MemoryType,
    revision: string,
    payload: Record<string, unknown>,
    sourceRef?: string,
    reviewStatus: ReviewStatus = "REVIEWED",
  ): MemoryEntry {
    const id = `mem-${crypto.randomBytes(8).toString("hex")}`;
    const now = new Date().toISOString();
    const canonicalJson = canonicalJsonStringify(payload);

    const version = this.db.transaction(() => {
      const verRow = this.db
        .prepare(
          "SELECT MAX(version) as max_ver FROM memory_entries WHERE project_id = ? AND type = ?",
        )
        .get(projectId, type) as { max_ver: number | null } | undefined;
      const nextVersion = (verRow?.max_ver ?? 0) + 1;

      this.db
        .prepare(
          `INSERT INTO memory_entries (id, project_id, type, version, revision, source_ref, review_status, canonical_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          projectId,
          type,
          nextVersion,
          revision,
          sourceRef ?? null,
          reviewStatus,
          canonicalJson,
          now,
        );
      return nextVersion;
    });

    return {
      id,
      projectId,
      type,
      version,
      revision,
      sourceRef,
      reviewStatus,
      canonicalJson,
      createdAt: now,
    };
  }

  public listEntries(projectId: string, type?: MemoryType): MemoryEntry[] {
    const query = type
      ? "SELECT * FROM memory_entries WHERE project_id = ? AND type = ? ORDER BY version DESC"
      : "SELECT * FROM memory_entries WHERE project_id = ? ORDER BY created_at DESC";

    const rows = type
      ? (this.db.prepare(query).all(projectId, type) as any[])
      : (this.db.prepare(query).all(projectId) as any[]);
    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      type: r.type,
      version: r.version,
      revision: r.revision,
      sourceRef: r.source_ref ?? undefined,
      reviewStatus: r.review_status,
      canonicalJson: r.canonical_json,
      createdAt: r.created_at,
    }));
  }

  public getEntry(id: string): MemoryEntry | undefined {
    const r = this.db
      .prepare("SELECT * FROM memory_entries WHERE id = ?")
      .get(id) as any;
    if (!r) return undefined;
    return {
      id: r.id,
      projectId: r.project_id,
      type: r.type,
      version: r.version,
      revision: r.revision,
      sourceRef: r.source_ref ?? undefined,
      reviewStatus: r.review_status,
      canonicalJson: r.canonical_json,
      createdAt: r.created_at,
    };
  }
}
