# Troubleshooting & FAQ

Common questions and resolution steps for FeatureLens.

## 1. Port Collision: `Port 4200 is already in use`

- **Cause**: Another instance of FeatureLens or local service is running on port 4200.
- **Resolution**: Pass `--port <number>` or run `featurelens stop` to terminate running instances.
  ```bash
  featurelens open --port 4300
  ```

## 2. Trust Error: `Execution blocked: repository is untrusted`

- **Cause**: FeatureLens requires explicit user trust before spawning local managed development servers.
- **Resolution**: Inspect repository contents and grant trust:
  ```bash
  featurelens trust --yes
  ```

## 3. Ambiguous Locator Error

- **Cause**: Multiple elements in the DOM matched the generated selector during replay.
- **Resolution**: Add explicit `data-testid` attributes to your JSX host elements to provide deterministic locator anchors.

## 4. Playwright Chromium Missing

- **Cause**: Chromium browser binary not found in local system cache.
- **Resolution**: Install Chromium using the official FeatureLens CLI command:
  ```bash
  featurelens browser install
  ```

## 5. Storage Quota Exceeded

- **Cause**: Evidence storage directory exceeded `maxEvidenceMiB` (default: 250 MiB).
- **Resolution**: Purge older transient test artifacts:
  ```bash
  featurelens data purge --older-than 7
  ```
