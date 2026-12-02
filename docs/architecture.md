# Architecture & Design Tokens

Overview of the FeatureLens architecture and design system.

## Layered System Architecture

```
+-------------------------------------------------------------+
|                      FeatureLens CLI                        |
+-------------------------------------------------------------+
       |                                              |
       v                                              v
+-----------------------+                    +----------------+
|  Local Loopback HTTP  | <--- SSE Stream ---|  Workbench UI  |
|  & Collector Server   |                    | (React / Vite) |
+-----------------------+                    +----------------+
       |
       +---> Storage Engine (SQLite WAL / ArtifactStore)
       |
       +---> Recorder & Replay Engine (Playwright Chromium)
       |
       +---> Git Impact & AST Graph Engine
       |
       +---> Model Context Protocol (MCP stdio Server)
```

## Design Tokens & Theme Foundations

Follows `specs/10-design-system.md` and upstream `heydamir/unslop`:

- **Palette**: Neutral graphite canvas, surface, and inset containers with high-contrast text and crisp hairlines.
- **Accents**: Accessible blue (`#1758B6` light / `#81ADFF` dark) meeting WCAG AA contrast (>= 4.5:1).
- **Semantics**: Green for Pass, Red for Fail, Amber for Warning, Muted for Unknown.
- **Typography**: Monospace numerals (`tabular-nums`) for timings, hashes, and coordinates; clean system sans for labels.
- **Anti-Slop**: Zero violet gradients, zero glowing borders, zero emojis as interface icons, zero decorative cards.
