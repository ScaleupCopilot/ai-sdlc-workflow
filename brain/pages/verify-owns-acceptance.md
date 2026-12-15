---
id: verify-owns-acceptance
title: "Verification, not review, judges whether a PR meets its issue's acceptance criteria"
category: decision
status: active
tags: [agents, verify]
created: "2026-12-15T10:13:54"
updated: "2026-12-15T10:13:54"
---

<!-- compiled_truth -->
## Decision
A dedicated **Ticket Verification Agent** checks the PR against the acceptance-criteria checkboxes of its linked issue (`Closes #N`), in the format the `build-ticket` skill writes. **Review no longer judges whether the issue is satisfied.**

## How it behaves
- Triggered by `agent:verify`, by a PR opened ready for review, or by `ready_for_review` (same-repo branches only). Agent PRs open as drafts, so verify runs after review marks the PR ready, and sees the final state.
- **Incremental**: it checks only unticked criteria, plus ticked ones with an open gap.
- It ticks met criteria (only `[ ]`→`[x]`, never unticks). It opens **one resolvable review thread per unmet criterion**, written so the next `agent:implement` run can fix it from the thread alone. It keeps **one verification comment per PR** on the issue and sets/removes `agent-verified` on both the PR and the issue.
- Never pushes code and never starts a fix run. If the branch moves mid-run, the results are discarded.
- With no criteria section it infers criteria, but never ticks or sets `agent-verified`.

## Why
Review mixed code quality with "did we build the right thing". Splitting them gives a stable, per-criterion ledger and a loop that fixes gaps via review threads.

## Related
[[label-driven-pipeline]]. The parsers live in `agents/shared/acceptance-criteria.ts` and `verify-comments.ts`.


## Timeline

- time: 2026-12-15T10:13:54
  kind: decision
  summary: "Created this page: Verification, not review, judges whether a PR meets its issue's acceptance criteria"
  source: "docs/SETUP.md; git log c5f22e8..75156b5"
  affects: [verify-owns-acceptance]

- time: 2026-12-15T10:13:54
  kind: decision
  summary: captured from project history at bootstrap
  source: "docs/SETUP.md; git log c5f22e8..75156b5"
  affects: [verify-owns-acceptance]
