---
id: label-driven-pipeline
title: "Label-driven agent pipeline and the agent:* vs agent-* label convention"
category: concept
status: active
tags: [agents, github]
created: "2026-12-15T10:13:54"
updated: "2026-12-20T11:44:06"
---

<!-- compiled_truth -->
## Definition
Agents start when GitHub labels are added: `agent:plan`, `agent:implement`, `agent:review`, `agent:verify`, `agent:update-branch` (plus automatic triggers: triage on human-opened/edited issues, feature-map on new PRs, verify on ready-for-review). Agents chain by **adding the next label**. For example, implement adds `agent:review`, which is why they need [[github-app-identity]].

## Label convention
- **`agent:<name>` (colon)**: a trigger. Adding it starts a workflow.
- **`agent-<state>` (hyphen)**: a marker that **starts nothing**: `agent-plan` (plan agent posted its spec), `agent-verified`, `agent-triaged`. This lets the bot's own edits (ticking checkboxes, reformatting a body) avoid re-triggering runs.
- State: `agent:in-progress`, `agent:blocked` (set on failures; verify never touches these).
- Labels are created on demand when missing.

## Colours
Wherever a label is created (code or the setup command):
- every `agent-*` marker: `#c2e0c6`
- every `agent:*` label: `#5319e7`, except `agent:in-progress`: `#fbca04` and `agent:blocked`: `#b60205`
- `agent:in-progress` and `agent:blocked` are never created by a workflow, so the setup command must create them explicitly
`gh label create` never recolours an existing label, so repos that already have these labels keep their old colours until someone changes them.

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

- time: 2026-12-16T13:58:47
  kind: decision
  summary: Added label colour rule
  source: "user, 2026-12-16"
  affects: [label-driven-pipeline]

- time: 2026-12-16T13:58:47
  kind: decision
  summary: "Label colours: agent-* #c2e0c6; agent:* #5319e7 except agent:in-progress #fbca04"
  source: "user, 2026-12-16"
  affects: [label-driven-pipeline]

- time: 2026-12-16T14:26:13
  kind: decision
  summary: "agent:blocked colour; setup creates in-progress/blocked explicitly"
  source: "user, 2026-12-16"
  affects: [label-driven-pipeline]

- time: 2026-12-16T14:26:13
  kind: decision
  summary: "agent:blocked is #b60205; setup command creates agent:in-progress and agent:blocked explicitly"
  source: "user, 2026-12-16"
  affects: [label-driven-pipeline, consumer-setup-command]

- time: 2026-12-17T16:43:31
  kind: decision
  summary: "Renamed the explore agent to plan: its label is now agent:plan."
  source: "issue #32"
  affects: [label-driven-pipeline]

- time: 2026-12-20T11:44:05
  kind: decision
  summary: Added agent-plan marker
  source: "user, 2026-12-20"
  affects: [label-driven-pipeline]

- time: 2026-12-20T11:44:06
  kind: decision
  summary: "Plan agent adds the agent-plan marker (#c2e0c6) to the issue after posting its spec; setup creates it"
  source: "user, 2026-12-20"
  affects: [label-driven-pipeline]
