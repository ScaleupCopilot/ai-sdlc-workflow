# Consumer `.agents/` config

2026-12-14

| Field | Value |
| --- | --- |
| Status | Ready |
| Change name | Read project-specific agent settings from a consumer-owned `.agents/` folder |
| Related features | Depends on `reusable-agent-workflows`; prompt overrides in `per-repo-prompt-overrides` |
| Complexity | Medium — touches every workflow and the shared agent code |
| Blast radius | Medium — wrong defaults break agents in every consumer |
| Links | Conversation, 2026-12-14 (`/tmp/ai-sdlc-migration-source.md`) |

## 1. The change

**Today** — Workflows and prompts assume this project: branch `main`, `npm install` for project deps, `.sandcastle/CODING_STANDARDS.md`, `CONTEXT.md`, `docs/adr/` and `docs/plans/`, model `claude-opus-4-8`, a fixed plugin list, and the brain tools.

**Proposed** — Each consumer owns a `.agents/` folder containing `CODING_STANDARDS.md` and an optional `config.yaml` (setup command, model, plugins, brain on/off). The reusable workflows read it from the default branch and fall back to defaults. The base branch is `github.event.repository.default_branch`.

**Why** — Other projects (e.g. Python-only, or with a different default branch) can't use the agents unchanged.

**Out of scope** — Prompt overrides (`per-repo-prompt-overrides`), creating the folder (`consumer-setup-command`).

## 2. Acceptance criteria

- [ ] Given a repo whose default branch isn't `main`, when any agent runs, then checkout, `rev-list`, PR base and diffs use that branch.
- [ ] Given a `setup` command in `config.yaml`, when an agent runs, then that command installs project deps instead of `npm install`. Without one, no project install runs.
- [ ] Given `model`, `plugins` or `brain: false` in `config.yaml`, then the agent uses those values. Without a config file, today's defaults apply for model, plugins and brain.
- [ ] Given `.agents/CODING_STANDARDS.md`, then the prompts point the agent at it. If it's missing, the prompts don't reference it.
- [ ] Given a PR that edits `.agents/config.yaml`, when a `pull_request_target` agent runs on it, then it uses the default-branch version.
- [ ] Given an invalid `config.yaml`, then the run fails with an error naming the bad field.

## Open questions

- [ ] **Agent:** Config format? — default: YAML, validated by a Zod schema in `agents/shared/`.
- [ ] **Agent:** Default for a missing `setup`? — default: run no project install (a new consumer may not use npm); this repo sets `setup: npm install` in its own `config.yaml` during `migrate-startup-sourcing`.
- [ ] **Agent:** Should the prompts' `CONTEXT.md` / `docs/adr/` / `docs/plans/` references be configurable? — default: keep them as "if present" conventions and don't add config keys.
