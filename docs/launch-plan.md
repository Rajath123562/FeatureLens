# Open-Source Launch Plan

Strategic release and distribution plan for FeatureLens v1.0.

## Release Readiness Check

- [x] All 38 acceptance criteria (FL-00 to FL-37) implemented and verified.
- [x] Full test suite green across unit, integration, security, E2E, a11y, and package.
- [x] Upstream `heydamir/unslop` visual redline audit complete with before/after screenshots.
- [x] Frozen benchmark protocol passing all release thresholds (100% recall, 100% detection, 0% false positives).
- [x] npm package tarball verified (`release-evidence/package/featurelens-1.0.0.tgz`).

## Community Announcement Copy (Draft)

```markdown
Show HN: FeatureLens – Local-first feature verification and regression detection for React/Vite

Hi HN, we built FeatureLens to solve regression fatigue in web development.

FeatureLens records working features in Chromium, maps DOM elements to your exact JSX source line and Express routes, analyzes Git changes to predict affected workflows, and replays deterministic assertions without arbitrary sleeps.

Key properties:

- 100% local-first: zero cloud telemetry, no account required, runs offline.
- Click-to-Code: dev Vite plugin resolves DOM interactions to source coordinates.
- Distributed Tracing: correlates browser actions to Express backend spans.
- AST Git Impact: evaluates blast radius and catches broken workflows before CI.
- MCP Server: enables AI coding agents to inspect features and fix regressions safely.

GitHub: https://github.com/featurelens/featurelens
Docs: https://featurelens.dev/docs
```
