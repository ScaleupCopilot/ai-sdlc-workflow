# Central agents repo

2026-12-14

| Field | Value |
| --- | --- |
| Status | Needs input — 1 user question |
| Change name | Move the Sandcastle agent code and agent tools into a central `ai-sdlc-workflow` repo |
| Related features | Brain page `sandcastle-agent-workflows`; next: `reusable-agent-workflows` |
| Complexity | Medium — history-preserving move plus a standalone package and CI |
| Blast radius | Low — nothing consumes the new repo until `reusable-agent-workflows` lands |
| Links | Conversation, 2026-12-14 (`/tmp/ai-sdlc-migration-source.md`) |

## 1. The change

**Today** — The agent scripts (`.sandcastle/agents-workflow/`) and agent tools (`.github/agent-tools/`) live in this repo. Their dependencies (`@ai-hero/sandcastle`, `zod`, `"type": "module"`) sit in this project's root `package.json`.

**Proposed** — A new repo holds `agents/` (moved from `.sandcastle/agents-workflow/`) and `agent-tools/` with their git history. It has its own `package.json` and runs its own tests in CI. The setup guide (`.sandcastle/AGENT_SETUP.md`) moves there as `docs/SETUP.md`.

**Why** — Other projects can't reuse the agents while they are tied to this repo.

**Out of scope** — Converting the workflows (`reusable-agent-workflows`), making settings configurable per repo (`consumer-agents-config`), and removing the copies from this repo (`migrate-startup-sourcing`).

## 2. Acceptance criteria

- [ ] Given the new repo, when you run `git log` on any moved file, then its history from this repo is still there.
- [ ] Given a fresh clone, when you run `npm ci` and the tests, then every existing test passes (the `*.test.ts` files under `agents/shared/` and `test-agent-tools.sh`).
- [ ] Given a push or PR to the new repo, when CI runs, then it runs those tests and type-checks `agents/`.
- [ ] Given the moved code, then no script or tool locates its own files through a `.sandcastle/` path. (References to the consumer's `.sandcastle/CODING_STANDARDS.md` stay until `consumer-agents-config`.)
- [ ] Given a `v1.0.0` tag, then this repo's workflows (once converted) can pin to it.

## Open questions

- [ ] **User:** Which owner should the repo live under: `roughley` (personal) or the `ScaleupCopilot` org? An org gives org-wide Actions secrets. It also matters because one installation token only covers one owner's repos, and the private `ScaleupCopilot/sdlc-skills` checkout already needs a second token for that reason.
- [ ] **Agent:** Public or private? — default: private. Allow access from the owner's other repos under Settings → Actions → Access.
- [ ] **Agent:** How to move the code? — default: `git filter-repo --path .sandcastle/agents-workflow --path .github/agent-tools`, then rename the paths.
