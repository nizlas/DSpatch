---
id: DSP-232
title: Add nested Peek windows for symbol inspection in review walks
status: To Do
assignee: []
created_date: '2026-12-03 10:45'
updated_date: '2026-12-03 10:45'
labels:
  - review
  - ux
  - architecture
dependencies:
  - DSP-150
priority: medium
ordinal: 118000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Add Peek windows in review and walk code panes so a reviewer can inspect called symbols (and related definitions) without leaving DSpatch or losing walk context.

Each Peek opens in its own popup window and can open deeper Peek levels (nested exploration). The popup should show focused code and agent explanation. Discussion should stay in the existing review discussion flow to avoid split conversation history.

Language support should be capability-based: use deterministic symbol resolution first (editor/LSP or local index where available), then fall back to a background agent that returns candidates with confidence and rationale when direct resolution is missing or ambiguous.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Right-click on callable symbols in review/walk panes offers `Peek definition` and opens a new popup window
- [ ] #2 Every Peek action opens a new unique Peek popup; opening another symbol never replaces an existing Peek window
- [ ] #3 Peek popup includes focused code and agent explanation for the selected symbol
- [ ] #4 Peek popup supports further nested Peek actions (multi-level depth) with stable backtracking by simply closing windows
- [ ] #5 If the symbol appears in an existing walk, the popup clearly indicates matching walk/step context; if not, it clearly says so
- [ ] #6 Discussion interaction from Peek uses the existing review discussion thread/history, not a separate chat silo
- [ ] #7 Ambiguous runtime dispatch/polymorphism shows a candidate selector and marks the walk-referenced target when known
- [ ] #8 Deterministic resolution is always attempted first; agent fallback runs only when deterministic resolution is unavailable or inconclusive
- [ ] #9 Agent fallback returns candidate locations with confidence and rationale, and UI exposes this uncertainty clearly
- [ ] #10 Capability behavior is explicit per environment: plugin/editor capabilities when available, standalone fallback otherwise
- [ ] #11 MVP language scope explicitly covers Python, C++ and C first; Rust/Bash and others follow through the same capability chain
- [ ] #12 Add targeted tests for popup lifecycle, nested Peek behavior, deterministic-first resolution, and agent fallback selection paths
<!-- AC:END -->

## Proposed implementation phases

1. **Phase 1 (MVP UX + deterministic path)**
   - Add Peek popup window lifecycle and right-click entrypoint
   - Render symbol code + agent explanation in popup
   - Wire deterministic definition lookup first
   - Reuse existing review discussion context for Ask/Explain from Peek

2. **Phase 2 (ambiguity and deep navigation)**
   - Add candidate selector for polymorphic/ambiguous targets
   - Mark walk-referenced target when known
   - Support nested Peek with independent popup windows

3. **Phase 3 (fallback and language expansion)**
   - Add background-agent fallback for unresolved/uncertain cases
   - Show confidence/rationale and explicit uncertainty UX
   - Extend capability adapters and tests for broader language coverage
