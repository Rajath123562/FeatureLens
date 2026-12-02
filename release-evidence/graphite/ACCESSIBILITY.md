# Accessibility Audit Report (FL-26, U-25, G-14)

## Automated Checks (`tests/a11y/workbench-a11y.test.ts` & `tests/e2e/workbench-ui.test.ts`)
- **Semantic Landmarks**: Verified exactly 1 `<header>`, 1 `<nav>`, 1 `<main>`, 1 `<aside>`, and 1 `<footer>` on desktop (`1440x900`).
- **Accessible Names & Hit Targets**: Every visible `<button>` carries non-empty text or `aria-label` and meets `>= 24px` height (`tokens.css`: `button { min-height: 24px; }`).
- **Keyboard Operability**:
  - `Ctrl+K` / `Cmd+K` opens `[role="dialog"][aria-label="Command Palette"]`.
  - `ArrowDown` / `ArrowUp` / `Enter` navigates results cleanly; `Escape` closes and restores focus to the triggering element (`aria-label="Quick Search"`).
  - Vertical inspector resizer `[role="separator"][aria-label="Resize Inspector"]` responds to `ArrowLeft`, `ArrowRight`, `Home`, and `End`.
- **Visible Focus & Reduced Motion**: `tokens.css` defines `:focus-visible` `2px solid var(--focus-ring)` outline (`#1758b6` light / `#82abff` dark) and `@media (prefers-reduced-motion: reduce)`.
- **Reflow (WCAG 1.4.10)**: Verified `document.documentElement.scrollWidth <= window.innerWidth` across `1440x900`, `1024x768`, `390x844`, and `320x640` with zero clipped content after the responsive inspector drawer fix.
