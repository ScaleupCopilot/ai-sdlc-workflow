---
id: consumer-agents-config
title: Consumer settings live in .agents/ and are read only from the default branch into a root-owned dir
category: decision
status: active
tags: [config, security, consumers]
created: "2026-12-15T14:42:11"
updated: "2026-12-15T14:42:11"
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
- Without `agents-config.json` (workflows that predate the resolver) scripts use the defaults with base `main`.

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
