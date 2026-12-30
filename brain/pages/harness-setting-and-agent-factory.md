---
id: harness-setting-and-agent-factory
title: "A harness setting and one agent() factory choose the agent CLI; opencode needs provider/model"
category: decision
status: active
tags: [config, harness, opencode, agents]
created: "2026-12-18T01:39:34"
updated: "2026-12-30T13:18:21"
---

<!-- compiled_truth -->
## Decision
`.agents/config.yaml` takes `harness: claude | opencode` (default `claude`). Every agent builds its CLI through one factory, `agent()` in `agents/shared/common.ts`, which replaced `claudeAgent()`. `claude` is Claude Code on `CLAUDE_CODE_OAUTH_TOKEN`, exactly as before. `opencode` is `sandcastle.opencode(model, …)` with the single `OPENCODE_API_KEY` secret in its env. `resolve-config.ts` emits `harness` as a step output, and all nine reusable workflows re-export it from `prepare.outputs` and set it as `HARNESS` in the agent job.

## Rules
- With `harness: opencode`, `model` must be present in the file and in `provider/model` form. The defaulted Claude model does not count. `parse-agents-config.ts` enforces this because only it can tell a set key from a default. `checkResolved()` re-checks the form on the resolved JSON.
- Any other harness value fails the run and lists the allowed values.
- `provider: { base_url, name? }` declares a custom OpenAI-compatible provider, opencode only. Its id is the model's provider segment; its key is always `OPENCODE_API_KEY` (no key-variable setting: CI only ever passes that one secret); `base_url` must be https. Shipped on the issue author's call (OQ1 on #29: "ship schema now"), so LSI-Demo's Ollama Cloud case works without a follow-up.

## Plugin loading per harness (#45)
- One install serves both harnesses: plugins are fetched into root-owned `/opt/agent-plugins/<name>` with a `manifest.json` (`agents/shared/plugin-manifest.ts`). See [[prompts-name-skills-not-slash]].
- On `claude`, `agent()` reads the manifest when the agent is built (fail closed if missing) and wraps `buildPrintCommand` to emit `claude --setting-sources project,local --plugin-dir <a> --plugin-dir <b> --print …`. `user` was dropped from setting sources so nothing under `~/.claude` (which PR setup code can write) loads.
- On `opencode`, `opencode-config.ts` sets `skills.paths` from the manifest's skill folders; it no longer reads `~/.claude`. MCP servers, hooks and commands load only on `claude` (an MCP-only plugin such as context7 does nothing on opencode, which is why Context7 ships as the vendored `find-docs` skill instead).
- The required-skill check matches `plugin:skill` on claude and the bare name on opencode, and on opencode fails when two installed plugins provide the same required bare name.

## CI runtime for opencode (issue #29)
- Both `workflow_call` secrets are optional. A "Check the agent secret" step (`agent-tools/check-agent-secret.sh`) fails the agent job before settings, setup or the agent when the harness's secret is missing, naming it. It receives `secrets.X != ''`, never the value; only the agent step holds a raw secret (a workflows.test.ts rule).
- The agent job installs `opencode-ai@1.19.6` on opencode alongside the pinned Claude Code.
- The opencode config is written by `agents/shared/opencode-config.ts`, as root before sudo is dropped and after the plugin install, to `/etc/opencode/opencode.json`: opencode's managed config, read last, over user/env/project config. It sets `provider.<id>.options.apiKey = "{env:OPENCODE_API_KEY}"`, `share: "disabled"`, `autoupdate: false`, and `skills.paths` from the plugin manifest.
- Key names are opencode 1.19.x's (`provider`/`options`/`share`/`autoupdate`/`skills.paths`). opencode's current docs show a newer format (`providers`/`settings`/`update`) that 1.19.x silently drops, so a version bump must re-check the schema.
- Prompts name plugin skills in dual form: `` `plugin:skill` skill (just `skill` if skills aren't prefixed by plugin) `` (OQ2 on #29). opencode resolves skills by bare frontmatter name; a prompts.test.ts rule holds every prompt to the wording.
- The removal step also deletes `opencode.json`, `opencode.jsonc`, `.opencode/`, `~/.config/opencode`, `~/.opencode`, both `.agents/skills` folders (opencode scans them) and `~/.claude/{settings.json,skills,plugins}`. `ccusage` is skipped on opencode with a log line.
- `opencode run` without `--attach` runs in-process, so `{env:…}` resolves from the agent step's env.

## Structured output under opencode: a single-run extraction path (issue #28)
`runWithExtraction` chooses its path per capability, not per harness name. When the provider can resume a session (`sessionStorage` populated and `captureSessions: true` — Claude Code), it keeps the two-run produce-then-extract path (see [[produce-then-extract]]). When it cannot (opencode), it takes a single-run path: ONE run whose prompt is the task prompt.md followed by the central extraction instructions, with `completionSignal` set to the output's closing tag; the tagged block is parsed by a repairing parser (`agents/shared/agent-json.ts`) and validated against the agent's schema. `maxRetries` applies only to the Claude path. On a parse/validation failure the raw transcript goes to `OUTPUT_DIR/extraction_raw.txt` and the agent fails. Both paths call `assertSkillsLoaded()` first, so a run whose skill didn't load fails before extraction.

## Why
- One factory keeps the harness choice in a single place, so adding a harness never touches the ten call sites again.
- No opencode default model: a Claude model name means nothing to opencode, and guessing a provider would fail at runtime instead of at config time.
- The resume check is per capability so a future resumable harness takes the stronger two-run path automatically.
- The managed `/etc/opencode` file, not an `OPENCODE_CONFIG` file, because project and `.opencode` config outrank `OPENCODE_CONFIG`; the managed dir outranks everything a PR could write.
- Our own fetch + `--plugin-dir`, not `claude plugin install`, so both harnesses read one manifest and nothing depends on Claude Code's private install state.

## Large context goes in files (#30)
opencode gets its prompt as one command-line argument, which Linux caps at 128 KiB. Diffs, PR comments, issue bodies and issue context are written to files, and prompts carry `DIFF_PATH`, `PR_COMMENTS_PATH`, `ISSUE_BODY_PATH` and `ISSUE_CONTEXT_PATH`, on both harnesses so prompts don't fork. The old inline names keep resolving for one release (see [[per-repo-prompt-overrides]]). A consumer override still using an old name can still hit the limit on opencode.

## Setup CLI (#31)
`setup --harness` writes the harness keys and checks that harness's secret. See [[setup-cli-harness-choice]].

## Released
Everything above, including #30, #31 and per-agent plugins (#61), was first released in `v2.1.0`.

## Not done
- No live opencode run has been made yet: the opencode section of `docs/VERIFY-WORKFLOWS.md` (plan on opencode with skills loading, missing key, large PR) is unticked. Provider auth, `skills.paths` and the 1.19.x config keys are proven only by tests.
- opencode usage reporting (deliberately skipped with a log line).

Related: [[consumer-agents-config]], [[agents-never-push-github-dir]], [[produce-then-extract]], [[prompts-name-skills-not-slash]], [[no-token-in-agent-step]].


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

- time: 2026-12-18T16:11:49
  kind: decision
  summary: "opencode is runnable in CI (issue #29)"
  source: "issue #29"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-18T16:11:49
  kind: decision
  summary: "opencode runnable in CI: optional secrets + in-job check, opencode-ai@1.19.6, root-owned /etc/opencode config with plugin skill paths, custom provider setting, dual-form skill names"
  source: "issue #29"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-19T13:52:55
  kind: decision
  summary: "Per-harness plugin loading from one manifest: --plugin-dir + setting-sources project,local on claude, skills.paths on opencode"
  source: "issue #45"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-19T13:52:56
  kind: decision
  summary: "Plugins load from a root-owned manifest: claude gets --plugin-dir per plugin and --setting-sources project,local (user dropped); opencode skills.paths comes from the manifest, not ~/.claude"
  source: "issue #45"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-19T14:57:53
  kind: decision
  summary: "MCP-only plugins don't load on opencode; Context7 is a skill"
  source: "issue #45"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-19T14:57:54
  kind: reversal
  summary: "Context7 moved from the claude-only MCP plugin to the vendored find-docs skill, so docs lookup is harness-neutral."
  source: "issue #45"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-20T17:40:36
  kind: decision
  summary: "setup CLI harness prompt/flag and secret check shipped (#31); --harness on an existing config rewrites harness+model"
  source: "issue #31"
  affects: [setup-cli-harness-choice, harness-setting-and-agent-factory]

- time: 2026-12-20T17:36:39
  kind: decision
  summary: "Recorded #30 and #31 as shipped; Not done now lists only the live run, the release and usage reporting"
  source: "PRs #58, #60"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-30T13:18:14
  kind: decision
  summary: "#30, #31 and #61 released in v2.1.0; dropped them from Not done"
  source: "v2.1.0 release (PR #63)"
  affects: [harness-setting-and-agent-factory]

- time: 2026-12-30T13:18:21
  kind: decision
  summary: "Worded the release note so it doesn't go stale at the next tag move"
  source: "v2.1.0 release (PR #63)"
  affects: [harness-setting-and-agent-factory]
