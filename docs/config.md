# Configuration Reference (`featurelens.config.json`)

FeatureLens is configured via `featurelens.config.json` in your project root.

## Schema

```json
{
  "schemaVersion": "1.0.0",
  "app": {
    "name": "My App",
    "framework": "react",
    "bundler": "vite",
    "baseUrl": "http://127.0.0.1:5173",
    "mode": "managed",
    "entry": "src/main.tsx",
    "command": "npm run dev"
  },
  "instrumentation": {
    "frontend": "vite-plugin",
    "backend": "node-sdk",
    "backendUrl": "http://127.0.0.1:3001"
  },
  "privacy": {
    "retentionDays": 14,
    "maxEvidenceMiB": 250,
    "screenshots": "redacted_only"
  },
  "retest": {
    "defaultScope": "selected",
    "timeoutMs": 10000,
    "retries": 0
  }
}
```

## Options

### `app`

- `name` (string, required): Application display name.
- `framework` (string): `"react"` or `"generic"`.
- `bundler` (string): `"vite"` or `"none"`.
- `baseUrl` (string, required): URL where frontend is served.
- `mode` (string): `"managed"` (FeatureLens manages process) or `"attach"` (user starts dev server).
- `command` (string, optional): Command executed when `mode: "managed"`.

### `instrumentation`

- `frontend` (string): `"vite-plugin"` or `"none"`.
- `backend` (string): `"node-sdk"`, `"custom"`, or `"none"`.
- `backendUrl` (string, optional): Base URL of Express backend.

### `privacy`

- `retentionDays` (number): Days before transient test evidence is purged (default: 14).
- `maxEvidenceMiB` (number): Max disk space allocated for trace screenshots and logs (default: 250).
- `screenshots` (string): `"none"`, `"redacted_only"`, or `"full"`.
