---
id: DSP-197
title: Search with Ctrl+F in the review diff view
status: To Do
assignee: []
created_date: '2026-12-02 11:55'
updated_date: '2026-12-02 11:55'
labels:
  - review
  - ux
  - desktop
dependencies:
  - DSP-150
priority: medium
ordinal: 113000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the review diff window, Ctrl+F should open an in-view search that works like reviewers expect from code tools: fast find, next/previous navigation, visible match count, and stable focus.

The scope is review UX only. It must not change review status semantics, delegation semantics, or any persisted review decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Ctrl+F opens search in the review diff window and focuses the search input without stealing state from ongoing review actions
- [ ] #2 Search matches across visible diff text in both split and unified layouts, with case-sensitive and case-insensitive modes
- [ ] #3 Next/previous navigation works from keyboard and buttons, wraps predictably, and keeps the selected match in view
- [ ] #4 Match count is shown as `current/total` and updates as query/layout/file changes
- [ ] #5 Esc closes search UI and restores prior keyboard flow; Enter/Shift+Enter navigate next/previous
- [ ] #6 No regression in selection-based Ask/Explain flows, line marking, thread navigation, and delegated-review controls
- [ ] #7 Targeted automated tests cover query parsing/navigation behavior and one scripted window trial verifies keyboard flow in real UI
<!-- AC:END -->

