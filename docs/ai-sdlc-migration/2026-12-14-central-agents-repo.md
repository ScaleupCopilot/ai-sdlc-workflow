# Central agents repo

2026-12-14

| Field | Value |
| --- | --- |
| Status | Done — 2026-12-15, released as `v1.0.0` (`v1.0.1` adds the project brain) |
| Change name | Move the Sandcastle agent code and agent tools into a central `ScaleupCopilot/ai-sdlc-workflow` repo |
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

- [x] Given the new repo, when you run `git log` on any moved file, then its history from this repo is still there.
- [x] Given a fresh clone, when you run `npm ci` and the tests, then every existing test passes (the `*.test.ts` files under `agents/shared/` and `test-agent-tools.sh`).
- [x] Given a push or PR to the new repo, when CI runs, then it runs those tests and type-checks `agents/`.
- [x] Given the moved code, then no script or tool locates its own files through a `.sandcastle/` path. (References to the consumer's `.sandcastle/CODING_STANDARDS.md` stay until `consumer-agents-config`.)
- [x] Given a `v1.0.0` tag, then this repo's workflows (once converted) can pin to it.

### Verification (2026-12-15)

- **History:** `git log --follow` on moved files reaches back into `roughley/startup-sourcing`. For example, `agents/shared/common.ts` starts at `4ddf368` (2026-08-03) and `docs/SETUP.md` at `0faf5ca`.
- **Fresh clone:** `npm ci`, `npm run typecheck` and `npm test` on a fresh clone of `main` (`fe8f476`) pass 60 agent tests and 19 agent-tools tests.
- **CI:** `.github/workflows/ci.yaml` runs the type-check and both test suites. It passed on pull requests, on pushes to `main`, and on the `v1.0.0` and `v1.0.1` tags.
- **Paths:** the only `.sandcastle/` references left in `agents/` and `agent-tools/` are the allowed `.sandcastle/CODING_STANDARDS.md` mentions in five prompts.
- **Tag:** `v1.0.0` (`65e42f1`) and `v1.0.1` (`fe8f476`) exist. Whether another owner's repo can call the workflows is covered by `reusable-agent-workflows`. See the note under open questions.

## Open questions

- [X] **User:** Which owner should the repo live under: the repo should be ScaleupCopilot/ai-sdlc-workflow
- [X] **User:** Public or private? — private (decided 2026-12-15). Note: the repo's Actions access setting is currently `none`, and GitHub lets a private repo share its workflows only with repos under the same owner, so `roughley/startup-sourcing` cannot call them yet. That is left to `reusable-agent-workflows`.
- [X] **Agent:** How to move the code? — Done: imported from `roughley/startup-sourcing` with history into `agents/` and `agent-tools/` (`26b6779`). Usage comments and docs were then pointed at the new paths (`0ab11ec`).
