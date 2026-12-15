# Reusable agent workflows

2026-12-14

| Field | Value |
| --- | --- |
| Status | Ready |
| Change name | Convert the `agent-*` workflows to `workflow_call` reusable workflows in the central repo |
| Related features | Depends on `central-agents-repo`; brain page `sandcastle-agent-workflows` |
| Complexity | High — nine workflows, and the token-isolation invariant must survive the move |
| Blast radius | High — every agent run in every consumer repo goes through these |
| Links | Conversation, 2026-12-14 (`/tmp/ai-sdlc-migration-source.md`) |

## 1. The change

**Today** — Each of the nine `agent-*.yaml` workflows holds its trigger and its whole job. Agent tools are checked out from `github.sha`, and agent scripts run from the consumer checkout.

**Proposed** — The central repo has one `on: workflow_call` workflow per agent. A consumer keeps only a thin wrapper with the trigger, `if:`, concurrency and permissions, which calls `uses: <owner>/ai-sdlc-workflow/.github/workflows/<agent>.yaml@v1` with `secrets: inherit`. Tools and agent code are checked out from the central repo at a pinned ref into root-owned `/opt` paths, and the agent runs with the consumer checkout as its working directory.

**Why** — Fixes to the agents currently have to be copied into every repo by hand.

**Out of scope** — Per-repo settings (`consumer-agents-config`), prompt overrides (`per-repo-prompt-overrides`), generating wrappers (`consumer-setup-command`).

## 2. Acceptance criteria

- [ ] Given a wrapper calling the central workflow at a tag, when the trigger label is added, then the agent runs with the same label transitions, status comment and PR output as today.
- [ ] Given a reusable workflow run, then tools and agent code come from the central repo at the pinned ref, never from the consumer commit or the PR branch, and are root-owned.
- [ ] Given any agent step, then no GitHub token is in its environment, as today.
- [ ] Given a private central repo, when a wrapper in another repo calls it, then the workflow resolves and the tools checkout succeeds with the token it uses.
- [ ] Given a wrapper's `permissions:`, then they cover what the called workflow needs, and the required set per agent is documented.
- [ ] Given a caller under `pull_request_target` (review, verify, implement-pr), then tools and agent code still come from the central pinned ref, the PR head is still checked out as the working directory, and a PR cannot change the tools, agent code or prompts the run uses.
- [ ] Given the central repo, when a `v1.x` tag is released, then a consumer pinned to `@v1` picks it up and Dependabot can bump SHA pins.
- [ ] Existing behaviour of all nine agents still works as before.

## Open questions

- [ ] **Agent:** How does the reusable workflow know which ref to check out tools from? — default: a `tools-ref` input defaulting to the release tag; use the job's own workflow ref only if testing shows it resolves correctly.
- [ ] **Agent:** Which workflow to convert first? — default: `agent-review` (it pushes nothing), then the rest.
