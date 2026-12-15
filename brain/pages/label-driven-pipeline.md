---
id: label-driven-pipeline
title: "Label-driven agent pipeline and the agent:* vs agent-* label convention"
category: concept
status: active
tags: [agents, github]
created: "2026-12-15T10:13:54"
updated: "2026-12-15T10:13:54"
---

<!-- compiled_truth -->
## Definition
Agents start when GitHub labels are added: `agent:explore`, `agent:implement`, `agent:review`, `agent:verify`, `agent:update-branch` (plus automatic triggers: triage on human-opened/edited issues, feature-map on new PRs, verify on ready-for-review). Agents chain by **adding the next label**. For example, implement adds `agent:review`, which is why they need [[github-app-identity]].

## Label convention
- **`agent:<name>` (colon)**: a trigger. Adding it starts a workflow.
- **`agent-<state>` (hyphen)**: a marker that **starts nothing**: `agent-verified`, `agent-triaged`. This lets the bot's own edits (ticking checkboxes, reformatting a body) avoid re-triggering runs.
- State: `agent:in-progress`, `agent:blocked` (set on failures; verify never touches these).
- Labels are created on demand when missing.

## Boundaries
- Triage fires once per issue (gated by `agent-triaged`), skips bot-authored, closed and near-empty issues, never closes issues, and only overwrites a body still unchanged since prepare.
- Each agent has its own concurrency group (e.g. `agent-triage-issue-N`). Verify runs alongside review.
- The full label list will be owned by the central repo (`consumer-setup-command`).


## Timeline

- time: 2026-12-15T10:13:54
  kind: decision
  summary: "Created this page: Label-driven agent pipeline and the agent:* vs agent-* label convention"
  source: docs/SETUP.md
  affects: [label-driven-pipeline]

- time: 2026-12-15T10:13:54
  kind: decision
  summary: captured from project history at bootstrap
  source: docs/SETUP.md
  affects: [label-driven-pipeline]
