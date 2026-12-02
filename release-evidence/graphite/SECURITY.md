# Security Verification Summary (FL-20..23, U-38, U-45, G-17)

- **Path Traversal Containment**: Shared `isPathInsideRoot` / `resolvePathInsideRoot` enforced in `packages/impact/src/living-graph.ts` (`resolveClickToCode`), `packages/report/src/passport.ts`, `packages/report/src/bundle.ts`, and `packages/local-server/src/server.ts`.
- **Loopback & Capability Auth**: `LocalServer` binds strictly to `127.0.0.1`, validates `Host` (`127.0.0.1` / `localhost`), validates `Origin` on mutating requests, requires timing-safe Bearer session tokens on `/api/v1/*`, and extracts `#token=` in UI via `sessionStorage` + `history.replaceState` removal.
- **Secret Scrubbing & Tamper Detection**: Verified by `tests/security/threats.test.ts` and programmatic negative checks in `scripts/verify-release.ts` (`EvidencePassportManager` SHA-256 verification failure on mutated files; `detectBaselineTampering` detection of removed baseline assertions).
- **Local-First Boundary**: Zero cloud dependencies, remote fonts, runtime LLMs, or external telemetry present.
