---
id: agent-tools-from-trusted-ref
title: "Agent tools are copied from the running workflow's commit into root-owned /opt, never from the PR branch"
category: decision
status: active
tags: [security, agent-tools]
created: "2026-12-15T10:13:53"
updated: "2026-12-16T12:11:35"
---

<!-- compiled_truth -->
## Decision
Each job copies `agent-tools/` (`gh-retry.sh`, `agent-status.sh`) from the commit whose workflow file is running (`github.sha`) into a **root-owned `/opt/agent-tools`**. `gh-retry.sh` is installed as `gh` at the front of `PATH`.

## Why
Later steps run these scripts **with the token**. If they came from the PR branch, or were writable by the agent step, a PR or a misbehaving agent could rewrite them and capture the token. Root ownership stops the agent step from modifying them between steps.

## Consequences
- PRs opened before a tools change still get the current tools.
- Under [[central-agents-repo-migration]] the trusted ref becomes the **central repo at a pinned tag** (a proposed `tools-ref` input). The same rule extends to agent code, and to consumer prompt overrides, which are read from the default branch and installed root-owned into `/opt/agents-config` with the other settings ([[per-repo-prompt-overrides]]).
- `agent-status.sh` finds its comment by a hidden per-run marker and never fails the run. A lost create response doesn't produce a duplicate comment.
- Related: [[no-token-in-agent-step]].


## Timeline

- time: 2026-12-15T10:13:53
  kind: decision
  summary: "Created this page: Agent tools are copied from the running workflow's commit into root-owned /opt, never from the PR branch"
  source: docs/SETUP.md
  affects: [agent-tools-from-trusted-ref]

- time: 2026-12-15T10:13:53
  kind: decision
  summary: captured from project history at bootstrap
  source: docs/SETUP.md
  affects: [agent-tools-from-trusted-ref]

- time: 2026-12-16T12:11:28
  kind: note
  summary: "Prompt overrides landed via the settings path (AGENTS_CONFIG_DIR, /opt/agents-config), not the /opt/agent-prompts this page anticipated; see per-repo-prompt-overrides."
  source: "issue #6"
  affects: [agent-tools-from-trusted-ref, per-repo-prompt-overrides]

- time: 2026-12-16T12:11:35
  kind: decision
  summary: "consumer prompt overrides use the settings path, not /opt/agent-prompts"
  source: "issue #6"
  affects: [agent-tools-from-trusted-ref]
