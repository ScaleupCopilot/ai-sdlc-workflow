---
slug: flow
title: Key flows
role: key flows
updated: "2026-12-15T10:12:54"
---

# Key flows

A typical issue goes from label to merged-ready PR through a chain of label-triggered agents. Each run follows the same **prepare → agent → publish** shape ([[no-token-in-agent-step]]).

```mermaid
sequenceDiagram
  actor Human
  participant GH as GitHub
  participant WF as Workflow (App token)
  participant AG as Agent script (no token)
  participant CC as Claude Code (sandcastle)

  Human->>GH: open issue
  GH->>WF: issues.opened/edited → triage
  WF->>AG: prepare: issue + dup candidates + labels → $RUNNER_TEMP
  AG->>CC: build-ticket format, then dedupe
  AG-->>WF: JSON result
  WF->>GH: agent-triaged, labels, reformatted body, dup comment

  Human->>GH: add agent:implement
  GH->>WF: label → implement
  WF->>AG: issue context file
  AG->>CC: implement on branch, write PR body
  WF->>GH: push, open draft PR, add agent:review
  GH->>WF: label → review
  AG->>CC: review + fix
  WF->>GH: push fixes, resolve threads, mark PR ready
  GH->>WF: ready_for_review → verify
  AG->>CC: check each unticked acceptance criterion
  WF->>GH: tick boxes, gap review threads, verification comment, agent-verified
  Note over GH,WF: an unmet criterion becomes a review thread → next agent:implement on the PR (implement-pr) fixes and resolves it
```

Throughout, `agent-status.sh` keeps **one status comment per run**, edited in place, with outcome, commits, PR, tokens and cost. Side flows: `agent:explore` (investigate an issue, answer its open questions), `agent:update-branch` (merge base, fix conflicts), feature-map (on every new PR, may only touch `docs/feature-map/`, see [[feature-map-path-fence]]), bug-fix (implement path for `bug` issues).
