# 03 | CLI, config and onboarding

Executable `featurelens` (published handle subject to availability); local dev `npm run fl -- ...`. All commands support `--help`, `--version` (root), `--project <path>`, `--json`, `--no-color`, `--verbose` (redacted), `--timeout <seconds>` where applicable. stdout machine JSON exactly one object in JSON mode, progress stderr. Human output uses words plus symbols only if terminal supports them. Path and command validation before side effects.

| Command | Contract |
|---|---|
| `doctor` | report Node/Git/Chromium/config/ports/permissions and actionable prerequisites; read-only |
| `init [--url <url>]` | detect stack from package.json/lockfile without executing; create validated config after preview; no target writes beyond explicitly chosen config; existing config not overwritten |
| `trust [--revoke]` | show exact target path, commands, origin allowlist and risk; explicit interactive confirmation or `--yes` explicit CI opt-in in trusted environment; revoke clears approval |
| `browser install` | explicit official Playwright Chromium installation; no silent download on scan |
| `open [--no-browser]` | start/attach local server, display URL, spawn controlled browser only when approved; handle occupied ports; Ctrl-C cleanup |
| `record [--name <name>]` | start real recording session via workbench, returns draft id; interactive browser required |
| `features list/show <id>` | inspect existing recorded features, coverage, assertions and status |
| `protect <id>` | replay draft or candidate, require explicit confirmation and source fingerprint; create new approved baseline only on pass; no auto approval |
| `impact [--base <git-ref>]` | read-only risk selection and reasons; unknown fallback all |
| `check [--all|--feature <id>] [--base <ref>] [--ci]` | default conservative selected set; all mode for required CI gate; never change baselines |
| `report <run-id> [--format html|json|markdown]` | generate redacted report under chosen allowed output directory |
| `export <run-id> [--format agent|zip]` | evidence bundle and repair instructions; safe bounded paths |
| `baseline verify/list` | hash verification/history; no automatic refresh |
| `baseline approve <id>` | alias of protect for intentional new version; require explicit reason and successful replay |
| `baseline export/import <path>` | export/import versioned non-secret approved definitions, verify manifest and limits; import needs explicit trust/approval before execution |
| `mcp` | stdio, no server exposure, logs stderr |
| `data purge [--older-than <days>] [--dry-run]` | show what will be deleted; require confirmation; protected definitions retained unless separately requested |
| `stop` | graceful termination of owned controller/browser/app process only, no killing unrelated PID |

Exit code 0 success or all executed mandatory assertions passed with no unknown required gate; 1 verified regression or failed assertion; 2 usage/config error; 3 infrastructure/blocked/unverified mandatory result; 4 integrity/security violation; 130 interrupted. Priority 4 > 3 > 1 > 0 for mixed check results (still report all failures). `impact` itself can exit 0 with unknown if report is valid; `check` cannot report a pass on empty required set. `--json` envelope `{schemaVersion:1,command,status,exitCode,data,warnings,errors:[{code,message,hint}],runId?}`. Help and version may use plain text. No credentials in output.

## Config contract
`featurelens.config.json`, JSON only (no executable config). Example (ports illustrative):
```json
{"schemaVersion":1,"app":{"baseUrl":"http://127.0.0.1:5173","mode":"attach","start":{"file":"npm","args":["run","dev"],"cwd":"."},"healthPath":"/","allowedOrigins":["http://127.0.0.1:5173","http://127.0.0.1:3000"]},"instrumentation":{"frontend":"vite","backend":"express","captureBodies":false},"replay":{"stepTimeoutMs":10000,"runTimeoutMs":120000,"concurrency":1,"fixtureReset":null},"privacy":{"retentionDays":7,"maxEvidenceMiB":250,"screenshots":"off"}}
```
Validate exact keys, bounded lengths, URL schemes/origins, no userinfo, no wildcard, canonical project-relative cwd, numeric limits; reject unsupported version. `attach` never executes configured start; `managed` requires explicit trust and health check. `fixtureReset` optional explicit `{file,args,cwd}` approved command limited to known dev fixture. Config hash includes executable/args/cwd/origins; changes invalidate approval. No shell command strings, no dotenv secret copying, no environment dumps. Windows npm.cmd spawning via reviewed platform adapter with strict argument handling; reject unsafe metacharacters if shell unavoidable; test spaces and non-ASCII paths. Use isolated browser profile. First-run wizard guides attach vs managed, browser install, optional instrumentation, first test and known limitations. Do not modify Vite config silently: show exact diff and allow user to approve optional dev plugin install. Support manually running target and attaching.
