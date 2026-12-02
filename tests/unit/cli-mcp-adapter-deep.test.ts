import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { runCli } from "../../packages/cli/src/cli.js";
import {
  AdapterRegistry,
  genericBrowserAdapter,
  reactViteAdapter,
  expressNodeAdapter,
  sqliteAdapter,
} from "../../packages/adapter-contract/src/adapter.js";
import {
  DatabaseManager,
  MigrationManager,
  ProjectRepository,
  FeatureRepository,
} from "@featurelens/storage";

describe("CLI, Adapter Contract & Storage Deep Coverage", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-cli-deep-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore Windows handle cleanup delay
    }
  });

  it("exercises CLI version, help, doctor, init, trust, features, and error envelopes", async () => {
    expect(await runCli(["version", "--json"])).toBe(0);
    expect(await runCli(["help", "--json"])).toBe(0);
    expect(await runCli(["unknown-command-xyz", "--json"])).toBe(2);

    expect(
      await runCli([
        "init",
        "--project",
        tmpDir,
        "--url",
        "http://127.0.0.1:5173",
        "--json",
      ]),
    ).toBe(0);
    expect(await runCli(["doctor", "--project", tmpDir, "--json"])).toBe(0);
    expect(
      await runCli(["trust", "--project", tmpDir, "--yes", "--json"]),
    ).toBe(0);
    expect(
      await runCli(["features", "list", "--project", tmpDir, "--json"]),
    ).toBe(0);
    expect(
      await runCli([
        "features",
        "show",
        "missing-id",
        "--project",
        tmpDir,
        "--json",
      ]),
    ).toBe(2);
    expect(
      await runCli(["trust", "--project", tmpDir, "--revoke", "--json"]),
    ).toBe(0);
    // Untrusted project check must fail closed (exit 2)
    expect(await runCli(["check", "--project", tmpDir, "--json"])).toBe(2);
  });

  it("exercises AdapterRegistry detectBest, sqlite detection, normalizeObservation, and diagnose", () => {
    const registry = new AdapterRegistry();
    for (const adapter of [
      genericBrowserAdapter,
      reactViteAdapter,
      expressNodeAdapter,
      sqliteAdapter,
    ]) {
      registry.register(adapter);
    }
    expect(registry.list()).toHaveLength(4);

    const frontendMeta = {
      projectDir: tmpDir,
      packageJson: { dependencies: { vite: "6.4.6", react: "18.3.1" } },
      files: [],
    };
    expect(registry.detectBest(frontendMeta)?.id).toBe("react-vite");

    const sqliteMeta = {
      projectDir: tmpDir,
      dependencies: {},
      files: ["app.sqlite"],
    };
    const sqlite = registry.get("sqlite-example");
    expect(sqlite?.detect(sqliteMeta)).toBe(true);
    expect(sqlite?.diagnose().healthy).toBe(true);
    const norm = sqlite?.normalizeObservation({
      kind: "db",
      query: "SELECT 1",
    });
    expect(norm).toBeTruthy();
    expect(norm?.kind).toBe("db");
  });

  it("exercises FeatureRepository archive and ProjectRepository config hash updates", () => {
    const db = new DatabaseManager({ inMemory: true });
    new MigrationManager(db).migrateToLatest();
    try {
      const pRepo = new ProjectRepository(db);
      const fRepo = new FeatureRepository(db);

      const p1 = pRepo.createOrGet(tmpDir, "hash-1");
      const p2 = pRepo.createOrGet(tmpDir, "hash-2");
      expect(p2.id).toBe(p1.id);
      expect(p2.config_hash).toBe("hash-2");

      const feat = fRepo.create(p1.id, "Login", "Auth flow");
      expect(fRepo.getById(feat.id)?.name).toBe("Login");
      fRepo.archive(feat.id);
      expect(fRepo.listByProject(p1.id, false)).toHaveLength(0);
      expect(fRepo.listByProject(p1.id, true)).toHaveLength(1);
    } finally {
      db.close();
    }
  });
});
