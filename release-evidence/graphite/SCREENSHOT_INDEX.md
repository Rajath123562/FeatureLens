# Graphite Screenshot Index (Spec 09)

Every screenshot below was captured dynamically by headless Chromium against a live `LocalServer` + SQLite backend after the final production build (`npm run build`). Zero static mockups or generated reference assets are included.

## Primary Graphite Surface Captures (`release-evidence/graphite/ui/after/`)

| File | Viewport | Theme | Captured Logical Page | Source Spec / Test |
|---|---|---|---|---|
| `p01_overview_1440x900_light.png` | 1440x900 | Light | P01 Workspace Overview | `tests/e2e/graphite-surfaces.test.ts` |
| `p02_features_1440x900_light.png` | 1440x900 | Light | P02 Features & Explorer | `tests/e2e/graphite-surfaces.test.ts` |
| `p03_graph_1440x900_light.png` | 1440x900 | Light | P03 Living Architecture Graph | `tests/e2e/graphite-surfaces.test.ts` |
| `p04_inspector_1440x900_light.png` | 1440x900 | Light | P04 Live Inspector | `tests/e2e/graphite-surfaces.test.ts` |
| `p05_click_to_code_1440x900_light.png` | 1440x900 | Light | P05 Click-to-Code Mapping | `tests/e2e/graphite-surfaces.test.ts` |
| `p06_radar_1440x900_light.png` | 1440x900 | Light | P06 Change Impact Radar | `tests/e2e/graphite-surfaces.test.ts` |
| `p17_release_1440x900_light.png` | 1440x900 | Light | P17 Release Intelligence | `tests/e2e/graphite-surfaces.test.ts` |
| `p18_settings_1440x900_light.png` | 1440x900 | Light | P18 Settings & Trust | `tests/e2e/graphite-surfaces.test.ts` |
| `mobile_390x844_dark.png` | 390x844 | Dark | Responsive Mobile Reflow (Dark) | `tests/e2e/graphite-surfaces.test.ts` |
| `graphite_workspace_1440x900_light.png` | 1440x900 | Light | Graphite G-15 Gate Verification | `tests/integration/graphite-gates.test.ts` |

## Responsive, Theme, Focus & Zoom Matrix (`release-evidence/ui/after/`)

- Desktop `1440x900` Light & Dark: `workspace_1440x900_{light,dark}.png`, `features_1440x900_light.png`, `feature_map_1440x900_{light,dark}.png`, `changes_1440x900_{light,dark}.png`, `runs_1440x900_{light,dark}.png`, `settings_1440x900_{light,dark}.png`
- Tablet `1024x768`: `feature_map_1024x768_{light,dark}.png`
- Mobile `390x844`: `mobile_390x844_{light,dark}.png`
- Ultra-Narrow `320x640`: `narrow_320x640_light.png`
- Accessibility Focus & Zoom: `keyboard_focus_1440x900.png`, `zoom_200pct_1440x900.png` (`deviceScaleFactor: 2`)
