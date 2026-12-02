# Maintenance, Backups & Rollback

Operational runbook for maintaining FeatureLens installations.

## Storage Layout

FeatureLens stores local data in `.featurelens/` within the project root:

- `.featurelens/storage.sqlite`: Relational metadata, features, workflows, and runs.
- `.featurelens/artifacts/`: Run evidence, screenshots, reports, and repair bundles.
- `.featurelens/config.json`: Local project configuration.

## Backup Procedure

To back up all recorded workflows and test baselines:

```bash
# Safely create SQLite backup while database is online
sqlite3 .featurelens/storage.sqlite ".backup .featurelens/storage-backup.sqlite"
```

## Rollback Procedure

If a baseline update introduced an unintended regression:

```bash
# Revert to previous approved baseline version
featurelens baseline list
featurelens protect <workflow-id> --version <previous-version>
```

## Complete Uninstall & Purge

To completely remove FeatureLens and all stored artifacts from a repository:

```bash
# 1. Stop any running processes
featurelens stop

# 2. Remove dev dependency
npm uninstall featurelens

# 3. Purge local data directory
rm -rf .featurelens/
```
