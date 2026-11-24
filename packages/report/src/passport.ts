import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface EvidenceItemManifest {
  relativePath: string;
  byteSize: number;
  sha256: string;
  mime: string;
}

export interface AssertionSummary {
  workflowId: string;
  assertionId: string;
  verdict: "PASS" | "FAIL" | "NOT_RUN";
}

export interface EvidencePassportData {
  schemaVersion: 1;
  passportId: string;
  projectId: string;
  sourceCommit: string;
  treeFingerprint: string;
  runId: string;
  status: "PASSED" | "FAILED" | "INCOMPLETE";
  verifierDigest: string;
  assertionResults: AssertionSummary[];
  evidenceManifest: EvidenceItemManifest[];
  createdAt: string;
  sha256?: string;
}

export interface PassportVerificationResult {
  valid: boolean;
  errors: string[];
  manifestFilesChecked: number;
}

export class EvidencePassportManager {
  /**
   * Computes the canonical SHA-256 hash of an evidence passport (excluding the sha256 property).
   */
  public static computePassportHash(passport: Omit<EvidencePassportData, "sha256">): string {
    const canonical = JSON.stringify({
      schemaVersion: passport.schemaVersion,
      passportId: passport.passportId,
      projectId: passport.projectId,
      sourceCommit: passport.sourceCommit,
      treeFingerprint: passport.treeFingerprint,
      runId: passport.runId,
      status: passport.status,
      verifierDigest: passport.verifierDigest,
      assertionResults: passport.assertionResults,
      evidenceManifest: passport.evidenceManifest,
      createdAt: passport.createdAt
    });
    return crypto.createHash("sha256").update(canonical).digest("hex");
  }

  /**
   * Creates an immutable evidence passport bound by a cryptographic SHA-256 signature.
   */
  public createPassport(data: Omit<EvidencePassportData, "passportId" | "createdAt" | "sha256">): EvidencePassportData {
    const passportId = `pass-${crypto.randomBytes(8).toString("hex")}`;
    const createdAt = new Date().toISOString();

    const unsignedPassport: Omit<EvidencePassportData, "sha256"> = {
      ...data,
      passportId,
      createdAt
    };

    const sha256 = EvidencePassportManager.computePassportHash(unsignedPassport);
    return {
      ...unsignedPassport,
      sha256
    };
  }

  /**
   * Verifies the cryptographic integrity of an evidence passport and its referenced evidence files.
   */
  public verifyPassport(passport: EvidencePassportData, evidenceBaseDir?: string): PassportVerificationResult {
    const errors: string[] = [];

    if (!passport.sha256) {
      errors.push("Passport is missing required SHA-256 integrity hash");
      return { valid: false, errors, manifestFilesChecked: 0 };
    }

    // 1. Verify passport body hash
    const expectedHash = EvidencePassportManager.computePassportHash(passport);
    if (passport.sha256 !== expectedHash) {
      errors.push(`Passport hash mismatch: expected ${expectedHash}, recorded ${passport.sha256} (TAMPERED)`);
    }

    // 2. Verify evidence manifest files if directory provided
    let filesChecked = 0;
    if (evidenceBaseDir && fs.existsSync(evidenceBaseDir)) {
      for (const item of passport.evidenceManifest) {
        filesChecked++;
        const targetPath = path.resolve(evidenceBaseDir, item.relativePath);

        // Security check: path traversal
        if (!targetPath.startsWith(path.resolve(evidenceBaseDir))) {
          errors.push(`Security violation: Manifest path escapes evidence base directory: ${item.relativePath}`);
          continue;
        }

        if (!fs.existsSync(targetPath)) {
          errors.push(`Evidence file missing from bundle: ${item.relativePath}`);
          continue;
        }

        const fileBytes = fs.readFileSync(targetPath);
        const fileHash = crypto.createHash("sha256").update(fileBytes).digest("hex");
        if (fileHash !== item.sha256) {
          errors.push(`Evidence file checksum mismatch: ${item.relativePath} (expected ${item.sha256}, got ${fileHash})`);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      manifestFilesChecked: filesChecked
    };
  }
}
