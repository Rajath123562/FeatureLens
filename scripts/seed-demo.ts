import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { FeatureLensConfigSchema } from "@featurelens/core";
import {
  DatabaseManager,
  MigrationManager,
  ProjectRepository,
  FeatureRepository,
  RunRepository,
  resolveProjectDbPath,
} from "@featurelens/storage";

function resolveTargetDir(): string {
  const idx = process.argv.indexOf("--project");
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]!);
  }
  return path.resolve("examples/shop");
}

function main() {
  const projectDir = resolveTargetDir();
  const configPath = path.join(projectDir, "featurelens.config.json");
  if (!fs.existsSync(configPath)) {
    throw new Error(`Config not found at ${configPath}`);
  }

  const rawConfig = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const config = FeatureLensConfigSchema.parse({
    ...rawConfig,
    projectRoot: projectDir,
  });
  const configHash = crypto
    .createHash("sha256")
    .update(JSON.stringify(config))
    .digest("hex");

  const dbPath = resolveProjectDbPath(projectDir);
  const db = new DatabaseManager({ path: dbPath });
  new MigrationManager(db).migrateToLatest();

  try {
    const projectRepo = new ProjectRepository(db);
    const featureRepo = new FeatureRepository(db);
    const runRepo = new RunRepository(db);

    const project = projectRepo.createOrGet(projectDir, configHash);
    const existingFeatures = featureRepo.listByProject(project.id);

    if (existingFeatures.length === 0) {
      const f1 = featureRepo.create(
        project.id,
        "[DEMO FIXTURE] Checkout & Cart Totals",
        "Sample fixture workflow verifying cart subtotal, tax, and checkout confirmation.",
      );
      featureRepo.create(
        project.id,
        "[DEMO FIXTURE] Catalog Search & Filter",
        "Sample fixture workflow verifying product search query and category filter state.",
      );

      const run = runRepo.createRun({
        projectId: project.id,
        baseRef: "HEAD~1",
        headFingerprint: configHash.slice(0, 16),
        mode: "all",
        integrityStatus: "intact",
      });
      runRepo.updateRunStatus(run.id, "PASSED_ALL");
      console.log(
        `Seeded labeled demo fixture data for ${projectDir} (projectId=${project.id}, f1=${f1.id}).`,
      );
    } else {
      console.log(
        `Project ${projectDir} already has ${existingFeatures.length} feature(s); skipping seed.`,
      );
    }
  } finally {
    db.close();
  }
}

main();
