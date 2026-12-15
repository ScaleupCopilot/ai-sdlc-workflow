# Migrate startup-sourcing to the shared agents

2026-12-14

| Field | Value |
| --- | --- |
| Status | Needs input — 1 user question |
| Change name | Switch this repo to the central reusable workflows and delete its local copies |
| Related features | Depends on `reusable-agent-workflows`, `consumer-agents-config`, `consumer-setup-command`; brain page `sandcastle-agent-workflows` |
| Complexity | Low — mostly running the setup command and deleting files |
| Blast radius | Medium — this repo's agent pipeline stops if the switch is wrong |
| Links | Conversation, 2026-12-14 (`/tmp/ai-sdlc-migration-source.md`) |

## 1. The change

**Today** — This repo carries the full agent workflows, `.github/agent-tools/`, `.sandcastle/` and the harness dependencies in its root `package.json`.

**Proposed** — Run the setup command here. Move `.sandcastle/CODING_STANDARDS.md` to `.agents/CODING_STANDARDS.md`. Set `.agents/config.yaml` to this repo's current values (setup command, plugins, brain on, model). Delete the local workflow bodies, `.github/agent-tools/`, `.sandcastle/agents-workflow/` and the harness-only dependencies.

**Why** — This repo is the first consumer and proves the shared setup works.

**Out of scope** — Changing any agent's behaviour.

## 2. Acceptance criteria

- [ ] Given the migrated repo, when each agent label is applied to a test issue or PR, then every agent completes as it did before the migration.
- [ ] Given the migrated repo, then `.github/workflows/agent-*.yaml` contain only wrappers that call the central repo, and `.github/agent-tools/` and `.sandcastle/agents-workflow/` are gone.
- [ ] Given the root `package.json`, then it no longer lists `@ai-hero/sandcastle` or `zod`, and keeps `"type": "module"` only if the project's own code needs it.
- [ ] Given the brain page `sandcastle-agent-workflows`, then it records the move and points at the central repo.

## Open questions

- [ ] **User:** Should the unused legacy `.sandcastle/main.mts` and `.sandcastle/{implement,merge,plan,review}-prompt.md` be deleted, moved to the central repo, or kept?
- [ ] **Agent:** What happens to the other `.sandcastle/` files (`Dockerfile`, `.env.example`, `.gitignore`, `AGENT_SETUP.md`)? — default: `AGENT_SETUP.md` moves with `central-agents-repo`; keep the rest unless nothing references them.
- [ ] **Agent:** What is this repo's `setup` command? — default: whatever the current workflows run to install project deps (currently `npm install`), unless that only installs the harness, in which case omit it.
