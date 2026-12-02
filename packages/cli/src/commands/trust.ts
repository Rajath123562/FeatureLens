import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { FeatureLensConfig, FeatureLensConfigSchema } from "@featurelens/core";

export interface TrustRecord {
  schemaVersion: 1;
  projectRoot: string;
  configFingerprint: string;
  approvedAt: string;
  approvedBy: string;
}

export function computeConfigFingerprint(config: FeatureLensConfig): string {
  const payload = {
    mode: config.app.mode,
    baseUrl: config.app.baseUrl,
    start: config.app.start,
    allowedOrigins: [...config.app.allowedOrigins].sort(),
    fixtureReset: config.replay.fixtureReset ?? null,
  };
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");
}

export function getTrustFilePath(projectDir: string): string {
  return path.join(projectDir, ".featurelens", "trust.json");
}

export function checkTrustStatus(
  projectDir: string,
  config: FeatureLensConfig,
): { isTrusted: boolean; reason?: string } {
  const trustFile = getTrustFilePath(projectDir);
  if (!fs.existsSync(trustFile)) {
    return {
      isTrusted: false,
      reason: "Project has not been trusted. Run 'featurelens trust'.",
    };
  }

  try {
    const record: TrustRecord = JSON.parse(fs.readFileSync(trustFile, "utf8"));
    if (path.resolve(record.projectRoot) !== path.resolve(projectDir)) {
      return {
        isTrusted: false,
        reason:
          "Trust record root mismatch: trust approval belongs to a different directory.",
      };
    }
    const currentFingerprint = computeConfigFingerprint(config);

    if (record.configFingerprint !== currentFingerprint) {
      return {
        isTrusted: false,
        reason:
          "Configuration fingerprint mismatch. Configuration was altered since trust was granted.",
      };
    }

    return { isTrusted: true };
  } catch {
    return { isTrusted: false, reason: "Trust record is corrupted." };
  }
}

export function grantTrust(
  projectDir: string,
  config: FeatureLensConfig,
  actor = "user",
): TrustRecord {
  const dir = path.join(projectDir, ".featurelens");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  const fingerprint = computeConfigFingerprint(config);
  const record: TrustRecord = {
    schemaVersion: 1,
    projectRoot: path.resolve(projectDir),
    configFingerprint: fingerprint,
    approvedAt: new Date().toISOString(),
    approvedBy: actor,
  };

  fs.writeFileSync(
    getTrustFilePath(projectDir),
    JSON.stringify(record, null, 2),
    "utf8",
  );
  return record;
}

export function revokeTrust(projectDir: string): boolean {
  const trustFile = getTrustFilePath(projectDir);
  if (fs.existsSync(trustFile)) {
    fs.unlinkSync(trustFile);
    return true;
  }
  return false;
}
