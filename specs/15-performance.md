# 15 | Performance, reliability and portability

Design for a Windows laptop with 12 GB RAM, CPU-only operation and concurrent editor. No mandatory GPU/LLM. Node controller idle target ≤180 MiB RSS, workbench browser + managed test Chromium + controller combined target ≤900 MiB steady-state for sample (exclude target app, measure separately); peak total tooling ≤1.5 GiB for medium fixture, record actual process tree; avoid forced limits that cause silent failure. Targets measured on documented reference machine; if hardware differs report actual, do not claim compliance unmeasured.

## Budgets and measurement
| Operation | Target on sample after prerequisites |
|---|---|
| `doctor` / `init` detection | p95 ≤2s excluding user input |
| launch workbench | p95 ≤5s excluding target app startup/browser install |
| first useful workflow | ≤2 min for documented sample (including human recording; measure task) |
| inspect selection | p95 ≤150ms local response after event |
| impact calculation | p95 ≤2s for 5k source files / 100 workflows warm; ≤8s cold |
| run report generation | ≤3s for 100 workflows/1k steps excluding replay |
| UI interactions | p95 ≤100ms local controls where measurable; smooth scroll, stable layout; no blocking >200ms on routine view |
| replay | no arbitrary fixed sleeps; default timeout 10s step, 120s workflow, configurable within limits |

Benchmark with ≥10 measured iterations after warmup where applicable, report p50/p95, hardware, target app overhead, peak memory, cold cache, source sizes. First install timing excludes network variability but record separate full install; no claim under 60s unless measured. Target p95 first setup after installed prerequisites ≤60s for sample. UI graph initial visible max 200 nodes, expand/group; virtualize long lists (>200 rows); lazy load graph, report and code views; avoid all traces in memory. Concurrency 1 default, max 2 optional only isolated fixtures; cap worker count on low RAM. Incremental file hashes, bounded AST cache invalidated by content, ignore generated/vendor; conservative full fallback on partial graph. Use batched SQLite writes and bounded event stream; no busy polling. Browser/target process teardown on cancel/error/signal; recover stale lock safely with ownership check. Timeouts and abort propagate to browser, child process and collector; on SIGINT exit 130. No unsafe auto-restart loops. Disk quota and retention warning; no silent evidence loss or deleting approved definitions.

## Portability
Node 24 LTS supported patch, npm, Git and Chromium prerequisite; provide Windows PowerShell, macOS and Linux commands. Windows path case, drive letters, Unicode, spaces, shell quoting, signals and child cleanup; test actual runners. Linux browser dependencies documented; macOS arm64/x64 scope only as tested, Windows x64, Ubuntu x64 baseline; additional architectures explicitly unverified. No global install required. Offline operation after package/browser installed; target dependencies/test services may be separate. No Docker runtime requirement except optional PG test setup. Package assets local. Handle missing Git, unsupported stack, no free port, permission denied, locked DB, browser executable missing and lost server connection with actionable messages.
