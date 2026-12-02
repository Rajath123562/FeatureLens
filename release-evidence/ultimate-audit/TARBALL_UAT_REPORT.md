# Clean Tarball UAT & Distribution Report (`FL-35`)

- **Tarball Path**: `release-evidence/package/featurelens-1.0.0.tgz`
- **Package**: `featurelens@1.0.0` (24 files, 3.3 kB packed / 9.3 kB unpacked)
- **SHA-256**: `8aae97686409bbdba22384afc63d043e362cb38cbc6509120b99e931c000c5d7`
- **Automated Verification (`tests/package/tarball-install.test.ts`)**:
  - Unpacks cleanly in isolated temporary directory.
  - Verifies `LICENSE`, `NOTICE`, `README.md`, `package.json`, and `dist/bin.js`.
  - Confirms zero leaked `.env`, `.sqlite`, `.sqlite-wal`, or `*.test.*` files.
  - Executes `node dist/bin.js --help` and `node dist/bin.js doctor --json` from unpacked package in isolated temp directory -> PASS.
