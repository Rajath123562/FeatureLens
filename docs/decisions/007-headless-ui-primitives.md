# ADR 007 — Headless Accessible UI Primitives for Graphite Workbench

- **Status:** Accepted
- **Date:** 2026-12-01
- **Decision:** Adopt pinned, MIT-licensed open-source UI libraries styled exclusively through `apps/workbench/src/tokens.css` variables (zero raw hex colors in `.tsx`):
  - `@xyflow/react@13.0.3` (interactive P03 Living Architecture Graph with MiniMap, Controls, Background, search-to-focus, and keyboard node traversal)
  - `cmdk@1.1.1` (fuzzy P22 Ctrl+K Command Palette with ARIA listbox semantics)
  - `@radix-ui/react-dialog@1.3.1`, `@radix-ui/react-tabs@1.2.1`, `@radix-ui/react-tooltip@1.4.1`, `@radix-ui/react-dropdown-menu@2.2.1` (WCAG 2.2 AA focus trapping, Escape handling, and keyboard tab/menu support)
  - `react-resizable-panels@2.1.9` (accessible split workspaces)
  - `@tanstack/react-table@8.21.3` (high-density tabular-nums tables for P02, P11, P12, P17)
  - `react-diff-viewer-continued@4.4.0` (split/inline diffs for P07 Diff and P14 Repair Arena)
- **Rationale:** Eliminate hand-rolled accessibility/overlay/graph/diff logic while preserving 100% Graphite monochrome design rules, local-first zero-telemetry operation, and React 18 compatibility.
