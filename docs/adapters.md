# Adapters & Extensibility

FeatureLens is designed to be extensible across frameworks and databases via versioned adapter contracts.

## Adapter Contract (`FeatureLensAdapterV1`)

Adapters implement the `FeatureLensAdapterV1` interface (`apiVersion: 1`):

```ts
export interface FeatureLensAdapterV1 {
  readonly apiVersion: 1;
  readonly name: string;
  readonly kind: "frontend" | "backend" | "database";

  detect(projectRoot: string): Promise<boolean>;
  getCapabilities(): {
    tracing: boolean;
    sourceMapping: boolean;
    queryInspection: boolean;
  };
}
```

## Built-In Adapters

- `react-vite`: Frontend dev JSX instrumentation and source mapping.
- `express-node`: Backend HTTP route interception and W3C trace context propagation.
- `sqlite-native`: Database query span wrapping with zero parameter leakage.
- `postgres-node`: PostgreSQL client span wrapping for relational databases.

## Security Boundaries for Third-Party Adapters

- Adapters are pure in-process libraries; FeatureLens never downloads or executes unvetted third-party adapter scripts dynamically.
- Incompatible API versions are strictly rejected by `AdapterRegistry`.
