---
id: DSP-233
title: Release the latest main after v1.1.0
status: In Progress
assignee: []
created_date: '2026-12-11 00:00'
labels:
  - release
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Niclas requested a release of the latest main after v1.1.0. Prepare matching version metadata and release notes, trigger the existing package-and-publish workflow, and report its observed outcome. Do not change product behavior or treat outstanding manual trials as accepted.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Version metadata and release notes match the release tag.
- [ ] #2 The release uses the latest main plus release preparation.
- [ ] #3 Packaging, staging, checksums and publication are checked, with limitations reported.
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-11: In Progress. Starting from main at 3d1e4b74c03b1e3592a370375cea0cb6367a15f5, eight commits after v1.1.0. Current focus: prepare the next version and notes, then trigger and inspect the existing release workflow. The current tagged workflow publishes Linux x64 only.
<!-- SECTION:NOTES:END -->
