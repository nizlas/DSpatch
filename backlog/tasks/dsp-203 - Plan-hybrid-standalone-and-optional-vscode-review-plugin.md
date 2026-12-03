---
id: DSP-203
title: Plan hybrid standalone and optional VS Code review plugin
status: To Do
assignee: []
created_date: '2026-12-03 10:00'
updated_date: '2026-12-03 10:00'
labels:
  - review
  - architecture
dependencies: []
priority: medium
ordinal: 117000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Define a concrete hybrid model where DSpatch keeps full standalone capability, and a VS Code plugin can be used as an optional review surface.

The plan must keep standalone as the primary mode and avoid editor lock-in. Plugin mode should focus on review ergonomics and adoption, not duplicate the whole product.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Document the architecture boundary: standalone state ownership vs plugin bridge responsibilities
- [ ] #2 Define supported plugin user flows: open/sync review, ask/explain from selection, publish comments/decisions
- [ ] #3 Specify compatibility rules so Cursor/Claude and non-VS-Code workflows remain first-class
- [ ] #4 Define transport/auth/security expectations for Gerrit/GitHub operations initiated from plugin mode
- [ ] #5 Define fallback behavior when plugin integration is unavailable or disconnected
- [ ] #6 Add a phased rollout plan with clear scope for v1 (minimal useful integration) and later expansions
- [ ] #7 Identify verification strategy for parity and regression safety between standalone and plugin-assisted review flows
<!-- AC:END -->

