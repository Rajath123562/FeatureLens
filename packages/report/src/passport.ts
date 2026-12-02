import crypto from "node:crypto";
import fs from "node:fs";
import {
  canonicalJsonStringify,
  redactObject,
  resolvePathInsideRoot,
} from "@featurelens/core";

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
  alg?: "hmac-sha256" | "ed25519";
  kid?: string;
  publicKeyPem?: string;
  signature?: string;
}

export interface PassportVerificationResult {
  valid: boolean;
  errors: string[];
  manifestFilesChecked: number;
  manifestFilesVerified: boolean;
}

export class EvidencePassportManager {
  /**
   * Computes the canonical SHA-256 hash of an evidence passport (excluding sha256/signature).
   */
  public static computePassportHash(
    passport: Omit<EvidencePassportData, "sha256" | "signature">,
  ): string {
    const canonical = canonicalJsonStringify({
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
      createdAt: passport.createdAt,
    });
    return crypto.createHash("sha256").update(canonical).digest("hex");
  }

  /**
   * Creates an immutable evidence passport bound by a canonical SHA-256 digest
   * and optional HMAC-SHA256 or Ed25519 asymmetric attestation signature.
   */
  public createPassport(
    data: Omit<
      EvidencePassportData,
      | "passportId"
      | "createdAt"
      | "sha256"
      | "alg"
      | "kid"
      | "publicKeyPem"
      | "signature"
    >,
    options?: {
      hmacSecret?: string;
      ed25519PrivateKeyPem?: string;
      ed25519PublicKeyPem?: string;
      kid?: string;
    },
  ): EvidencePassportData {
    const passportId = `pass-${crypto.randomBytes(8).toString("hex")}`;
    const createdAt = new Date().toISOString();

    const unsignedPassport: Omit<
      EvidencePassportData,
      "sha256" | "alg" | "kid" | "publicKeyPem" | "signature"
    > = redactObject({
      ...data,
      passportId,
      createdAt,
    });

    const sha256 =
      EvidencePassportManager.computePassportHash(unsignedPassport);
    const out: EvidencePassportData = {
      ...unsignedPassport,
      sha256,
    };
    if (options?.ed25519PrivateKeyPem) {
      out.alg = "ed25519";
      if (options.kid) out.kid = options.kid;
      if (options.ed25519PublicKeyPem) {
        out.publicKeyPem = options.ed25519PublicKeyPem;
      }
      out.signature = crypto
        .sign(null, Buffer.from(sha256, "utf8"), options.ed25519PrivateKeyPem)
        .toString("base64");
    } else if (options?.hmacSecret) {
      out.alg = "hmac-sha256";
      if (options.kid) out.kid = options.kid;
      out.signature = crypto
        .createHmac("sha256", options.hmacSecret)
        .update(sha256)
        .digest("hex");
    }
    return out;
  }

  /**
   * Verifies the cryptographic integrity of an evidence passport and its referenced evidence files.
   */
  public verifyPassport(
    passport: EvidencePassportData,
    evidenceBaseDir?: string,
    options?: {
      requireManifestFiles?: boolean;
      hmacSecret?: string;
      ed25519PublicKeyPem?: string;
    },
  ): PassportVerificationResult {
    const errors: string[] = [];

    if (!passport.sha256) {
      errors.push("Passport is missing required SHA-256 integrity hash");
      return {
        valid: false,
        errors,
        manifestFilesChecked: 0,
        manifestFilesVerified: false,
      };
    }

    // 1. Verify passport body hash
    const expectedHash = EvidencePassportManager.computePassportHash(passport);
    if (passport.sha256 !== expectedHash) {
      errors.push(
        `Passport hash mismatch: expected ${expectedHash}, recorded ${passport.sha256} (TAMPERED)`,
      );
    }

    const expectsEd25519 =
      passport.alg === "ed25519" || Boolean(options?.ed25519PublicKeyPem);
    if (expectsEd25519) {
      if (!passport.signature) {
        errors.push(
          "Passport is missing expected Ed25519 attestation signature",
        );
      } else if (!options?.ed25519PublicKeyPem) {
        errors.push(
          "Passport carries Ed25519 signature but verification public key was omitted",
        );
      } else {
        let verified = false;
        try {
          verified = crypto.verify(
            null,
            Buffer.from(passport.sha256, "utf8"),
            options.ed25519PublicKeyPem,
            Buffer.from(passport.signature, "base64"),
          );
        } catch {
          verified = false;
        }
        if (!verified) {
          errors.push("Passport Ed25519 signature mismatch (UNTRUSTED)");
        }
      }
    } else if (options?.hmacSecret) {
      if (!passport.signature) {
        errors.push("Passport is missing expected HMAC attestation signature");
      } else {
        const expectedSig = crypto
          .createHmac("sha256", options.hmacSecret)
          .update(passport.sha256)
          .digest("hex");
        const sigBuf = Buffer.from(passport.signature, "utf8");
        const expBuf = Buffer.from(expectedSig, "utf8");
        if (
          sigBuf.length !== expBuf.length ||
          !crypto.timingSafeEqual(sigBuf, expBuf)
        ) {
          errors.push("Passport HMAC signature mismatch (UNTRUSTED)");
        }
      }
    } else if (passport.signature) {
      errors.push(
        "Passport carries signature but no verification key/secret was supplied",
      );
    }

    const seenManifestPaths = new Set<string>();
    for (const item of passport.evidenceManifest) {
      const normalized = item.relativePath.replace(/\\/g, "/");
      if (seenManifestPaths.has(normalized)) {
        errors.push(`Duplicate manifest path entry: ${item.relativePath}`);
      }
      seenManifestPaths.add(normalized);
      if (item.byteSize < 0 || !Number.isInteger(item.byteSize)) {
        errors.push(`Invalid byteSize for manifest item: ${item.relativePath}`);
      }
      if (!/^[a-f0-9]{64}$/i.test(item.sha256)) {
        errors.push(
          `Invalid SHA-256 format for manifest item: ${item.relativePath}`,
        );
      }
    }

    // 2. Verify evidence manifest files
    let filesChecked = 0;
    let manifestFilesVerified = false;
    if (evidenceBaseDir) {
      if (!fs.existsSync(evidenceBaseDir)) {
        errors.push(
          `Evidence base directory does not exist: ${evidenceBaseDir}`,
        );
      } else {
        manifestFilesVerified = true;
        for (const item of passport.evidenceManifest) {
          filesChecked++;
          let targetPath: string;
          try {
            targetPath = resolvePathInsideRoot(
              evidenceBaseDir,
              item.relativePath,
              { allowRoot: false },
            );
          } catch {
            errors.push(
              `Security violation: Manifest path escapes evidence base directory: ${item.relativePath}`,
            );
            continue;
          }

          if (!fs.existsSync(targetPath)) {
            errors.push(
              `Evidence file missing from bundle: ${item.relativePath}`,
            );
            continue;
          }

          const MAX_EVIDENCE_ITEM_BYTES = 128 * 1024 * 1024;
          const lstat = fs.lstatSync(targetPath);
          if (!lstat.isFile() || lstat.isSymbolicLink()) {
            errors.push(
              `Security violation: Evidence manifest path is not a regular file: ${item.relativePath}`,
            );
            continue;
          }
          if (lstat.size > MAX_EVIDENCE_ITEM_BYTES) {
            errors.push(
              `Evidence file exceeds max size limit (${MAX_EVIDENCE_ITEM_BYTES} bytes): ${item.relativePath}`,
            );
            continue;
          }
          if (lstat.size !== item.byteSize) {
            errors.push(
              `Evidence file byte size mismatch: ${item.relativePath} (expected ${item.byteSize}, got ${lstat.size})`,
            );
            continue;
          }

          const fileBytes = fs.readFileSync(targetPath);
          const fileHash = crypto
            .createHash("sha256")
            .update(fileBytes)
            .digest("hex");
          if (fileHash !== item.sha256) {
            errors.push(
              `Evidence file checksum mismatch: ${item.relativePath} (expected ${item.sha256}, got ${fileHash})`,
            );
          }
        }
      }
    } else if (
      options?.requireManifestFiles &&
      passport.evidenceManifest.length > 0
    ) {
      errors.push(
        "Evidence base directory is required when requireManifestFiles is enabled",
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      manifestFilesChecked: filesChecked,
      manifestFilesVerified,
    };
  }
}
