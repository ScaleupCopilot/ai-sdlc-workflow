---
id: no-token-in-agent-step
title: "The agent step never holds a GitHub token: prepare → agent → publish"
category: decision
status: active
tags: [security, architecture]
created: "2026-12-15T10:13:53"
updated: "2026-12-15T10:13:53"
---

<!-- compiled_truth -->
## Decision
The "Run … agent" step has **no GitHub token in its environment**. Each run has three steps:
1. **prepare**: a workflow step with the token fetches issue/PR context with `gh` into files in `$RUNNER_TEMP` / `OUTPUT_DIR`.
2. **agent**: the TypeScript script reads those files (`readContextFile`, which returns "" when a file is missing), runs Claude Code, and writes results (JSON, PR body, `failure_reason.txt`) to `OUTPUT_DIR`.
3. **publish**: a later step with a freshly minted token does every GitHub write.

Checkouts use `persist-credentials: false`, so no token sits in `.git/config` for the agent to read.

## Why
The agent runs arbitrary model-driven commands on content that PR authors can influence (prompt injection). Keeping the credential out of its process means a compromised agent can change only the working tree, and the publish step's logic decides what reaches GitHub.

## Consequences
- Agent scripts must not call `gh`. The `gh()` helper in `common.ts` is for prepare/publish code.
- Nothing can update GitHub live while the agent runs. For example, verify's per-criterion progress shows only in the run log; the status comment updates before and after.
- File names the YAML and the scripts share (such as `ISSUE_CONTEXT_FILE`, `PR_VIEW_FILE`) are a hidden contract. Change both together.
- This must survive [[central-agents-repo-migration]] (an acceptance criterion of `reusable-agent-workflows`).
- Related: [[agent-tools-from-trusted-ref]], [[github-app-identity]].


## Timeline

- time: 2026-12-15T10:13:53
  kind: decision
  summary: "Created this page: The agent step never holds a GitHub token: prepare → agent → publish"
  source: "docs/SETUP.md; agents/shared/common.ts"
  affects: [no-token-in-agent-step]

- time: 2026-12-15T10:13:53
  kind: decision
  summary: captured from project history at bootstrap
  source: "docs/SETUP.md; agents/shared/common.ts"
  affects: [no-token-in-agent-step]
