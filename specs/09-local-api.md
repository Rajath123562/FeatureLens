# 09 | Local workbench API and jobs

HTTP server binds 127.0.0.1 only by default; choose available port atomically. Serve UI and API same origin. Use per-launch random capability passed via URL fragment once, exchange for session token in memory, remove fragment; never log token, never put in query string. UI authorization via explicit bearer token, validate Host/Origin for browser requests, no permissive CORS, no cookie-only mutation auth, no DNS rebinding; direct CLI/MCP trusted IPC via explicit token scoped to local workspace. Separate collector token. Local same-user compromise out of scope; no remote access mode v1. Limit body 1 MiB default; artifacts streamed with max size and safe mime. Escape untrusted text.

## Versioned endpoints `/api/v1`
| Method/path | Purpose |
|---|---|
| GET `/health` | minimal process state (no sensitive paths); all others auth |
| GET `/project` | supported stack, relative path label, config/trust status, capabilities |
| GET `/features` and `/features/:id` | paginated feature/version/detail |
| POST `/sessions` | start inspect/record session, validates trusted target |
| POST `/sessions/:id/pause`, `/resume`, `/stop`, `/cancel` | state-checked controls |
| GET `/sessions/:id/events?after=<seq>` | bounded paginated sanitized events |
| GET `/sessions/:id/graph` | nodes/edges + completeness |
| POST `/features` | save draft from session |
| PATCH `/features/:id/draft` | update draft, optimistic revision check |
| POST `/features/:id/validate` | queue replay of draft |
| POST `/features/:id/approve` | explicit reason + successful replay ID + expected draft hash |
| POST `/impact` | compute read-only impact |
| POST `/runs` | queue authorized replay; scope selected/all/one |
| GET `/runs`, `/runs/:id` | history and report |
| POST `/jobs/:id/cancel` | cancellation; idempotent |
| GET `/jobs/:id` | authoritative state |
| GET `/events?after=<seq>` | authenticated streaming via fetch/SSE parser, resume sequence, heartbeat |
| GET `/artifacts/:id` | redacted content only, safe headers |
| POST `/exports` | generate bounded safe report/bundle |
| GET `/settings`, PATCH `/settings` | validated UI preferences and privacy settings; trust changes via CLI/explicit confirmation |
| POST `/collector/spans` | separate collector capability; bounded batch |

Request JSON schemas and response `{schemaVersion:1,data,error?}`; 400 validation, 401/403 auth, 404 missing, 409 invalid state/revision, 413 size, 429 bounded queue, 503 unavailable. Error `{code,message,hint,requestId}` without internal secrets. Idempotency key for start/approve/export; atomic approval against expected hash. No arbitrary read-file, execute-command, eval or proxy endpoint. Validate IDs not paths. Job state queued→running→completed/failed/blocked/cancelled; progress counts reflect real steps, not animated fake percentage. Reconnect reloads snapshot and resumes events or requests full resync if buffer expired. On restart running jobs incomplete. UI never derives PASS from transport success. OpenAPI/typed client generated from schemas or validated contract tests, documented endpoint list.
