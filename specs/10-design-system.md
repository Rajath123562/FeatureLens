# 10 | Product design: a precise engineering workbench

## Design intent
FeatureLens should feel like a mature developer instrument, not a generic SaaS dashboard. Its personality is calm, exact, restrained, efficient. The distinctive moment is a live feature thread: an interaction connected to source, request and server evidence; selecting a node reveals the actual observation. Use visual density and legible hierarchy rather than decorative marketing. Reference the interaction principles of a browser DevTools network inspector, a Git diff viewer and a code editor: do not copy their trademarks, assets or entire layouts. Every visible control must do something real. No default demo data in a real workspace.

## Foundations
Use CSS custom properties for semantic colors; initial palette below may be adjusted only after contrast and visual review. Light: canvas #F7F8FA, surface #FFFFFF, inset #F0F2F5, text #17212E, muted #526174, line #D9DFE7, accent #1758B6, accent tint #EAF1FC. Dark: canvas #11161D, surface #171E27, inset #202933, text #E8EDF4, muted #A6B2C3, line #343E4B, accent #81ADFF, accent tint #243A59. Semantic success #176B48 light / #7DD4A6 dark, fail #B42332 / #FF9DA7, warning #855B0A / #F5C978, unknown muted. Test actual foreground/background combinations including hover/disabled/focus; adjust failing colors. Status uses text + icon, never color alone. Avoid saturated accent outside selection, primary action and graph's focus path. One meaningful visual per screen.

Typography: system UI stack (Segoe UI, -apple-system, BlinkMacSystemFont, system-ui, sans-serif), code `ui-monospace, SFMono-Regular, Consolas, monospace`; no network fonts. 12px metadata, 13–14px controls/body, 16px section, 22px page title, 28px maximum onboarding title; 1.45 body line height; tabular numerals for duration; sentence case, 400–600 weights. Avoid tiny gray captions, random all-caps, overly large hero heading. Spacing base 4px, component padding 8/12/16, section gaps 20/24/32. Borders 1px, radius 4–8, no pill buttons (small status pills only if useful), elevation only for menus/dialogs. Icons consistent 16/20px with accessible name. Minimum hit area 32px compact controls, 44px mobile where possible, WCAG AA target-size minimum or compliant spacing. Focus ring 2px, offset 2, visible in both themes; never clipped by panes.

## Shell and layout
At 1440×900, full viewport app with 48px top bar (wordmark, project, trust state, active session, theme/help), 224px left rail, main area flexible, 320px contextual inspector; 28px bottom connection/status strip. Use CSS grid with resizable panes; main min width 420px desktop. Left rail sections: Workspace, Features, Changes, Runs, Settings. Compact project selector only if real multi-project switching exists; otherwise show name and config link. Breadcrumb and page title near top of main. One primary action per view. Right inspector collapsible, keyboard-operable resize, restores width; 1120px collapse optional inspector, 768px rail drawer and inspector bottom drawer; at 360px show usable list representation instead of squeezed graph. No whole-page horizontal overflow; graph/code/table may scroll inside named region. Persist theme and pane widths; support OS theme. At narrow sizes protect actions and cancel remain available.

## Required screens (use real backend data and all states)
| Screen | Content and main actions |
|---|---|
| Onboarding | 3 steps Detect → Trust/setup → Record first feature. Show detected stack, unsupported mode, prerequisites, exact command preview and dev-only safety warning. Attach vs managed choice, browser install command, optional mapping setup. Primary `Open browser`. No sign-up. |
| Workspace | Project name, live connection, last run with timestamp, compact counts (protected, drafts, failures) only if computed; recent feature list and changes; first use empty state with a single Record action. No decorative cards. |
| Features | Search/filter status; accessible table name, baseline version, last observed run, assertion count, mapping coverage, updated. Row opens feature detail. Archive only explicit and reviewed. |
| Feature detail | Header with feature name, status and baseline; tabs `Workflow`, `Map`, `History`. Workflow timeline with expected/actual; Map with centered trace and provenance filter; history with approved version diff. Right inspector details selected node/step; primary `Check feature`. |
| Inspect/record overlay | Compact dock at viewport edge; Inspect, Record, Pause, Stop, Cancel; step count and safety state; drag reposition within viewport, keyboard accessible. No app input interception in normal mode. On inspect highlight element with single thin blue outline; source panel shows exact/ancestor/unknown + copy. Recording panel shows ordered steps, Add expectation, redacted values and unsupported events. |
| Draft editor | Name, fixture, action list, selected step inspector, assertion builder with plain-language preview, edit/delete/reorder controls, secret variable references. Validate then Protect; reasons shown for disabled. Confirm protection with baseline summary. |
| Changes | Base/head, changed files, affected workflows list, risk reason chain, coverage warning, selected vs all toggle; `Run checks`. Explicit `No known impact` and `Not recorded` caveat. Integrity diff banner when applicable. |
| Run detail | Real job status, scope, step-based progress, cancel, results table, expandable failure evidence and timestamps, comparison with baseline, `Export repair instructions`, `Recheck`. Show NOT_RUN separate from PASS, report selected vs all. |
| History | filter by run mode/status/feature, timestamps, duration; view archived baseline and report if retained; missing evidence explained. |
| Settings | target/trust, adapters, privacy (screenshots off by default), retention, storage usage, appearance, environment doctor, purge confirmation, docs/support. No pretend account/billing features. |

## Signature layout wireframes (not screenshots)
```
┌ FeatureLens / shop                  Local · Connected     Theme ┐
│ Features       Checkout / v2                        Check feature │
│  Workspace     Workflow   Map   History                         │
│  Features      ┌────────── execution thread ─────────┐ Inspector │
│  Changes       │  Click: Place order                 │ Source    │
│  Runs          │     ↓ observed in step 3            │ file:line │
│  Settings      │  CheckoutButton.tsx ── POST /orders │ Trace ID  │
│                │                          ↓          │ Evidence  │
│                │                      orders route   │ Open/copy │
│                │                          ↓          │           │
│                │                     SQLite INSERT   │           │
│                └─────────────────────────────────────┘           │
│ Connected · Recorded at 10:32 · Partial backend mapping           │
└─────────────────────────────────────────────────────────────────┘
```
Graph nodes have type glyph, 1–2-line label, observed/annotated/inferred marker; observed edges solid, inferred dashed, unknown clearly labeled; focus route highlighted in blue, others muted. Zoom controls, fit, keyboard navigation, reduced motion, accessible equivalent hierarchical list with same data and actions. Do not animate graph endlessly. For dense graphs group by step/service and cap visible nodes; allow expand; list accessible without graph. No fake file paths or trace when unknown.

## Component/state requirements
Build buttons, icon buttons, inputs, selects, dialogs, tabs, tooltip/popover, table, banner, badge, code snippet, step list, skeleton and error panel once. Loading skeleton preserves layout; actual async status; disable duplicate submits; focus restore, Escape, clear errors and retry where safe. Empty state includes contextual next step, not illustration. Error state explains failure and what to do; never expose stack/secret by default. Offline (app stopped but local service live), reconnect, partial instrumentation, unsupported framework, missing browser, blocked trust, invalid config, draft unsaved, integrity failure, cancelled, large graph, missing evidence all must be designed/tested. Avoid indefinite spinner and fake toast. Confirmation required for purge, baseline approval, trust and potentially side-effecting actions. Use native semantic headings, regions, tables, labels and live announcements for job changes.

## Motion and accessibility
Motion 100–180ms opacity/transform for panels and state change only, up to 220ms for drawer; no bounce, parallax, pulsing status, animated gradients or counting numbers. Honor `prefers-reduced-motion`; graph layout stable while selecting. Meet WCAG 2.2 AA applicable requirements, keyboard-only complete happy path, visible focus, no focus trap except modal with proper return, screen reader labels, contrast 4.5:1 normal text/3:1 large text and meaningful nontext, 200% zoom, reflow at 320 CSS px for all primary tasks. Automated axe plus manual screen-reader/keyboard checks; graph list alternative. Test Windows with keyboard and Narrator or available screen reader, document actual environment. Never claim formal accessibility certification.

## Anti-slop prohibitions
No violet/blue gradients, neon borders, glass blur, glossy blob illustrations, huge radius, excessive badges, giant empty padding, generic bento dashboard, emoji labels, decorative icon tiles, fake usage metrics, canned copy like 'unlock the power', stock hero imagery, useless animated charts, shadows on every panel, random capitalization or invented customer testimonials. No generic Tailwind/shadcn starter look: primitives can be used, but tokens, hierarchy and layout must be product-specific. No ornamental logo animation. Brand mark simple single-color path/connection glyph optional; wordmark sufficient. All screenshots from actual running app. Marketing/docs demo should show actual observed flow and verified regression, not generated product renders.

## Visual proof
Follow 11 for upstream Unslop activation, redline audit and screenshot matrix. Review full screenshot plus cropped overlay, graph, tables and dialogs at desktop, tablet, phone, light/dark; compare before/after without weakening functions. Store actual artifact paths and issue list. Final reviewer must check visual polish, alignment, clipping, contrast, keyboard and responsive behavior. No placeholder screens or nonfunctional actions. Score rubric in 11 and release gate FL-27.
