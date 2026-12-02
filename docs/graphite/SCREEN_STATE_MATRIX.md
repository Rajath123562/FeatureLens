# FeatureLens Graphite — Screen State Matrix (P01–P25)

Every surface P01–P25 is tested across all specified viewports, themes, and interactive states.

| Page ID | Title                | Route                 | 1440x900 Light | 1440x900 Dark | 1024x768 | 390x844 | 320px Reflow | 200% Zoom | Applicable States                         |
| ------- | -------------------- | --------------------- | -------------- | ------------- | -------- | ------- | ------------ | --------- | ----------------------------------------- |
| P01     | Overview             | `/`                   | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, stale, error       |
| P02     | Features / Explorer  | `/features`           | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, filtered, error    |
| P03     | Application Graph    | `/graph`              | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, selected, list-alt |
| P04     | Live Inspector       | `/live-inspector`     | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | disconnected, attached, recording, paused |
| P05     | Click to Code        | `/click-to-code`      | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, selected, unknown, error           |
| P06     | Impact Radar         | `/impact-radar`       | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | no-changes, analyzing, ready, error       |
| P07     | Behaviour Diff       | `/behaviour-diff`     | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, incomparable       |
| P08     | Regressions          | `/regressions`        | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, selected, error    |
| P09     | Change Contracts     | `/contracts`          | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, tampered, error    |
| P10     | Real User Simulator  | `/simulator`          | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, running, ready, cancelled, error   |
| P11     | Tests                | `/tests`              | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, running, error     |
| P12     | Verification         | `/verification`       | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, running, passed, failed   |
| P13     | Bug Time Machine     | `/time-machine`       | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, investigating, ready, inconclusive |
| P14     | Repair Arena         | `/repair-arena`       | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, comparing, ready, disqualified     |
| P15     | Agent Context        | `/agent-context`      | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, previewing, ready, redacted        |
| P16     | Evidence Passport    | `/passport`           | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, valid, tampered, error             |
| P17     | Release Intelligence | `/release`            | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | evaluating, ready-staged, not-ready       |
| P18     | Settings             | `/settings`           | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | ready, saving, trust-revoked, error       |
| P19     | Continuous Watch     | `/watch`              | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | inactive, watching, debouncing, error     |
| P20     | Execution Timeline   | `/timeline`           | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, scrubbing          |
| P21     | Evidence Detail      | `/evidence`           | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, loading, ready, redacted, error    |
| P22     | Command Palette      | `#palette`            | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | closed, open, searching, no-results       |
| P23     | Release Gate Detail  | `/release/gate/:id`   | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | loading, ready, missing, blocker          |
| P24     | Onboarding           | `/onboarding`         | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | detecting, prereqs-failed, ready          |
| P25     | Workflow Draft       | `/features/:id/draft` | Yes            | Yes           | Yes      | Yes     | Yes          | Yes       | empty, editing, validating, protected     |
