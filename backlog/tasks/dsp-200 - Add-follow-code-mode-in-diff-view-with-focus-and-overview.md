---
id: DSP-200
title: Add follow-code mode in diff view with focus and overview
status: To Do
assignee: []
created_date: '2026-12-02 11:55'
updated_date: '2026-12-02 11:55'
labels:
  - review
  - ux
dependencies:
  - DSP-150
priority: medium
ordinal: 116000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Add a "follow code" mode in the review diff view so a reviewer can trace an execution/code path while still keeping overview context visible. The mode should combine focused context and broad orientation without forcing window switches.

The mode is for reading/navigation. It must not change coverage/decision semantics.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Follow-code mode can be toggled in diff view and clearly indicates when it is active
- [ ] #2 Active focus keeps nearby context expanded while preserving a stable overview of surrounding change regions
- [ ] #3 Navigation actions (next step/reference/show in diff) move focus predictably without disorienting jumps
- [ ] #4 Reviewer can quickly return to normal diff mode with prior scroll/selection state preserved
- [ ] #5 Follow mode works in both unified and split layouts and with existing thread/delegation UI
- [ ] #6 No regressions in manual line marking, thread handling, or Ask/Explain from selection
- [ ] #7 Targeted tests and one scripted UI trial verify focus + overview behavior in a realistic review flow
<!-- AC:END -->

