# CI & GitHub Actions Integration

FeatureLens runs seamlessly in Continuous Integration pipelines to catch regressions on pull requests.

## GitHub Actions Workflow Template

Create `.github/workflows/featurelens-ci.yml`:

```yaml
name: FeatureLens Regression Gate

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm

      - name: Install dependencies
        run: npm ci

      - name: Install Playwright Chromium
        run: npx playwright install chromium --with-deps

      - name: Run FeatureLens Check
        run: npx featurelens check --base origin/main

      - name: Upload Test Report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: featurelens-report
          path: .featurelens/artifacts/
          retention-days: 14
```

## Security Best Practices in CI

- Use least-privilege permissions: `contents: read`.
- Always fetch full git history (`fetch-depth: 0`) so base references can be verified.
- Pin third-party GitHub Actions to specific commit SHAs or major versions.
- Never execute arbitrary user scripts from unapproved forks.
