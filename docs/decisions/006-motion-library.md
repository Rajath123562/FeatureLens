# ADR 006 — Pin `motion` (`14.14.0`, MIT) for Workbench Motion & Transitions

- **Status:** Accepted
- **Date:** 2026-11-26
- **Decision:** Add `motion@14.14.0` (MIT license, exact pinned version) to `@featurelens/workbench`.
- **Rationale:**
  1. React 18 compatible, MIT-licensed, zero external cloud/telemetry dependencies.
  2. `LazyMotion` + `domAnimation` + `m` components keep bundle impact minimal while enabling `AnimatePresence` exit transitions (Command Palette, Inspector Drawer, Toasts) and shared-element `layoutId` indicators.
  3. `<MotionConfig reducedMotion="user">` enforces OS `prefers-reduced-motion` compliance automatically for WCAG 2.2 AA (`G-16`).
- **Constraints:** Only restrained, non-decorative transitions (`120ms–180ms`) are permitted; no glowing cards, parallax, or marketing animations (`specs/11-unslop.md`).
