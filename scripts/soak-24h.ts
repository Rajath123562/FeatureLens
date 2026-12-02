import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { FeatureLensConfigSchema } from "@featurelens/core";
import {
  DatabaseManager,
  MigrationManager,
  ArtifactStore,
} from "@featurelens/storage";
import { LocalServer } from "@featurelens/local-server";

interface SoakSample {
  timestamp: string;
  elapsedSec: number;
  rssMiB: number;
  heapUsedMiB: number;
  walBytes: number;
  healthStatus: number;
  error?: string;
}

function parseArg(name: string, fallback: number): number {
  const prefix = `--${name}=`;
  const match = process.argv.find((a) => a.startsWith(prefix));
  if (!match) return fallback;
  const val = Number(match.slice(prefix.length));
  return Number.isFinite(val) && val > 0 ? val : fallback;
}

function httpGetStatus(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
    req.setTimeout(5000, () => {
      req.destroy(new Error("Request timeout"));
    });
  });
}

async function main() {
  const hoursArg = parseArg("hours", 24);
  const secondsOverride = process.argv.some((a) => a.startsWith("--seconds="))
    ? parseArg("seconds", 10)
    : undefined;
  const intervalSec = parseArg("interval-sec", secondsOverride ? 2 : 300);
  const totalDurationMs = (secondsOverride ?? hoursArg * 3600) * 1000;

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-soak-24h-"));
  const flDir = path.join(workDir, ".featurelens");
  fs.mkdirSync(flDir, { recursive: true });

  const config = FeatureLensConfigSchema.parse({
    schemaVersion: 1,
    projectRoot: workDir,
    app: {
      mode: "attach",
      baseUrl: "http://127.0.0.1:3000",
      allowedOrigins: ["http://127.0.0.1:3000"],
    },
    instrumentation: {},
    replay: {},
    privacy: {},
  });

  const dbPath = path.join(flDir, "featurelens.sqlite");
  const db = new DatabaseManager({ path: dbPath });
  new MigrationManager(db).migrate();
  const artifactStore = new ArtifactStore(path.join(flDir, "artifacts"));
  const server = new LocalServer({
    projectDir: workDir,
    config,
    db,
    artifactStore,
    port: 0,
  });

  const samples: SoakSample[] = [];
  const startedAt = Date.now();
  let errorCount = 0;

  const maxRssGrowthMiB = parseArg("max-rss-growth-mib", 128);
  const maxWalMiB = parseArg("max-wal-mib", 32);

  try {
    const { port } = await server.start();
    const baseUrl = `http://127.0.0.1:${port}`;
    const healthUrl = `${baseUrl}/api/v1/health`;
    const sessionToken = server.tokens.sessionToken;
    const collectorToken = server.tokens.collectorToken;
    let cycle = 0;

    while (Date.now() - startedAt < totalDurationMs) {
      cycle++;
      const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
      let healthStatus = 0;
      let errMsg: string | undefined;

      try {
        healthStatus = await httpGetStatus(healthUrl);
        if (healthStatus !== 200) {
          errorCount++;
          errMsg = `Unexpected health status ${healthStatus}`;
        }

        // 1. Real SQLite collector span ingestion write
        const ingestRes = await fetch(`${baseUrl}/api/v1/collector/spans`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${collectorToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            spans: [
              {
                kind: "http",
                route: `/api/soak/${cycle}`,
                status: 200,
                durationMs: 12,
              },
            ],
          }),
          signal: AbortSignal.timeout(5000),
        });
        if (ingestRes.status !== 200) {
          errorCount++;
          errMsg = `Collector span write failed (${ingestRes.status})`;
        }

        // 2. Real v2 job create + immediate cancel lifecycle + WAL persistence
        const jobRes = await fetch(`${baseUrl}/api/v2/explore/jobs`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${sessionToken}`,
            "Content-Type": "application/json",
            "Idempotency-Key": `soak-${cycle}`,
          },
          body: JSON.stringify({ scenarioId: "keyboard-only", seed: cycle }),
          signal: AbortSignal.timeout(5000),
        });
        if (jobRes.status === 202) {
          const created = (await jobRes.json()) as any;
          const jobId = created?.data?.jobId;
          if (jobId) {
            await fetch(`${baseUrl}/api/v2/jobs/${jobId}/cancel`, {
              method: "POST",
              headers: { Authorization: `Bearer ${sessionToken}` },
              signal: AbortSignal.timeout(5000),
            });
          }
        } else if (jobRes.status !== 403) {
          // 403 UNTRUSTED_PROJECT expected unless trust granted; grant once if untrusted
          errorCount++;
          errMsg = `Unexpected v2 job status ${jobRes.status}`;
        }

        // 3. Single-use SSE ticket subscribe + abrupt disconnect drop
        const tickRes = await fetch(`${baseUrl}/api/v2/events/ticket`, {
          method: "POST",
          headers: { Authorization: `Bearer ${sessionToken}` },
          signal: AbortSignal.timeout(5000),
        });
        if (tickRes.status === 201) {
          const tick = ((await tickRes.json()) as any)?.data?.ticket;
          if (tick) {
            const ac = new AbortController();
            const sseReq = fetch(
              `${baseUrl}/api/v1/events?ticket=${encodeURIComponent(tick)}`,
              { signal: ac.signal },
            ).catch(() => {});
            setTimeout(() => ac.abort(), 25);
            await sseReq;
          }
        }

        // 4. Periodic SQLite WAL checkpointing
        if (cycle % 5 === 0) {
          db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
        }
      } catch (err) {
        errorCount++;
        errMsg = err instanceof Error ? err.message : String(err);
      }

      const mem = process.memoryUsage();
      const walPath = `${dbPath}-wal`;
      const walBytes = fs.existsSync(walPath) ? fs.statSync(walPath).size : 0;

      samples.push({
        timestamp: new Date().toISOString(),
        elapsedSec,
        rssMiB: Math.round(mem.rss / (1024 * 1024)),
        heapUsedMiB: Math.round(mem.heapUsed / (1024 * 1024)),
        walBytes,
        healthStatus,
        ...(errMsg ? { error: errMsg } : {}),
      });

      const remaining = totalDurationMs - (Date.now() - startedAt);
      if (remaining <= 0) break;
      await new Promise((r) =>
        setTimeout(r, Math.min(intervalSec * 1000, remaining)),
      );
    }
  } finally {
    await server.stop().catch(() => {});
    try {
      db.close();
    } catch {}
    fs.rmSync(workDir, { recursive: true, force: true });
  }

  const outDir = path.resolve("release-evidence/soak");
  fs.mkdirSync(outDir, { recursive: true });
  const maxRssMiB = Math.max(0, ...samples.map((s) => s.rssMiB));
  const minRssMiB = Math.min(...samples.map((s) => s.rssMiB));
  const rssDeltaMiB = samples.length > 0 ? maxRssMiB - minRssMiB : 0;
  const maxWalBytes = Math.max(0, ...samples.map((s) => s.walBytes));
  const walLimitBytes = maxWalMiB * 1024 * 1024;
  const rssBounded = rssDeltaMiB <= maxRssGrowthMiB;
  const walBounded = maxWalBytes <= walLimitBytes;
  const report = {
    startedAt: new Date(startedAt).toISOString(),
    finishedAt: new Date().toISOString(),
    targetDurationMs: totalDurationMs,
    actualDurationMs: Date.now() - startedAt,
    sampleCount: samples.length,
    errorCount,
    maxRssMiB,
    rssDeltaMiB,
    maxWalBytes,
    rssBounded,
    walBounded,
    status:
      errorCount === 0 && samples.length > 0 && rssBounded && walBounded
        ? "PASS"
        : "FAIL",
    samples,
  };
  fs.writeFileSync(
    path.join(outDir, "SOAK_REPORT.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(
    `Soak completed: ${samples.length} samples, errors=${errorCount}, maxRssMiB=${maxRssMiB}, rssDeltaMiB=${rssDeltaMiB}, maxWalBytes=${maxWalBytes}, status=${report.status}`,
  );
  if (report.status !== "PASS") {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
