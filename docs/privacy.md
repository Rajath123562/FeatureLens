# Security & Privacy Boundaries

FeatureLens is architected with security and privacy as core operational constraints, not an afterthought.

## Local-First Isolation

- FeatureLens operates 100% locally on your development machine.
- Zero telemetry, analytics, or trace data is transmitted to external cloud services or third-party servers.
- The local server binds strictly to `127.0.0.1` and enforces Host header validation, capability tokens, and Origin verification to prevent DNS rebinding and cross-site scripting attacks.

---

## Secret Masking & Redaction

Sensitive values are scrubbed before writing to disk:

1. **Password Masking**: Password input fields are masked in memory; passwords are never persisted in workflow step records.
2. **Authorization Headers**: HTTP `Authorization`, `Cookie`, and `Set-Cookie` header values are redacted in network traces.
3. **Database Parameters**: The SQLite wrapper logs statement operations (SELECT, INSERT, UPDATE) with zero SQL parameter values or returned row contents.
4. **URL Sanitation**: URL query parameters and fragments are stripped from persisted request logs.

---

## Local Trust Model

FeatureLens prevents arbitrary execution of untrusted code:

- Running dev servers or replay processes requires explicit trust approval (`featurelens trust`).
- Trust records are tied to the Git repository commit hash. If repository state changes drastically, trust must be re-affirmed.
