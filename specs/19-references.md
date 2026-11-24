# 19 | Technical references and provenance

Consult primary docs and verify supported API/version at implementation time. Links checked in preparing this package where noted; this is a design specification, not a claim of installed dependencies. Prefer official docs and exact release notes; record resolved versions, URLs and access date in ADRs. Avoid reproducing upstream text wholesale.

| Topic | Primary reference |
|---|---|
| Antigravity workspace skills | https://antigravity.google/docs/skills |
| Upstream Unslop skill | https://github.com/heydamir/unslop ; https://github.com/heydamir/unslop/tree/main/skills/unslop |
| Unslop attribution | Damir Sokolovsky, CC BY 4.0, https://github.com/heydamir/unslop/blob/main/LICENSE |
| Vite transform/plugin API | https://vite.dev/guide/api-plugin.html |
| Playwright coverage (Chromium) | https://playwright.dev/docs/api/class-coverage |
| Playwright trace and best practices | https://playwright.dev/docs/trace-viewer ; https://playwright.dev/docs/best-practices |
| Playwright locators | https://playwright.dev/docs/locators |
| CDP precise coverage | https://chromedevtools.github.io/devtools-protocol/tot/Profiler/ |
| OpenTelemetry Node | https://opentelemetry.io/docs/languages/js/getting-started/nodejs/ |
| Trace context propagation | https://opentelemetry.io/docs/concepts/context-propagation/ |
| Node SQLite API (verify chosen Node 24 patch) | https://nodejs.org/docs/latest-v24.x/api/sqlite.html |
| Git diff/rename/NUL | https://git-scm.com/docs/git-diff ; https://git-scm.com/docs/git-status |
| MCP TS SDK stdio | https://ts.sdk.modelcontextprotocol.io/ ; https://modelcontextprotocol.io/ |
| GitHub Actions security | https://docs.github.com/en/actions/reference/security/secure-use ; https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target |
| WCAG 2.2 | https://www.w3.org/TR/WCAG22/ |
| React Flow | https://reactflow.dev/learn |
| npm packaging | https://docs.npmjs.com/cli/commands/npm-pack |

Product differentiation is a hypothesis: visual feature recording, observed source mapping, conservative impact and executable protection in one local workflow. Adjacent tools include React Grab (https://github.com/aidenybai/react-grab), Chrome DevTools MCP (https://github.com/ChromeDevTools/chrome-devtools-mcp), Playwright and OpenTelemetry themselves. Investigate existing implementations and license before borrowing any code. No claim of being first, best, or guaranteed stars. The package prioritizes measurable utility and usability. No paid services required for core.
