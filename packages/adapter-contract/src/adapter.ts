import { redactObject } from "@featurelens/core";

export interface AdapterCapabilities {
  frontend?: boolean;
  backend?: boolean;
  database?: boolean;
  fixtureReset?: boolean;
}

export interface AdapterMetadata {
  packageJson?: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  files?: string[];
}

export interface SetupPlan {
  steps: string[];
  devOnly: boolean;
}

/**
 * Versioned FeatureLens Adapter Contract (FL-31, Spec 12).
 * External adapters and built-ins implement this contract.
 */
export interface FeatureLensAdapterV1 {
  id: string;
  name: string;
  apiVersion: 1;
  capabilities: AdapterCapabilities;

  detect(metadata: AdapterMetadata): boolean;
  setupPlan(): SetupPlan;
  normalizeObservation(rawEvent: any): any;
  diagnose(): { healthy: boolean; details: string[] };
}

function baseNormalizeObservation(adapterId: string, rawEvent: any): any {
  if (!rawEvent || typeof rawEvent !== "object") {
    return rawEvent;
  }
  const redacted = redactObject(rawEvent);
  const route =
    typeof redacted.route === "string"
      ? redacted.route
      : typeof redacted.url === "string"
        ? redacted.url
        : undefined;
  return {
    ...redacted,
    adapterId,
    normalizedAt: redacted.normalizedAt ?? new Date().toISOString(),
    ...(route ? { route } : {}),
  };
}

function getAllDeps(meta: AdapterMetadata): Record<string, string> {
  return {
    ...(meta.packageJson?.dependencies ?? {}),
    ...(meta.packageJson?.devDependencies ?? {}),
  };
}

export class AdapterRegistry {
  private adapters = new Map<string, FeatureLensAdapterV1>();

  /**
   * Registers an adapter, enforcing apiVersion: 1 (FL-31).
   */
  public register(adapter: FeatureLensAdapterV1): void {
    if (adapter.apiVersion !== 1) {
      throw new Error(
        `Incompatible adapter API version for '${adapter.id}': expected 1, received ${(adapter as any).apiVersion}`,
      );
    }
    this.adapters.set(adapter.id, adapter);
  }

  public get(id: string): FeatureLensAdapterV1 | undefined {
    return this.adapters.get(id);
  }

  public list(): FeatureLensAdapterV1[] {
    return Array.from(this.adapters.values());
  }

  public detectBest(metadata: AdapterMetadata): FeatureLensAdapterV1 | null {
    const specific: FeatureLensAdapterV1[] = [];
    const generic: FeatureLensAdapterV1[] = [];
    for (const adapter of this.adapters.values()) {
      if (adapter.id === "generic-browser") {
        generic.push(adapter);
      } else {
        specific.push(adapter);
      }
    }
    for (const adapter of [...specific, ...generic]) {
      if (adapter.detect(metadata)) {
        return adapter;
      }
    }
    return null;
  }
}

// Built-in Adapter Descriptors
export const genericBrowserAdapter: FeatureLensAdapterV1 = {
  id: "generic-browser",
  name: "Generic Browser Instrumentation",
  apiVersion: 1,
  capabilities: { frontend: true },
  detect: (meta) => {
    const files = meta.files ?? [];
    const deps = getAllDeps(meta);
    return (
      files.some((f) => /\.(?:html|htm|jsx|tsx|vue|svelte|css)$/i.test(f)) ||
      "react" in deps ||
      "vue" in deps ||
      "svelte" in deps ||
      "playwright" in deps
    );
  },
  setupPlan: () => ({
    steps: ["Connect via loopback Playwright attach"],
    devOnly: true,
  }),
  normalizeObservation: (e) => baseNormalizeObservation("generic-browser", e),
  diagnose: () => {
    const major = Number(process.versions.node.split(".")[0]);
    const ok = Number.isFinite(major) && major >= 20;
    return {
      healthy: ok,
      details: [
        ok
          ? `Generic browser adapter ready on Node ${process.version}`
          : `Unsupported Node version ${process.version}; Node >=20 required`,
      ],
    };
  },
};

export const reactViteAdapter: FeatureLensAdapterV1 = {
  id: "react-vite",
  name: "React + Vite Compiler Plugin",
  apiVersion: 1,
  capabilities: { frontend: true },
  detect: (meta) => {
    const deps = getAllDeps(meta);
    return (
      "vite" in deps && ("react" in deps || "@vitejs/plugin-react" in deps)
    );
  },
  setupPlan: () => ({
    steps: ["Inject @featurelens/vite-plugin into vite.config.ts (dev only)"],
    devOnly: true,
  }),
  normalizeObservation: (e) => baseNormalizeObservation("react-vite", e),
  diagnose: () => ({
    healthy: true,
    details: [`React Vite adapter ready on Node ${process.version}`],
  }),
};

export const expressNodeAdapter: FeatureLensAdapterV1 = {
  id: "express-node",
  name: "Express.js OpenTelemetry Middleware",
  apiVersion: 1,
  capabilities: { backend: true },
  detect: (meta) => {
    const deps = getAllDeps(meta);
    return "express" in deps;
  },
  setupPlan: () => ({
    steps: [
      "Import @featurelens/node-sdk and apply createFeatureLensMiddleware",
    ],
    devOnly: true,
  }),
  normalizeObservation: (e) => baseNormalizeObservation("express-node", e),
  diagnose: () => ({
    healthy: true,
    details: [`Express node adapter ready on Node ${process.version}`],
  }),
};

export const sqliteAdapter: FeatureLensAdapterV1 = {
  id: "sqlite-example",
  name: "SQLite Safe Database Adapter",
  apiVersion: 1,
  capabilities: { database: true },
  detect: (meta) => {
    const deps = getAllDeps(meta);
    const files = meta.files ?? [];
    return (
      "better-sqlite3" in deps ||
      "sqlite3" in deps ||
      "sqlite" in deps ||
      "@sqlite.org/sqlite-wasm" in deps ||
      files.some((f) => /\.(?:sqlite|sqlite3|db)$/i.test(f))
    );
  },
  setupPlan: () => ({
    steps: ["Wrap SQLite connection with wrapSqliteDatabase"],
    devOnly: true,
  }),
  normalizeObservation: (e) => baseNormalizeObservation("sqlite-example", e),
  diagnose: () => {
    const major = Number(process.versions.node.split(".")[0]);
    const hasNativeSqlite = Number.isFinite(major) && major >= 22;
    return {
      healthy: true,
      details: [
        hasNativeSqlite
          ? `SQLite adapter ready (node:sqlite available on ${process.version})`
          : `SQLite adapter ready via package driver on ${process.version}`,
      ],
    };
  },
};

export const nextjsAppAdapter: FeatureLensAdapterV1 = {
  id: "nextjs-app",
  name: "Next.js App Router Adapter",
  apiVersion: 1,
  capabilities: { frontend: true, backend: true },
  detect: (meta) => {
    const deps = getAllDeps(meta);
    const files = meta.files ?? [];
    return (
      "next" in deps ||
      files.some((f) => /(?:^|\/)(?:app\/layout\.tsx|next\.config\.)/.test(f))
    );
  },
  setupPlan: () => ({
    steps: [
      "Enable FeatureLens Playwright attach for Next.js client/server routes",
      "Wrap Route Handlers in app/api/* with @featurelens/node-sdk trace context",
    ],
    devOnly: true,
  }),
  normalizeObservation: (e) => baseNormalizeObservation("nextjs-app", e),
  diagnose: () => ({
    healthy: true,
    details: [`Next.js App Router adapter ready on Node ${process.version}`],
  }),
};

export const fastifyHonoAdapter: FeatureLensAdapterV1 = {
  id: "fastify-hono",
  name: "Fastify / Hono HTTP Adapter",
  apiVersion: 1,
  capabilities: { backend: true },
  detect: (meta) => {
    const deps = getAllDeps(meta);
    return "fastify" in deps || "hono" in deps;
  },
  setupPlan: () => ({
    steps: [
      "Register FeatureLens request lifecycle hook for trace-id & redacted span forwarding",
    ],
    devOnly: true,
  }),
  normalizeObservation: (e) => baseNormalizeObservation("fastify-hono", e),
  diagnose: () => ({
    healthy: true,
    details: [`Fastify/Hono adapter ready on Node ${process.version}`],
  }),
};

export const postgresAdapter: FeatureLensAdapterV1 = {
  id: "postgres-guardian",
  name: "PostgreSQL Schema & Migration Guardian Adapter",
  apiVersion: 1,
  capabilities: { database: true, fixtureReset: true },
  detect: (meta) => {
    const deps = getAllDeps(meta);
    const files = meta.files ?? [];
    return (
      "pg" in deps ||
      "postgres" in deps ||
      "prisma" in deps ||
      files.some((f) => /(?:prisma\/schema\.prisma|drizzle\.config\.)/.test(f))
    );
  },
  setupPlan: () => ({
    steps: [
      "Connect local disposable PostgreSQL schema snapshotter (read-only production block)",
    ],
    devOnly: true,
  }),
  normalizeObservation: (e) => baseNormalizeObservation("postgres-guardian", e),
  diagnose: () => ({
    healthy: true,
    details: [`PostgreSQL guardian adapter ready on Node ${process.version}`],
  }),
};

export const BUILT_IN_ADAPTERS: FeatureLensAdapterV1[] = [
  genericBrowserAdapter,
  reactViteAdapter,
  expressNodeAdapter,
  sqliteAdapter,
  nextjsAppAdapter,
  fastifyHonoAdapter,
  postgresAdapter,
];

export function createDefaultAdapterRegistry(): AdapterRegistry {
  const registry = new AdapterRegistry();
  for (const adapter of BUILT_IN_ADAPTERS) {
    registry.register(adapter);
  }
  return registry;
}
