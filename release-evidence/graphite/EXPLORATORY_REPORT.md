# Exploratory Testing Report (U-20, U-27)

- **Automated Exploratory Fuzzing**: `tests/real-user/exploratory-fuzz.test.ts` runs randomized input payloads, malformed payloads, and boundary strings against parser/redaction/API surfaces.
- **Multi-User & Concurrency Stress**: `tests/real-user/stress-stability.test.ts` exercises concurrent browser/server contexts and stability boundaries.
- **Live Exploratory Browser Findings**:
  - Verified clean error states when LocalServer auth token is absent (`401 Unauthorized` -> honest disconnected banner, zero stale or canned metrics).
  - Verified URL fragment token (`#token=...`) extraction to `sessionStorage` with `history.replaceState` stripping token from address bar immediately.
  - Discovered and fixed Windows `fs.rmSync` `EPERM` lock delay in Playwright `afterAll` cleanup by calling `PRAGMA wal_checkpoint(TRUNCATE)` in `DatabaseManager.close()`, `closeAllConnections?.()` in `LocalServer.stop()`, and retry-safe cleanup.
  - Discovered and fixed fixed-drawer inspector overlapping `1024x768`, `390x844`, and `320x640` viewports on initial load.
