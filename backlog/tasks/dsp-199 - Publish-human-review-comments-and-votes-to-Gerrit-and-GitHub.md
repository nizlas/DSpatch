---
id: DSP-199
title: Publish human review comments and decisions to Gerrit and GitHub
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
ordinal: 115000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Enable a reviewer to write their own comments in DSpatch's diff/review UI and publish them back to the source platform (Gerrit or GitHub), including top-level review message and platform-native review decision inputs where available.

This is explicitly human publishing. Agent-generated findings remain review material and are not auto-published as human comments.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A reviewer can create, edit, and remove draft human comments on code locations in DSpatch before publish
- [ ] #2 Publish sends comments to Gerrit/GitHub at correct file/line/range positions for the reviewed version
- [ ] #3 A review summary message can be published together with inline comments
- [ ] #4 Platform-specific decision controls (for example Gerrit vote labels / GitHub review event) are supported where available and clearly separated from comments
- [ ] #5 Publish reports partial and full failures clearly; no silent drops; retries are possible without duplicating already published comments
- [ ] #6 Secrets/tokens are never written to chat, review records, workspace files, or logs
- [ ] #7 Targeted tests and simulated integration trials cover success, auth failure, permission failure, stale-position failure, and retry behavior
<!-- AC:END -->

