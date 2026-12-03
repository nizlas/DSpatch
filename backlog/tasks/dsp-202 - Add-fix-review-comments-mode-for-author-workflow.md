---
id: DSP-202
title: Add fix review comments mode for author workflow
status: To Do
assignee: []
created_date: '2026-12-02 11:55'
updated_date: '2026-12-02 11:55'
labels:
  - review
  - integration
  - workflow
dependencies:
  - DSP-150
  - DSP-199
priority: medium
ordinal: 118000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Add a dedicated "fix review comments" mode for authors: pull in review feedback, work through it systematically, and support large-stack updates with minimal friction (including stack-aware sequencing and rebase-oriented guidance where needed).

This is the "other side" of review: from received comments to prepared update.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A reviewer/author can enter fix-comments mode from an existing review/change and see actionable items grouped by status and location
- [ ] #2 Each item supports explicit state transitions (todo/in progress/resolved/wontfix or equivalent) with rationale capture
- [ ] #3 Navigation focuses the exact code location and related context quickly, with keyboard-friendly next/previous unresolved item flow
- [ ] #4 Stack-aware flow supports large multi-commit/patch-set updates with clear "what belongs where" guidance
- [ ] #5 Preparing updates does not publish automatically; publish/review-submit remains explicit and auditable
- [ ] #6 Integration with external platforms preserves thread identity and resolution semantics when synced/published
- [ ] #7 Targeted tests and one end-to-end scripted scenario verify a realistic "receive comments -> fix -> prepare update" flow
<!-- AC:END -->

