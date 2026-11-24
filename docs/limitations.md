# Known Limitations

FeatureLens is engineered specifically for local web feature verification. The following constraints apply to version 1.0:

1. **Supported Frameworks**:
   - First-class support is limited to React 18 / 19 and Vite 5 / 6.
   - Non-Vite bundlers (Webpack, Turbopack) and other frameworks (Vue, Svelte, Angular) operate in generic black-box mode without click-to-code JSX source mapping.

2. **Backend Stacks**:
   - Distributed trace correlation requires Express 4 / 5 on Node.js v24+.
   - Non-Express backends (NestJS, Fastify, Go, Python) require custom traceparent middleware.

3. **Browser Automation**:
   - Workflows are executed in Playwright Chromium. Multi-browser cross-engine testing (WebKit, Firefox) is planned for future releases.

4. **Dynamic Code Boundaries**:
   - Complex runtime code generation (`eval()`, WebAssembly, Web Workers) cannot be analyzed statically and defaults to `UNKNOWN` impact risk.

5. **Same-User Local Boundary**:
   - FeatureLens trust and tamper detection protect against accidental regressions and CI manipulation; it does not protect against a malicious local user with direct filesystem write access to the SQLite database.
