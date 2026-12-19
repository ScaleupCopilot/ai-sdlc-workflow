---
id: consumer-agents-config
title: Consumer settings live in .agents/ and are read only from the default branch into a root-owned dir
category: decision
status: active
tags: [config, security, consumers]
created: "2026-12-15T14:42:11"
updated: "2026-12-19T13:16:52"
---

<!-- compiled_truth -->
## Decision
A consumer repo keeps `.agents/CODING_STANDARDS.md` and an optional `.agents/config.yaml` (`setup`, `model`, `plugins`, `brain`). `agents/shared/resolve-config.ts` reads both from the **git objects of `origin/<default branch>`**, never the working tree. It writes `agents-config.json` (plus a standards copy) and step outputs. The workflow copies that output into a **root-owned `/opt/agents-config`** (`AGENTS_CONFIG_DIR`) before any PR code runs. Agent scripts read it once, before the agent starts.

## Why
- Under `pull_request_target` the working tree is the PR head. Reading git objects of the default branch means a PR can't pick its own settings.
- The consumer `setup` command runs the PR's own install scripts (npm lifecycle, setup.py) as the runner user. A runner-writable config file could be rewritten between resolve and agent, so it is made root-owned, the same way as [[agent-tools-from-trusted-ref]].
- The resolver fails when the default-branch ref is missing, rather than silently using defaults.

## Defaults and rules
- Missing `setup` runs **no** project install (a new consumer may not use npm). Defaults: model `claude-opus-4-8`, the four plugins `startup-sourcing` used, brain on, base branch = default branch.
- Unknown keys and wrong types fail the run and name the field. Validation is hand-rolled, matching `agents/shared/common.ts`, not Zod. `yaml` is imported only by the resolver, never by agent scripts.
- Agents compare against `origin/<baseBranch>` (a local branch of that name may not exist) and run git with argument arrays.
- Scripts read only `AGENTS_CONFIG_DIR`, never the runner-writable `OUTPUT_DIR`. If it is set but holds no `agents-config.json`, the run fails (fail closed: a miswired workflow must not silently get defaults). Only when it is unset (workflows that predate the resolver) do scripts use the defaults with base `BASE_BRANCH`, else `main`.
- The resolver treats a `.agents/` file as absent only when `git cat-file -e` says so; any other git read error fails the run.

## Status
Code and docs landed for #5 on 2026-12-15. Wiring into the workflows is #4 (`docs/SETUP.md` "Per-repo settings" holds the ordered contract). Related: [[central-agents-repo-migration]], [[no-token-in-agent-step]].


## Timeline

- time: 2026-12-15T14:42:11
  kind: decision
  summary: "Created this page: Consumer settings live in .agents/ and are read only from the default branch into a root-owned dir"
  source: "issue #5; docs/plans/2026-12-15-1428-feat-consumer-agents-config-plan.md"
  affects: [consumer-agents-config]

- time: 2026-12-15T14:42:11
  kind: decision
  summary: initial decision
  source: "issue #5"
  affects: [consumer-agents-config]

- time: 2026-12-15T14:49:14
  kind: decision
  summary: "Loader fails closed: AGENTS_CONFIG_DIR only, missing file is an error"
  source: "issue #5 code review"
  affects: [consumer-agents-config]

- time: 2026-12-15T17:18:10
  kind: decision
  summary: "Workflow half of #5 wired: prepare runs the resolver and passes settings to the agent job by digest-checked artifact; plugins/brain/Claude Code installed before the consumer setup command; issue agents branch from and open PRs against the default branch."
  source: "issue #4/#5 branch"
  affects: [consumer-agents-config]

- time: 2026-12-19T13:16:52
  kind: decision
  summary: "plugins: entries move to one harness-neutral format <owner>/<repo>:<plugin>[@<ref>]; old claude-plugins IDs are rejected (breaking, user-directed over mapping). The plugins the central prompts need are always installed; consumer plugins: lists extras and may replace a required entry by name."
  source: "chat 2026-12-19; docs/plans/2026-12-19-1302-fix-agent-plugins-and-skills-plan.md"
  affects: [consumer-agents-config, prompts-name-skills-not-slash]
