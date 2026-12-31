---
id: no-token-in-agent-step
title: "The agent step never holds a GitHub token: prepare → agent → publish"
category: decision
status: active
tags: [security, architecture]
created: "2026-12-15T10:13:53"
updated: "2026-12-31T10:51:14"
---

<!-- compiled_truth -->
## Decision
The agent never shares a runner with a GitHub token. Each run has three **jobs**, each on a fresh runner:
1. **prepare** mints the App token and fetches issue/PR context and the resolved `.agents/` settings into artifacts. It never runs PR or consumer code.
2. **agent** runs the consumer `setup` command and Claude Code. It holds only `CLAUDE_CODE_OAUTH_TOKEN`, with no App token or App key. The checkout uses a read-only `github.token` with `persist-credentials: false`. It uploads its results (JSON, PR body, `failure_reason.txt`, a git bundle of new commits) as an artifact.
3. **publish** mints a fresh token and does every GitHub write. It never runs PR or consumer code, and treats the agent's artifact as untrusted data. It checks the bundle descends from the expected head and re-checks path fences before pushing.

Checkouts use `persist-credentials: false`.

## Why separate jobs, not steps (changed 2026-12-15)
Inside one job, PR code (consumer setup, or commands the agent runs) can reach later steps that hold tokens. GitHub-hosted runners give it passwordless `sudo`, `LD_PRELOAD` written to `$GITHUB_ENV` loads before any shell cleanup, and background processes can read later steps' environments. The token-refresh step also received the App private key after PR code ran. Splitting into jobs closes these paths outright.

## Why
The agent runs arbitrary model-driven commands on content that PR authors can influence (prompt injection). Keeping the credential out of its process means a compromised agent can change only the working tree, and the publish step's logic decides what reaches GitHub.

## Consequences
- Agent scripts must not call `gh`. The `gh()` helper in `common.ts` is for prepare/publish code.
- Nothing can update GitHub live while the agent runs. For example, verify's per-criterion progress shows only in the run log; the status comment updates before and after.
- File names the YAML and the scripts share (such as `ISSUE_CONTEXT_FILE`, `PR_VIEW_FILE`) are a hidden contract. Change both together.
- This must survive [[central-agents-repo-migration]] (an acceptance criterion of `reusable-agent-workflows`).
- The agent job drops passwordless `sudo` *before* the consumer `setup` command, because under `pull_request_target` that command runs PR code. A `setup` that needs root fails. Docker group membership remains an accepted root path (see docs/SETUP.md).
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

- time: 2026-12-15T16:54:26
  kind: decision
  summary: "Isolation moves from steps to jobs: prepare / agent / publish on separate runners"
  source: "issue #4 plan review, 2026-12-15"
  affects: [no-token-in-agent-step]

- time: 2026-12-15T17:45:10
  kind: decision
  summary: "The agent job drops passwordless sudo after the setup command and before the agent runs (enforced by workflows.test). The runner user's docker group still reaches root; closing that would break agents whose tests need Docker, so it stays open."
  source: "PR #11 review residuals"
  affects: [no-token-in-agent-step]

- time: 2026-12-15T17:47:14
  kind: decision
  summary: "Accepted risk (user decision): Docker stays available in the agent job, so the runner user's docker group can still reach root after sudo is dropped. Revisit if a consumer can't accept it."
  source: "PR #11, user decision 2026-12-15"
  affects: [no-token-in-agent-step]

- time: 2026-12-15T19:20:29
  kind: reversal
  summary: "Sudo is now dropped before the setup command, not after. Drill AE2 (PR #20, run 49680002854) showed the setup command, which runs PR code under pull_request_target (an npm postinstall), could still sudo and rewrite the root-owned /opt agent code for that agent job. Cost: a consumer setup that needs root (apt-get) fails. Docker remains the accepted root path."
  source: "fix/drop-sudo-before-setup, drill AE2, 2026-12-16"
  affects: [no-token-in-agent-step]

- time: 2026-12-15T19:20:38
  kind: decision
  summary: "Sudo dropped before setup, not after"
  source: "fix/drop-sudo-before-setup, drill AE2, 2026-12-16"
  affects: [no-token-in-agent-step]

- time: 2026-12-31T10:51:14
  kind: decision
  summary: "prepare fetches issue context with 'gh issue view --json' (agents/shared/fetch-issue-context.ts), never plain 'gh issue view': the plain form also queries projectItems, which the App token can't read, so it failed for issues on a Projects board. The old '|| true' hid that and agents planned from the title alone. The fetch now fails the prepare job, and plan/implement/bug-fix refuse an empty context (readIssueContext)."
  source: fix/issue-context-fetch
  affects: [plan, implement, bug-fix]
