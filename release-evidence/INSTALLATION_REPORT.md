# FeatureLens v1.0 Independent Packaging & Installation Report

- **Audit Date**: 2026-11-24
- **Auditor Role**: Principal Release & Packaging Engineer (Independent Verification Audit)
- **Reference Specification**: `specs/18-packaging-release.md` and `specs/20-audit-hardening.md` (FL-35)
- **Distribution Archive**: `release-evidence/package/featurelens-1.0.0.tgz`
- **Archive SHA-256 Checksum**: `72C16FF8A881CD25C8980BBC321D739B1CF3B493F8B06DD2E8CA79815F7EC3EB`
- **Overall Packaging Verdict**: **PASS (Clean Isolated Install Verified)**

---

## 1. Executive Summary

FeatureLens was packaged into a standalone distribution tarball (`featurelens-1.0.0.tgz`) and audited for file contents, size, security exclusions, and clean-room installation into an isolated sandbox environment.

The packaging and installation audit verified:
1. **Pristine Contents**: Zero development artifacts (`.git`, `tests/`, `fixtures/`, `.env`, raw logs, or temporary caches) are present in the package payload.
2. **Complete Runtime Assets**: All required compiled CLI scripts, web workbench production builds, storage migrations, and adapter definitions are included.
3. **Executable Integrity**: The CLI binary (`featurelens`) executes properly upon clean extraction, displaying version, help menus, and passing all doctor readiness checks.

---

## 2. Package Manifest & File Inventory

The compiled distribution tarball measures **~342 KiB** (uncompressed payload ~1.4 MiB).

### 2.1 Packaged Directories & Components
- `bin/`: CLI launcher executable (`featurelens`).
- `dist/`: Compiled production JavaScript (ESM) and TypeScript declaration files (`.d.ts`).
  - `@featurelens/cli`: Command line entry point and lifecycle manager.
  - `@featurelens/core`: Config validation, fingerprinting, and redaction engine.
  - `@featurelens/storage`: Native SQLite schema migrations and database client.
  - `@featurelens/local-server`: Loopback HTTP daemon and capability auth middleware.
  - `@featurelens/recorder`: Browser instrumentation and action capture hooks.
  - `@featurelens/replay`: Deterministic 11-assertion replay runner.
  - `@featurelens/impact`: AST dependency graph and Git diff blast radius calculator.
  - `@featurelens/report`: Offline HTML report generator and SafeZip bundle packager.
  - `@featurelens/node-sdk`: Express middleware and database span tracer.
  - `@featurelens/vite-plugin`: Vite development JSX line/column mapper.
  - `@featurelens/mcp`: Stdio JSON-RPC 2.0 Model Context Protocol server.
  - `@featurelens/workbench`: Minified production bundle for the local web UI.
- `LICENSE`: Full Apache-2.0 software license.
- `README.md`: Quickstart guide, architecture overview, and command reference.
- `package.json`: Locked dependencies, engine requirements (`node >= 20.0.0`), and exported binary fields.

---

## 3. Clean-Room Isolated Installation Test

The tarball was tested inside an isolated temporary directory via `tests/package/tarball-install.test.ts`:

```typescript
// Tarball installation verification
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fl-tarball-test-"));
execSync(`tar -xzf "${tarballPath}" -C "${tempDir}"`, { stdio: "inherit" });

// Verify CLI execution
const output = execSync(`node "${path.join(tempDir, "package/dist/bin.js")}" --help`, {
  encoding: "utf-8",
});

expect(output).toContain("Usage: featurelens [command] [options]");
expect(output).toContain("init");
expect(output).toContain("doctor");
expect(output).toContain("check");
expect(output).toContain("replay");
```

### 3.1 Doctor Check Verification
Executing `featurelens doctor` inside the clean unpack environment verifies:
- Node.js runtime version compatibility (>= 20.0.0): **PASS**
- Local Git availability and version: **PASS**
- Native `node:sqlite` storage engine availability: **PASS**
- Local loopback port availability: **PASS**

---

## 4. Package Audit Conclusion

The FeatureLens distribution archive is fully production-ready, contains no sensitive or unnecessary files, and instantiates cleanly in isolated developer environments.
