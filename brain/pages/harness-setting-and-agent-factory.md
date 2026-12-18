---
id: harness-setting-and-agent-factory
title: "A harness setting and one agent() factory choose the agent CLI; opencode needs provider/model"
category: decision
status: active
tags: [config, harness, opencode, agents]
created: "2026-12-18T01:39:34"
updated: "2026-12-18T13:36:30"
---

<!-- compiled_truth -->
## Decision
`.agents/config.yaml` takes `harness: claude | opencode` (default `claude`). Every agent builds its CLI through one factory, `agent()` in `agents/shared/common.ts`, which replaced `claudeAgent()`. `claude` is Claude Code on `CLAUDE_CODE_OAUTH_TOKEN`, exactly as before. `opencode` is `sandcastle.opencode(model, …)` with the single `OPENCODE_API_KEY` secret in its env. `resolve-config.ts` emits `harness` as a step output, and all nine reusable workflows re-export it from `prepare.outputs`.

## Rules
- With `harness: opencode`, `model` must be present in the file and in `provider/model` form. The defaulted Claude model does not count. `parse-agents-config.ts` enforces this because only it can tell a set key from a default. `checkResolved()` re-checks the form on the resolved JSON.
- Any other harness value fails the run and lists the allowed values.

## Structured output under opencode: a single-run extraction path (issue #28)
`runWithExtraction` chooses its path per capability, not per harness name. When the provider can resume a session (`sessionStorage` populated and `captureSessions: true` — Claude Code), it keeps the two-run produce-then-extract path (see [[produce-then-extract]]). When it cannot (opencode has no `sessionStorage` and `captureSessions: false`), it takes a single-run path: ONE run whose prompt is the task prompt.md followed by the central extraction instructions, with `completionSignal` set to the output's closing tag; the tagged block is parsed out of the transcript by a repairing parser (`agents/shared/agent-json.ts` — strips code fences and prose, repairs trailing commas and literal control chars in strings) and validated against the agent's existing schema. So under opencode all nine agents can run, including plan, triage, review, verify, implement-pr and update-branch. On the single-run path there are no resumed retries, so `maxRetries` applies only to the Claude path. When the single run's output can't be parsed or fails validation, the raw transcript is written to `OUTPUT_DIR/extraction_raw.txt` and the agent fails (the "review posts its raw text instead of failing" variant was left as an open product question).

## Why
- One factory keeps the harness choice in a single place, so adding a harness never touches the ten call sites again.
- No opencode default model: a Claude model name means nothing to opencode, and guessing a provider would fail at runtime instead of at config time.
- The resume check is per capability so a future resumable harness takes the stronger two-run path automatically, with no code change.

## Not done here (left for opencode-workflow-runtime)
- Installing the opencode CLI, passing the secret into the agent step, and mapping `OPENCODE_API_KEY` to the provider's own variable name. Until then `harness: opencode` validates but cannot run end-to-end; SETUP.md says so. Issue #28 made the extraction path work; it did not make opencode runnable in CI.
- The custom OpenAI-compatible `provider` block (base URL, key variable), which the issue's user answered as option b. `sandcastle.opencode` has no base-URL option, so the block would do nothing until the runtime writes opencode's config file.

Related: [[consumer-agents-config]], [[agents-never-push-github-dir]], [[produce-then-extract]].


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

- time: 2026-12-18T13:36:26
  kind: decision
  summary: "opencode can now run structured-output agents via a single-run extraction path (issue #28)"
  source: "issue #28"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-18T13:36:30
  kind: reversal
  summary: "Lifted the 'opencode cannot run structured-output agents' constraint: a single-run extraction path in runWithExtraction now serves non-resumable harnesses"
  source: "issue #28"
  affects: [harness-setting-and-agent-factory]
