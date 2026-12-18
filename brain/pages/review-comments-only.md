---
id: review-comments-only
title: "The review agent only comments; implement-pr makes the fixes"
category: decision
status: active
tags: [review, implement-pr, label-driven-pipeline]
created: "2026-12-17T19:12:34"
updated: "2026-12-17T19:39:03"
---

<!-- compiled_truth -->
The review agent never changes code. It posts a `COMMENT` review (inline comments plus a
summary) and thread replies. Each comment must stand alone (what is wrong, why, what the fix
is) so the implement-pr agent can act on it without redoing the review.

- Enforced in the workflow, not just the prompt: review.yaml's publish job has no push path,
  and review.ts writes no `verdict.txt`. Commits the agent makes anyway are discarded with a warning.
- Merge conflicts belong to update-branch, not review.
- Handoff: when the review leaves inline comments on a non-fork PR, publish adds
  `agent:implement` to the PR and does not mark it ready. implement-pr (same
  `agent-mutate-pr-<n>` concurrency group, so it starts after review ends) fixes them, resolves
  the threads and adds `agent:verify`. The PR stays a draft, so verify sees fixed code.
- No inline comments, or a fork PR (implement-pr refuses forks): review marks the PR ready,
  which starts verify, as before.
- Replies alone (no inline comments) do not trigger implement-pr.

Related: [[verify-owns-acceptance]], [[label-driven-pipeline]], [[agents-never-push-github-dir]].


## Timeline

- time: 2026-12-17T19:12:34
  kind: decision
  summary: "Created this page: The review agent only comments; implement-pr makes the fixes"
  source: chat 2026-12-17
  affects: [review-comments-only]

- time: 2026-12-17T19:12:35
  kind: decision
  summary: "Review posts a COMMENT review and replies, never commits or pushes; implement-pr applies its comments"
  source: chat 2026-12-17
  affects: [review-comments-only]

- time: 2026-12-17T19:18:39
  kind: decision
  summary: "Review only comments; with inline comments it adds agent:implement so implement-pr fixes them, else marks the PR ready"
  source: chat 2026-12-17
  affects: [review-comments-only]

- time: 2026-12-17T19:39:03
  kind: decision
  summary: "Audit trail: implement-pr replies carry outcome (fixed/declined/open) and, for fixed, the commit SHA. Publish (agents/implement-pr/publish-replies.ts) resolves a fixed thread only if that commit is among those it pushed, appending 'Fixed in <sha>'; otherwise leaves it open with a note. Nothing deletes or minimizes review comments."
  source: chat 2026-12-17
  affects: [review-comments-only]
