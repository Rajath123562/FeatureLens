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

export class AdapterRegistry {
  private adapters = new Map<string, FeatureLensAdapterV1>();

  /**
   * Registers an adapter, enforcing apiVersion: 1 (FL-31).
   */
  public register(adapter: FeatureLensAdapterV1): void {
    if (adapter.apiVersion !== 1) {
      throw new Error(
        `Incompatible adapter API version for '${adapter.id}': expected 1, received ${(adapter as any).apiVersion}`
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
    for (const adapter of this.adapters.values()) {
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
  detect: () => true,
  setupPlan: () => ({ steps: ["Connect via loopback Playwright attach"], devOnly: true }),
  normalizeObservation: (e) => e,
  diagnose: () => ({ healthy: true, details: ["Generic browser adapter ready"] }),
};

export const reactViteAdapter: FeatureLensAdapterV1 = {
  id: "react-vite",
  name: "React + Vite Compiler Plugin",
  apiVersion: 1,
  capabilities: { frontend: true },
  detect: (meta) => {
    const deps = { ...meta.packageJson?.dependencies, ...meta.packageJson?.devDependencies };
    return "vite" in deps && ("react" in deps || "@vitejs/plugin-react" in deps);
  },
  setupPlan: () => ({
    steps: ["Inject @featurelens/vite-plugin into vite.config.ts (dev only)"],
    devOnly: true,
  }),
  normalizeObservation: (e) => e,
  diagnose: () => ({ healthy: true, details: ["React Vite adapter ready"] }),
};

export const expressNodeAdapter: FeatureLensAdapterV1 = {
  id: "express-node",
  name: "Express.js OpenTelemetry Middleware",
  apiVersion: 1,
  capabilities: { backend: true },
  detect: (meta) => {
    const deps = { ...meta.packageJson?.dependencies, ...meta.packageJson?.devDependencies };
    return "express" in deps;
  },
  setupPlan: () => ({
    steps: ["Import @featurelens/node-sdk and apply createFeatureLensMiddleware"],
    devOnly: true,
  }),
  normalizeObservation: (e) => e,
  diagnose: () => ({ healthy: true, details: ["Express node adapter ready"] }),
};

export const sqliteAdapter: FeatureLensAdapterV1 = {
  id: "sqlite-example",
  name: "SQLite Safe Database Adapter",
  apiVersion: 1,
  capabilities: { database: true },
  detect: () => true,
  setupPlan: () => ({
    steps: ["Wrap SQLite connection with wrapSqliteDatabase"],
    devOnly: true,
  }),
  normalizeObservation: (e) => e,
  diagnose: () => ({ healthy: true, details: ["SQLite adapter ready"] }),
};
