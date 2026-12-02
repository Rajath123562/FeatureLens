# Instrumentation & Distributed Tracing

FeatureLens bridges frontend DOM interactions to backend Express routes and database queries using non-invasive dev instrumentation.

## Vite Plugin (`@featurelens/vite-plugin`)

The Vite plugin injects non-invasive source tracking markers during development builds:

- Operates strictly in dev mode (`command === "serve"`). Production builds contain zero injected markers.
- Injects `data-fl-id` into JSX host elements (e.g. `<button>`, `<div>`).
- Generates an in-memory `SourceManifest` mapping IDs to exact source file, line, and column coordinates.

### Adding to Vite Config

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { featureLensVitePlugin } from "@featurelens/vite-plugin";

export default defineConfig({
  plugins: [react(), featureLensVitePlugin()],
});
```

---

## Node SDK (`@featurelens/node-sdk`)

The Node SDK instruments Express backends with context propagation:

- Reads incoming W3C `traceparent` headers (`00-<traceId>-<spanId>-<flags>`).
- Propagates trace context across asynchronous boundaries using `AsyncLocalStorage`.
- Batches spans to the local collector loopback server via HTTP POST.

### Adding to Express App

```ts
import express from "express";
import {
  featureLensMiddleware,
  featureLensSqliteWrapper,
} from "@featurelens/node-sdk";
import { DatabaseSync } from "node:sqlite";

const app = express();
app.use(featureLensMiddleware());

const rawDb = new DatabaseSync("app.db");
const db = featureLensSqliteWrapper(rawDb);
```

### Database Security

The SQLite database wrapper logs operation type (SELECT, INSERT, UPDATE) and affected table name where detectable, with **zero query text or parameter values logged**, preventing sensitive data leaks.
