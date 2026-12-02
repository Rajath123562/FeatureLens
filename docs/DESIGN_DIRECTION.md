# FeatureLens Design Direction

Approved product design specification following `specs/10-design-system.md` and `specs/11-unslop.md`.

## The Five Direction Pillars

1. **Product**: A precision local feature verification instrument and execution path mapper for developers building web applications with React, Vite, Node, and Express.
2. **Character**: Calm, exact, restrained, efficient. Feels like an engineered developer workbench (analogous to a high-end oscillograph, network profiler, or git diff viewer), completely free from marketing SaaS fluff.
3. **World**: Precision instrumentation and developer toolkits. Graphite neutrals, crisp hairlines, tabular monospace numerals, and legible hierarchy.
4. **Moments**:
   - **The Live Execution Thread**: Visual connection linking DOM interaction -> React source line -> Network request -> Express route -> Database query with explicit provenance markers.
   - **The Assertion Timeline**: Clear visual diff between recorded expectation and observed runtime evidence.
5. **Signature**: The interactive feature thread connection line with explicit provenance glyphs (`OBSERVED`, `ANNOTATED`, `INFERRED`, `UNKNOWN`).

---

## Foundations & Semantic Tokens

### Color Palette

- **Light Theme**:
  - Canvas: `#F7F8FA`
  - Surface: `#FFFFFF`
  - Inset: `#F0F2F5`
  - Text Primary: `#17212E`
  - Text Muted: `#526174`
  - Borders/Hairlines: `#D9DFE7`
  - Accent: `#1758B6` (contrast >= 4.5:1 against surface)
  - Accent Tint: `#EAF1FC`
  - Semantic Pass: `#176B48`
  - Semantic Fail: `#B42332`
  - Semantic Warning: `#855B0A`
  - Semantic Unknown: `#526174`
- **Dark Theme**:
  - Canvas: `#11161D`
  - Surface: `#171E27`
  - Inset: `#202933`
  - Text Primary: `#E8EDF4`
  - Text Muted: `#A6B2C3`
  - Borders/Hairlines: `#343E4B`
  - Accent: `#81ADFF`
  - Accent Tint: `#243A59`
  - Semantic Pass: `#7DD4A6`
  - Semantic Fail: `#FF9DA7`
  - Semantic Warning: `#F5C978`
  - Semantic Unknown: `#A6B2C3`

### Typography

- Primary UI: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`
- Monospace / Metadata / Code / Numerals: `ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", Menlo, monospace`
- Hierarchy:
  - 12px: metadata, provenance tags, duration
  - 13-14px: body text, inputs, controls, table cells
  - 16px: section headers, pane titles
  - 20-22px: view titles
  - 28px: maximum headline on onboarding
- All numbers formatted with `font-variant-numeric: tabular-nums`

### Layout & Spacing

- 4px grid system: 4, 8, 12, 16, 20, 24, 32px
- Top bar: 48px height
- Left rail: 224px fixed width (collapsible on mobile)
- Contextual inspector: 320px right pane (collapsible)
- Status footer: 28px
- Responsive reflow supported down to 320px
- Keyboard focus ring: 2px solid accent, 2px offset

### Anti-Slop Non-Negotiables

- Zero purple/violet gradients, glows, or animated neon borders.
- Zero emojis as interface icons or section labels.
- Zero generic SaaS bento-box decorative widgets or fake "10x productivity" counters.
- All controls correspond to real local API functionality.
