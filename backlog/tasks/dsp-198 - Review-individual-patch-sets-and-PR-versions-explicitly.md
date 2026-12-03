---
id: DSP-198
title: Review individual patch sets and PR versions explicitly
status: To Do
assignee: []
created_date: '2026-12-02 11:55'
updated_date: '2026-12-02 11:55'
labels:
  - review
  - integration
dependencies:
  - DSP-151
priority: high
ordinal: 114000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Extend external-review support so a person can choose exactly which Gerrit patch set (or GitHub PR version/head revision) is being reviewed, compare versions, and keep review state clearly bound to the selected version.

The key outcome is explicit version control: no silent switching, no accidental state carry-over to changed lines.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Gerrit reviews can open a specific patch set from URL and from a version picker in the review UI
- [ ] #2 GitHub PR reviews can open a specific head version/revision and switch explicitly between available versions
- [ ] #3 Version-to-version comparison is available (patch set vs patch set / PR revision vs PR revision) with clear source labels
- [ ] #4 Review state is bound to the exact reviewed version; changed lines in a newer version do not inherit approval/handled state
- [ ] #5 The UI makes current version, available newer version, and comparison target explicit at all times
- [ ] #6 Switching versions requires explicit user action and preserves history/audit trail of previous reviewed versions
- [ ] #7 Targeted tests cover identity binding and no-silent-switching behavior for both Gerrit and GitHub flows
<!-- AC:END -->

