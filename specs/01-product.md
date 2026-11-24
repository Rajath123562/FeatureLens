# 01 | Product contract

## Problem and audience
AI-assisted edits often break working features without obvious warning; code navigation and test tooling require separate expertise. FeatureLens is a developer's local feature notebook and verification instrument, not a new coding agent. Users: solo developers, students, maintainers, QA engineers and small teams. Primary task: protect a recorded behavior before editing; then understand the impact and retest it. Secondary task: identify source and runtime evidence for a bug and hand it to an agent.

## Core experience
1. `init`: detect supported project, configure dev URL and commands, show prerequisites and trust boundary.
2. `open`: launch local workbench and controlled Chromium session; choose Inspect, Record, or Replay. Do not instrument production.
3. Inspect a DOM element; show source location when supported, confidence, provenance and copy/open path. Record a workflow and its observed dependencies. Add an explicit expectation through the UI. Replay against test state; approve only after pass.
4. Change application code with any agent. `check`: compare current repo to protected baseline, explain risk and run selected workflows (or all when uncertain). List observed failures with evidence, not speculative broken features.
5. Export repair bundle; developer repairs code; rerun. If an intentional behavior change is accepted, create a new version with explicit approval and history.

## Mandatory supported v1
| Area | Included and limits |
|---|---|
| Frontend | React 18/19 compatibility as validated, Vite supported stable release, JS/TS JSX/TSX, Chromium; same-origin HTML elements, React rendered host elements; dev source instrumentation opt-in; generic website recording on approved local URL with source mapping unavailable where unsupported |
| Backend | Node 24 LTS, Express supported stable major; explicit dev-only SDK or preload; W3C context, HTTP request spans, optional application code annotations, SQLite fixture adapter and PostgreSQL supported instrumented query adapter; no automatic full call graph |
| Graph | UI source location, executed frontend file ranges when mappable, network route, correlated server spans and recognized DB operation/table if known, static local imports, evidence/provenance labels |
| Recording | Same-tab same-origin navigation, click, fill with safe inputs, select, check/uncheck, assertions; secret variables at replay; explicit assertions with bounded condition waits; known unsupported iframe, cross-origin auth, drag/drop, file upload and canvas interactions cannot pass |
| Verification | Versioned workflows, repeatable replay, Git changed files and conservative risk selection, protected baseline hashes, full fallback, HTML/JSON/agent repair export |
| Product | CLI, local visual workbench, dark/light mode, MCP read-oriented tools and safe check, GitHub Actions workflow template, versioned adapter interface, packaged npm CLI and offline core |

Out of scope for v1: automatic proof of every feature, automatic bug fixing, production monitoring, arbitrary desktop/mobile native apps, browser extension store publication, complete Next.js/Vue/Angular/Django support, network proxy interception of arbitrary traffic, cross-origin account automation, automatic cloud CI provisioning and mandatory LLM. Future adapters must be separate and advertised only after passing tests. No paid tiers required for local functionality.

## User stories and success
- FL-01: fresh user initializes and launches supported sample without manual code edits for basic recording; optional deep mapping follows explicit setup instructions.
- FL-07/08: inspect supported element, open or copy correct file/line, see missing provenance rather than fabricated results.
- FL-03: capture actual workflow, add at least one meaningful assertion, verify and explicitly protect it.
- FL-04: edit shared code; affected recorded features show explainable risk and actual replay verdict; unrecorded behavior stays unverified.
- FL-05: hand a reproducible, redacted repair bundle to any agent and rerun without baseline alteration.
- FL-06: local data stays local; UI accessible, efficient and polished. Full acceptance IDs in 18.

No claim of correctness beyond recorded, tested assertions. The graph's observed path is not a complete architecture diagram. Product name and npm handle provisional: check conflicts before publishing. Use FeatureLens as internal brand unless a documented name change is approved; if npm name unavailable use a scoped name with honest quickstart.
