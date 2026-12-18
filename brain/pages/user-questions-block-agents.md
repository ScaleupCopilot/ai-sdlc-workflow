---
id: user-questions-block-agents
title: "Unticked User: open questions stop the plan, implement and bug-fix agents before they start"
category: decision
status: active
tags: [open-questions, preflight, label-driven-pipeline]
created: "2026-12-17T18:53:25"
updated: "2026-12-17T18:58:36"
---

<!-- compiled_truth -->
The implement and bug-fix agents refuse to start while the issue body has any unticked open
question tagged `User:` (bold or plain, inside or outside the Open questions section). Only a
person can answer those, so implementing first wastes a run and risks building on a guess.

- The check runs in the prepare job (`agents/shared/open-questions-gate.ts`), before labels move.
- On refusal: remove `agent:implement`, add `agent:blocked`, post a refused status listing the
  questions. The person answers, ticks the boxes, and re-adds the label.
- `Agent:` and untagged questions never block.
- The plan agent never blocks. It ticks every open question it settles: `Agent:`/untagged ones
  from the docs or a concrete choice in its plan; `User:` ones only when the docs or issue
  unambiguously settle them, never by its own preference (ticking would unblock implement).

Related: [[label-driven-pipeline]], [[no-token-in-agent-step]].


## Timeline

- time: 2026-12-17T18:53:25
  kind: decision
  summary: "Created this page: Unticked User: open questions stop the plan, implement and bug-fix agents before they start"
  source: chat 2026-12-17
  affects: [user-questions-block-agents]

- time: 2026-12-17T18:53:26
  kind: decision
  summary: "Prepare refuses plan/implement/bug-fix runs while the issue has unticked User: questions"
  source: chat 2026-12-17
  affects: [user-questions-block-agents]

- time: 2026-12-17T18:53:26
  kind: decision
  summary: "Owner asked that implement (and then plan) not start while User: questions are open; bug-fix included because it shares the agent:implement trigger"
  source: chat 2026-12-17
  affects: [user-questions-block-agents]

- time: 2026-12-17T18:58:36
  kind: decision
  summary: "Implement/bug-fix refuse while User: questions are unticked; plan never blocks and ticks what it settles"
  source: chat 2026-12-17
  affects: [user-questions-block-agents]

- time: 2026-12-17T18:58:36
  kind: reversal
  summary: "Plan gate dropped same day: plan runs with open User: questions and ticks those it settles; only implement/bug-fix block"
  source: chat 2026-12-17
  affects: [user-questions-block-agents]
