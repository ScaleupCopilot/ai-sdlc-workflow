# Workflow runtime for opencode

2026-12-16

| Field | Value |
| --- | --- |
| Status | Ready |
| Change name | Reusable workflows install, configure and authenticate opencode when the harness is opencode |
| Related features | Reusable agent workflows (#4); decisions `agent-tools-from-trusted-ref`, `consumer-agents-config`, `no-token-in-agent-step` |
| Complexity | High — nine reusable workflows and eight wrappers, plus a trusted config path |
| Blast radius | High — a mistake here breaks every agent run, or lets a PR branch change the agent's provider |
| Links | Conversation, 2026-12-16 (`opencode-harness-source.md`); depends on `harness-setting-and-agent-factory` (provides the `harness` output) |

## 1. The change

**Today** — Every workflow requires `CLAUDE_CODE_OAUTH_TOKEN`, installs pinned Claude Code and `claude-plugins`, removes only `.sandcastle/.env` and `.claude` from the working tree, and records usage with `ccusage`.

**Proposed** — Workflows branch on the `harness` output. On opencode they install a pinned opencode CLI, write a root-owned opencode config from the default-branch settings before sudo is dropped, pass the provider secret only to the agent step, and remove repo-supplied opencode config before the agent runs. Both secrets become optional in the workflow declarations and the wrappers pass the provider secret through. `CLAUDE_CODE_OAUTH_TOKEN` is required only for `harness: claude`, checked in the job.

**Why** — The workflows can only run Claude Code today.

**Out of scope** — Usage reporting for opencode; structured output (`structured-output-without-resume`); passing diffs and comments as files (`large-context-as-files`); the setup CLI and docs (`setup-cli-harness-choice`).

## 2. Acceptance criteria

- [ ] Given `harness: opencode`, when any agent workflow runs, then a pinned opencode version is installed, the agent completes without `CLAUDE_CODE_OAUTH_TOKEN` set, and the provider secret is in the environment of the agent step only.
- [x] Given `harness: opencode` and no provider secret, then the run fails before the agent step (and before project setup runs) with a message naming the missing secret.
- [x] Given a PR branch containing `opencode.json`, `opencode.jsonc` or `.opencode/`, when the agent step runs, then they have been removed and the agent uses only the root-owned config.
- [x] Given the root-owned opencode config, then sharing and auto-update are off.
- [ ] Given `harness: opencode` with `plugins` set, when the implement, triage and feature-map agents run, then their skills (`mattpocock-skills:pr`, `build-ticket`, `build-feature-map`) load.
- [x] Given `harness: claude`, then every workflow behaves exactly as today; `workflows.test.ts` passes.

## Open questions

- [x] **Agent:** What does the root-owned config contain beyond sharing and auto-update off? — default: whatever the answer to the provider question in `harness-setting-and-agent-factory` requires; start with providers opencode knows by name. — **Resolved:** provider keyed on `{env:OPENCODE_API_KEY}` (custom OpenAI-compatible when `provider` set) plus plugin `skills.paths`
- [x] **Agent:** Where does opencode read Claude-format skills from? — default: keep installing Claude Code and `claude-plugins` to `~/.claude/skills`, as LSI-Demo does; copy to opencode's skills directory only if the pinned version doesn't find them. — **Resolved:** `skills.paths` in the root-owned config, pointing at each installed plugin's skill folders under `/opt/agent-plugins`
- [x] **Agent:** Skip the usage step on opencode? — default: yes, skip it with a log line. — **Resolved:** yes, skipped with a log line
