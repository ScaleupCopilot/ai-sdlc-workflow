---
id: central-agents-repo-migration
title: Move the agents into ScaleupCopilot/ai-sdlc-workflow and make them reusable across repos
category: project
status: active
tags: [migration, roadmap]
created: "2026-12-15T10:13:54"
updated: "2026-12-15T17:45:10"
---

<!-- compiled_truth -->
## Goal
Make the agents reusable by other projects. The code first lived in `roughley/startup-sourcing` (`.sandcastle/agents-workflow/`, `.github/agent-tools/`). Fixes had to be copied by hand.

## Decided
- **Home**: `ScaleupCopilot/ai-sdlc-workflow` (the user decided this in the ticket's open question).
- **History preserved**: agents, agent tools and the migration tickets were imported with their git history. Paths were renamed to `agents/` and `agent-tools/`, and `AGENT_SETUP.md` became `docs/SETUP.md`.
- **Standalone package** with its own `package.json`, `tsconfig`, CI. **Consumers pin release tags** (`v1.0.0`…). CI never cancels runs on `main` or tags, so every pinnable commit has a finished run.

## Plan (tickets in `docs/ai-sdlc-migration/`)
1. `central-agents-repo`: mostly done (still open: public/private, `v1.0.0` tag).
2. `reusable-agent-workflows`: nine `workflow_call` workflows. Consumers keep thin wrappers (trigger, `if:`, concurrency, permissions) with `secrets: inherit`. Tools and code are checked out from the central pinned ref into root-owned `/opt`.
3. `consumer-agents-config`: consumer-owned `.agents/` (`CODING_STANDARDS.md`, `config.yaml` for setup command, model, plugins, brain on/off). Base branch = repo default branch.
4. `per-repo-prompt-overrides`: `.agents/prompts/<agent>/prompt.md` (replace) or `append.md`, read from the default branch only. Extraction prompts stay central.
5. `consumer-setup-command`: `npx github:…/ai-sdlc-workflow setup` writes shims, `.agents/`, labels, and checks App/secrets.
6. `migrate-startup-sourcing`: first consumer switches over and deletes local copies.

## Key constraints
The invariants in [[no-token-in-agent-step]] and [[agent-tools-from-trusted-ref]] must hold under `pull_request_target` callers (review, verify, implement-pr). A PR must never be able to change the tools, agent code or prompts used on it.

## Known coupling to remove
Hard-coded `main` (e.g. `git rev-list --count main..HEAD` in implement), the model `claude-opus-4-8`, `.sandcastle/CODING_STANDARDS.md`, the fixed plugin list.


## Timeline

- time: 2026-12-15T10:13:54
  kind: decision
  summary: "Created this page: Move the agents into ScaleupCopilot/ai-sdlc-workflow and make them reusable across repos"
  source: "docs/ai-sdlc-migration/*; git log 26b6779..d956812"
  affects: [central-agents-repo-migration]

- time: 2026-12-15T10:13:54
  kind: decision
  summary: captured from project history at bootstrap
  source: "docs/ai-sdlc-migration/*; git log 26b6779..d956812"
  affects: [central-agents-repo-migration]

- time: 2026-12-15T10:33:37
  kind: decision
  summary: "Repo stays private (user decision, 2026-12-15). Tagged v1.0.1 on main. Actions access is 'none', and private workflows can't be shared across owners, so roughley/startup-sourcing can't call them yet."
  source: "user, issue #1"
  affects: [central-agents-repo-migration]

- time: 2026-12-15T14:42:11
  kind: decision
  summary: "#5 (consumer .agents config) implemented ahead of #4 by user decision: agent code, resolver and docs land now; the workflow wiring waits for #4. See consumer-agents-config."
  source: "user, 2026-12-15; issue #5"
  affects: [central-agents-repo-migration, consumer-agents-config]

- time: 2026-12-15T15:19:45
  kind: decision
  summary: "Vendored build-ticket and build-feature-map from private ScaleupCopilot/sdlc-skills@402ca90 into skills/. Triage and feature-map install them from the pinned central code, so no agent needs the private skills repo and outside consumers can run all nine once the repo is public. Copies must be re-synced by hand if sdlc-skills changes."
  source: "issue #4 planning, 2026-12-15"
  affects: [central-agents-repo-migration, public-central-repo]

- time: 2026-12-15T17:18:10
  kind: decision
  summary: "Nine reusable on: workflow_call workflows built (issue #4): prepare/agent/publish jobs, agent code from job.workflow_sha installed root-owned in /opt, explicit secrets plus app-client-id input; this repo dogfoods its own wrappers; end-to-end verification happens after merge via docs/VERIFY-WORKFLOWS.md."
  source: "issue #4 branch issue-4-reusable-agent-workflows"
  affects: [no-token-in-agent-step, public-central-repo]

- time: 2026-12-15T17:45:10
  kind: decision
  summary: "Agent jobs pin Claude Code, claude-plugins (exact npm versions) and mindmuxai/brain.md (commit SHA); workflows.test enforces exact versions and SHA-pinned third-party checkouts. Updating them is a deliberate PR (docs/SETUP.md, Updating pinned tools)."
  source: "PR #11 review residuals"
  affects: [central-agents-repo-migration]
