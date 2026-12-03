---
id: DSP-201
title: Open and comment files without diff in review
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
ordinal: 117000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In a revision-pair review, allow opening files that have no diff so a reviewer can orient themselves or inspect related code outside changed files. Support placing review comments there as explicit non-diff comments.

This adds reviewer context. It must not inflate changed-line coverage metrics.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Reviewer can open repository files not present in the changed-file list from within review
- [ ] #2 Non-diff file view is clearly marked as contextual/non-changed code
- [ ] #3 Reviewer can create comments in non-diff files with stable file/line anchoring to the reviewed revision pair
- [ ] #4 Non-diff comments are kept separate from changed-line coverage/handled counters
- [ ] #5 Navigation between changed and non-changed files is fast and preserves reading position per opened file
- [ ] #6 Ask/Explain from selection works in non-diff files with correct subject/context labeling
- [ ] #7 Targeted tests verify storage/model behavior and one UI trial verifies practical reviewer flow
<!-- AC:END -->

