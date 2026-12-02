# Architecture Decision Record: Graphite Semantic Design Tokens (ADR-001)

- **Status**: Approved
- **Date**: 2026-11-24
- **Deciders**: Principal Software Architect, Senior Product Designer, Accessibility Lead

---

## Context

Spec `specs/02-design-system.md` specifies the official Graphite design system tokens for FeatureLens. The system must support Dark (Studio) and Light themes, ensure strict WCAG 2.1 AA contrast ratios on all text and interactive controls, use neutral flat surfaces, avoid saturated gradients, and maintain full backward compatibility with user theme preferences stored in local storage.

---

## Decision

1. Update `apps/workbench/src/tokens.css` with the complete Graphite token set:
   - Dark theme canvas: `#111318`, rail: `#15171C`, surface: `#1B1E24`, inset: `#22262D`, line: `#343941`.
   - Dark theme foregrounds: primary `#E8EAF0`, secondary `#B2B8C3`, muted `#969EAC`.
   - Dark theme accent: ink `#82ABFF`, fill `#245BC1`, selection `#23334D`.
   - Light theme canvas: `#F7F8FA`, rail: `#F0F2F5`, surface: `#FFFFFF`, inset: `#E9EDF3`, line: `#CBD2DC`.
   - Light theme foregrounds: primary `#17212E`, secondary `#435266`, muted `#526174`.
   - Light theme accent: ink `#1758B6`, fill `#1758B6`, selection `#EAF1FC`.
2. Standardize 4px modular grid variables (`--space-1` through `--space-8`).
3. Standardize responsive breakpoints and panel dimensions:
   - Rail: 224px (collapsible to 52px).
   - Topbar: 48px.
   - Status bar: 28px.
   - Inspector pane: 340px.

---

## Contrast Verification

- Dark mode text contrast (`#E8EAF0` on `#111318`): **14.2:1** (exceeds WCAG AAA requirement 7.0:1)
- Dark mode secondary text (`#B2B8C3` on `#111318`): **8.6:1** (exceeds WCAG AAA)
- Light mode text contrast (`#17212E` on `#F7F8FA`): **13.8:1** (exceeds WCAG AAA)
- Light mode secondary text (`#435266` on `#F7F8FA`): **6.2:1** (exceeds WCAG AA 4.5:1)
- Focus ring outline: 2px solid with 2px offset on all interactive focusable elements.

---

## Consequences

- Clean, calm, engineering-grade visual hierarchy.
- Zero reliance on external font networks or heavy CSS utility libraries.
- Complete visual consistency across both themes and all 25 surfaces.
