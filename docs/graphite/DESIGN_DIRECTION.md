# FeatureLens Graphite — Approved Design Direction (D01)

## 1. Product Identity & Character

- **Product**: Local developer workbench that maps, compares, and protects real software behavior for human developers and coding-agent users.
- **Character**: Exact, quiet, instrument-like.
- **World**: Engineering instruments, source inspection, trace timelines; neutral graphite and restrained blue selection.
- **Moments**:
  1. Selected evidence-backed execution path in the application graph.
  2. Paired baseline/current behavior diff with the first failed assertion highlighted.
  - Exactly one primary moment per view.
- **Signature**: Thin evidence thread — solid observed, dashed static, labeled unknown/stale — connecting feature, source, assertion, and artifact.

---

## 2. Palette & Semantic Surfaces

### Dark Theme (Default Studio Mode)

- **Canvas**: `#111318` (deep matte graphite)
- **Rail / Sidebar**: `#15171C` (structural navigation pane)
- **Surface**: `#1B1E24` (primary container & card surface)
- **Inset / Well**: `#22262D` (sunken detail blocks, code viewports)
- **Line / Border**: `#343941` (crisp subtle structural boundary)
- **Primary Text**: `#E8EAF0` (clean high-legibility foreground)
- **Secondary Text**: `#B2B8C3` (structural labels and descriptions)
- **Muted Text**: `#969EAC` (metadata, timestamps, hints)
- **Accent Ink / Fill**: `#82ABFF` ink, `#245BC1` fill
- **Selection**: `#23334D` (restrained blue row and item highlight)
- **Status Semantic**:
  - Success: `#79D3A2` ink, `#132E22` bg
  - Error: `#FF9DA7` ink, `#3B1B20` bg
  - Warning: `#F5C978` ink, `#382C13` bg
  - Unknown / Stale: `#969EAC` ink, `#1F2732` bg

### Light Theme

- **Canvas**: `#F7F8FA`
- **Rail / Sidebar**: `#F0F2F5`
- **Surface**: `#FFFFFF`
- **Inset / Well**: `#E9EDF3`
- **Line / Border**: `#CBD2DC`
- **Primary Text**: `#17212E`
- **Secondary Text**: `#435266`
- **Muted Text**: `#526174`
- **Accent Ink / Fill**: `#1758B6` ink, `#1758B6` fill
- **Selection**: `#EAF1FC`
- **Status Semantic**:
  - Success: `#176B48` ink, `#E8F5E9` bg
  - Error: `#B42332` ink, `#FFEBEE` bg
  - Warning: `#855B0A` ink, `#FFF8E1` bg
  - Unknown / Stale: `#526174` ink, `#ECEFF1` bg

---

## 3. Typography & Spacing Hierarchy

- **Font Stack**: System UI (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`) with fallback to Consolas / SFMono for code and tabular figures. Zero runtime external CDN fonts.
- **Sizes**:
  - Body: 14px / 20px
  - Labels: 13px / 18px
  - Metadata: 12px / 16px
  - Section Headings: 16px / 24px
  - Page Titles: 24px / 32px
  - Code: 13px / 20px
- **Grid Steps**: 4px, 8px, 12px, 16px, 20px, 24px, 32px.
- **Radii**: 4px (inputs, badges), 6px (buttons, small panels), 8px (drawers, dialogs).

---

## 4. Prohibited Visual Anti-Patterns

- ❌ No version pills or marketing badges ("v5.0", "Ultimate", "Pro Tier").
- ❌ No greetings or fake personal avatars ("Welcome back, Rajath!").
- ❌ No decorative multi-stop gradients, neon glowing borders, or blur glassmorphism.
- ❌ No fake cards or made-up statistics (Acme Store, simulated percentages).
- ❌ No hover-only controls or clickable unsemantic `<div>` tags.
