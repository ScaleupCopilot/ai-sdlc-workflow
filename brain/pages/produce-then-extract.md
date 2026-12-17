---
id: produce-then-extract
title: "Structured agent output uses a produce run, then a resumed extraction run validated by a schema"
category: decision
status: active
tags: [agents, sandcastle]
created: "2026-12-15T10:13:53"
updated: "2026-12-17T16:43:31"
---

<!-- compiled_truth -->
## Decision
Agents that need machine-readable results (review, verify, triage, plan, implement-pr, update-branch) use `runWithExtraction`:
1. **Produce**: a normal sandcastle run with `prompt.md` does the work freely.
2. **Extract**: a second run **resumes the same session** with `extraction.md` and asks for a tagged structured output. A Standard Schema validates it, with sandcastle's built-in `maxRetries` (default 2) feeding validation errors back so the model can correct them.

## Why
Asking for strict output during a long tool-using task lowers the quality of the work and makes the output fragile. Splitting the two keeps the task prompt natural and keeps the output contract in one small, versioned prompt.

## Consequences
- `extraction.md` is tightly coupled to its schema. Consumers may override `prompt.md` but **not** `extraction.md` (non-goal of `per-repo-prompt-overrides`).
- A produce run with no session id is an error.


## Timeline

- time: 2026-12-15T10:13:53
  kind: decision
  summary: "Created this page: Structured agent output uses a produce run, then a resumed extraction run validated by a schema"
  source: agents/shared/run-with-extraction.ts
  affects: [produce-then-extract]

- time: 2026-12-15T10:13:53
  kind: decision
  summary: captured from project history at bootstrap
  source: agents/shared/run-with-extraction.ts
  affects: [produce-then-extract]

- time: 2026-12-17T16:43:31
  kind: decision
  summary: Renamed the explore agent to plan.
  source: "issue #32"
  affects: [produce-then-extract]
