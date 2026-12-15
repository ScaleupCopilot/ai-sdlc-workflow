---
id: public-central-repo
title: The central agents repo is public so any consumer can call its workflows
category: decision
status: active
tags: [workflows, security, consumers]
created: "2026-12-15T15:03:28"
updated: "2026-12-15T17:28:57"
---

<!-- compiled_truth -->
## Decision
`ScaleupCopilot/ai-sdlc-workflow` becomes a **public** repo, so any consumer, in any account or org and public or private, can call its `workflow_call` workflows and check out its tools and agent code without a cross-repo token.

## Why
- GitHub shares a private repo's reusable workflows only with repos that have the same owner (the same org, or the same user). The first consumer, `roughley/startup-sourcing`, is private under a personal account, and the central repo is private under the ScaleupCopilot org. That call path cannot work.
- Moving every consumer into the org would tie reuse to org membership, which goes against the goal of making the agents reusable by other projects.
- The repo holds no secrets. Credentials (the App private key, `CLAUDE_CODE_OAUTH_TOKEN`) stay in each consumer. Each wrapper passes them to the called workflow as explicitly named secrets, plus the App client id as an `app-client-id` input. `secrets: inherit` is not used, and the workflow invariant test rejects it.

## Consequences
- The agent code, prompts and docs are public.
- The tools checkout from the central repo needs no token.
- Until the visibility actually changes, only this repo (dogfood wrappers) can call the workflows.
- Branch and tag rulesets must exist before the repo goes public, so consumers pinned to `v1` can't be retargeted by an unreviewed push.

## Testing
Issue #4 is verified by **dogfooding**: this repo has its own thin wrappers that call its reusable workflows, and its issues and PRs are the test cases. The cross-repo path is first exercised by `migrate-startup-sourcing`.

Related: [[central-agents-repo-migration]], [[agent-tools-from-trusted-ref]].


## Timeline

- time: 2026-12-15T15:03:28
  kind: decision
  summary: "Created this page: The central agents repo is public so any consumer can call its workflows"
  source: "issue #4 planning, 2026-12-15"
  affects: [public-central-repo]

- time: 2026-12-15T15:03:40
  kind: decision
  summary: Initial decision body
  source: "issue #4 planning"
  affects: [public-central-repo]

- time: 2026-12-15T17:28:57
  kind: decision
  summary: "Credentials reach called workflows as named secrets, not secrets: inherit"
  source: "issue #4 code review"
  affects: [public-central-repo]
