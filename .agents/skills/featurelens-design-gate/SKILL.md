---
name: featurelens-design-gate
description: Enforce FeatureLens's professional developer-workbench design, actual Unslop activation, functional visual QA, accessibility, and screenshot release evidence for every UI change.
---
# FeatureLens design gate

Read `specs/10-design-system.md` and `specs/11-unslop.md`. Install and activate upstream `heydamir/unslop` as instructed in 11. This wrapper is original project-specific guidance, not the upstream skill and not proof it is installed. Credit upstream author Damir Sokolovsky (https://github.com/heydamir/unslop, CC BY 4.0) when using that skill.

- Start from a real developer task and a real data state. Use quiet chrome and make the evidence thread the focus.
- Design desktop and narrow/keyboard layouts together. Use semantic tokens, consistent type and spacing, accessible primitives and restrained motion. Avoid gradients, glass, glows, excessive pills, generic decorative dashboard cards, fake metrics and dummy controls.
- Before shipping a screen, run it with actual fixture data, inspect the screenshots, list issues with locations, apply upstream skill and project design passes, then rerun functional and accessibility checks. Do not replace the product with a demo or remove functionality for visual cleanliness.
- Save actual before/after evidence and review notes; follow the matrix/rubric in 11. Report unverified if upstream skill, visual inspection or a required test is unavailable. Never invoke paid imagery or execute unreviewed external scripts.
