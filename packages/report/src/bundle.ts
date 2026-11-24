import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { RunReport, RunReportSchema } from "@featurelens/core";
import { SafeZip, ZipEntry } from "./zip-util.js";
import { formatJsonReport } from "./json-report.js";
import { renderHtmlReport } from "./html-report.js";
import { renderMarkdownReport } from "./markdown-report.js";
import { renderFixPrompt } from "./fix-prompt.js";

export interface BundleManifest {
  schemaVersion: 1;
  runId: string;
  projectId: string;
  createdAt: string;
  files: {
    path: string;
    sha256: string;
    size: number;
  }[];
}

/**
 * Exports a self-contained, verifiable run bundle as a ZIP archive.
 */
export async function exportRunBundle(
  report: RunReport,
  destZipPath: string,
  options?: { extraEvidenceFiles?: { relativePath: string; data: Buffer }[] }
): Promise<string> {
  const validatedReport = RunReportSchema.parse(report);
  const jsonText = formatJsonReport(validatedReport);
  const htmlText = renderHtmlReport(validatedReport);
  const mdText = renderMarkdownReport(validatedReport);
  const fixPromptText = renderFixPrompt(validatedReport);

  const entries: ZipEntry[] = [
    { name: "report.json", data: Buffer.from(jsonText, "utf8") },
    { name: "report.html", data: Buffer.from(htmlText, "utf8") },
    { name: "report.md", data: Buffer.from(mdText, "utf8") },
    { name: "FIX_PROMPT.md", data: Buffer.from(fixPromptText, "utf8") },
  ];

  if (options?.extraEvidenceFiles) {
    for (const extra of options.extraEvidenceFiles) {
      entries.push({
        name: `evidence/${extra.relativePath.replace(/\\/g, "/")}`,
        data: extra.data,
      });
    }
  }

  // Create manifest with sha256 checksums
  const manifest: BundleManifest = {
    schemaVersion: 1,
    runId: validatedReport.runId,
    projectId: validatedReport.projectId,
    createdAt: new Date().toISOString(),
    files: entries.map((e) => ({
      path: e.name,
      sha256: crypto.createHash("sha256").update(e.data).digest("hex"),
      size: e.data.length,
    })),
  };

  entries.push({
    name: "manifest.json",
    data: Buffer.from(JSON.stringify(manifest, null, 2), "utf8"),
  });

  const zipBuffer = SafeZip.pack(entries);

  fs.mkdirSync(path.dirname(destZipPath), { recursive: true });
  fs.writeFileSync(destZipPath, zipBuffer);

  return destZipPath;
}

/**
 * Safely unpacks and validates a FeatureLens run bundle ZIP archive.
 */
export async function importRunBundle(
  zipPath: string,
  extractDir: string
): Promise<{ manifest: BundleManifest; report: RunReport; filesExtracted: string[] }> {
  const buf = fs.readFileSync(zipPath);
  const entries = SafeZip.unpack(buf);

  const manifestEntry = entries.find((e) => e.name === "manifest.json");
  if (!manifestEntry) {
    throw new Error("Invalid bundle: missing manifest.json");
  }

  const manifest: BundleManifest = JSON.parse(manifestEntry.data.toString("utf8"));
  const reportEntry = entries.find((e) => e.name === "report.json");
  if (!reportEntry) {
    throw new Error("Invalid bundle: missing report.json");
  }

  const report: RunReport = JSON.parse(reportEntry.data.toString("utf8"));
  RunReportSchema.parse(report);

  const filesExtracted: string[] = [];

  for (const entry of entries) {
    const fullDest = path.resolve(extractDir, entry.name);
    // Path traversal check
    if (!fullDest.startsWith(path.resolve(extractDir))) {
      throw new Error(`Path traversal detected during extraction: ${entry.name}`);
    }

    fs.mkdirSync(path.dirname(fullDest), { recursive: true });
    fs.writeFileSync(fullDest, entry.data);
    filesExtracted.push(entry.name);
  }

  return {
    manifest,
    report,
    filesExtracted,
  };
}
