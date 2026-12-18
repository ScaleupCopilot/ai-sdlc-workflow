---
id: harness-setting-and-agent-factory
title: "A harness setting and one agent() factory choose the agent CLI; opencode needs provider/model"
category: decision
status: active
tags: [config, harness, opencode, agents]
created: "2026-12-18T01:39:34"
updated: "2026-12-18T07:25:15"
---

<!-- compiled_truth -->
## Decision
`.agents/config.yaml` takes `harness: claude | opencode` (default `claude`). Every agent builds its CLI through one factory, `agent()` in `agents/shared/common.ts`, which replaced `claudeAgent()`. `claude` is Claude Code on `CLAUDE_CODE_OAUTH_TOKEN`, exactly as before. `opencode` is `sandcastle.opencode(model, …)` with the single `OPENCODE_API_KEY` secret in its env. `resolve-config.ts` emits `harness` as a step output, and all nine reusable workflows re-export it from `prepare.outputs`.

## Rules
- With `harness: opencode`, `model` must be present in the file and in `provider/model` form. The defaulted Claude model does not count. `parse-agents-config.ts` enforces this because only it can tell a set key from a default. `checkResolved()` re-checks the form on the resolved JSON.
- Any other harness value fails the run and lists the allowed values.

## Constraint: opencode cannot run structured-output agents
`runWithExtraction` (produce run, then a resumed extraction run — see [[produce-then-extract]]) needs a provider that can resume a session. Sandcastle's opencode provider has no `sessionStorage` and `captureSessions: false`, so it cannot resume. `runWithExtraction` refuses such a provider before the produce run starts, instead of failing after spending a full run. So under opencode only implement, bug-fix and feature-map can run; plan, triage, review, verify, implement-pr and update-branch cannot. Lifting this needs either sandcastle session support for opencode or a single-run extraction path. The runtime ticket does not cover it.

## Why
- One factory keeps the harness choice in a single place, so adding a harness never touches the ten call sites again.
- No opencode default model: a Claude model name means nothing to opencode, and guessing a provider would fail at runtime instead of at config time.

## Not done here (left for opencode-workflow-runtime)
- Installing the opencode CLI, passing the secret into the agent step, and mapping `OPENCODE_API_KEY` to the provider's own variable name. Until then `harness: opencode` validates but cannot run; SETUP.md says so.
- The custom OpenAI-compatible `provider` block (base URL, key variable), which the issue's user answered as option b. `sandcastle.opencode` has no base-URL option, so the block would do nothing until the runtime writes opencode's config file.

Related: [[consumer-agents-config]], [[agents-never-push-github-dir]].


## Timeline

- time: 2026-12-18T01:39:34
  kind: decision
  summary: "harness setting and agent() factory"
  source: "issue #27"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-18T07:16:54
  kind: decision
  summary: Filled in the decision the agent run left as a template stub
  source: "issue #27"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-18T07:25:15
  kind: decision
  summary: "Added the constraint that opencode cannot run agents using runWithExtraction (no session resume); found in code review"
  source: "issue #27 code review"
  affects: [harness-setting-and-agent-factory]
