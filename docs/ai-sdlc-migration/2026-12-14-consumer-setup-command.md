# Consumer setup command

2026-12-14

| Field | Value |
| --- | --- |
| Status | Needs input — 2 user questions |
| Feature name | `setup` command that prepares a consumer repo for the shared agents |
| Complexity | Medium — templating, idempotent writes, GitHub label API |
| Blast radius | Low — runs on demand in one repo; must not overwrite a repo's own edits |
| Links | Conversation, 2026-12-14 (`/tmp/ai-sdlc-migration-source.md`); depends on `reusable-agent-workflows`, `consumer-agents-config`, `per-repo-prompt-overrides` |
| Technical approach | TBD |

## 1. Overview

**Summary** — A command in the central repo, run from inside a consumer repo, that adds everything the shared agents need there.

**Problem** — Adopting the agents means copying nine wrapper workflows, creating `.agents/` by hand and creating about a dozen labels. A missed step fails in ways that are hard to diagnose.

**Goals**

- One command gets a repo from zero to ready to run agents.
- Re-running it after a central release brings the shims up to date without losing local edits.

## 2. Requirements

**Acceptance criteria** (Given / When / Then)

- [ ] Given a repo with no agent files, when the command runs, then it writes one wrapper workflow per agent to `.github/workflows/`, each with the trigger, `if:`, concurrency and permissions it has today, calling the central workflow pinned to the selected version.
- [ ] Given that run, then it creates `.agents/` with a starter `CODING_STANDARDS.md`, a commented `config.yaml` showing every key and its default, and an empty `prompts/<agent>/` per agent with a README explaining `append.md` and `prompt.md`.
- [ ] Given that run, then every label the workflows read or write exists on the repo with a set colour and description. Today that is `agent:implement`, `agent:explore`, `agent:review`, `agent:verify`, `agent:update-branch`, `agent:feature-map`, `agent:triage`, `agent:in-progress`, `agent:blocked`, `agent-verified`, `agent-triaged` and `bug`. The list comes from the central repo, not from this ticket. Colours: `#c2e0c6` for every `agent-*` marker, `#5319e7` for every `agent:*` label except `agent:in-progress` (`#fbca04`) and `agent:blocked` (`#b60205`). The command must create `agent:in-progress` and `agent:blocked` explicitly: no workflow creates them with a colour. `agent:blocked` is otherwise made implicitly by a label POST in `finish-run.sh` with a random colour, and `agent:in-progress` is added with `gh issue|pr edit --add-label`, which fails if the label is missing.
- [ ] Given a repo where these files and labels already exist, when the command runs again, then shims are updated to the new version, existing `.agents/` files and labels are left unchanged, and a summary lists what was created, updated or skipped.
- [ ] Given `--dry-run`, then nothing is written and the summary shows what would change.
- [ ] Given the command finishes, then it reports whether the App is installed on the repo, whether the variable `AGENT_APP_CLIENT_ID` and the secrets `AGENT_APP_PRIVATE_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` exist, without printing their values; any check it can't make with the user's `gh` login is reported as "unknown", not as missing.

**Out of scope / later** — Opening a PR with the changes; removing shims for agents a repo doesn't want.

## 3. User experience

**Open questions**

- [ ] **User:** Should the command also set the variable and secrets (prompting for values), or only report the missing ones?
- [ ] **User:** Should a repo be able to choose a subset of agents (e.g. no feature-map), or always get all of them?
- [ ] **Agent:** How is it run? — default: `npx github:<owner>/ai-sdlc-workflow setup`, using `gh` for the API calls.
- [ ] **Agent:** Which central version do the shims pin to? — default: the version of the package being run, overridable with `--ref`.
- [ ] **Agent:** Should the starter `CODING_STANDARDS.md` be generic or language-specific? — default: a generic skeleton with headings only.
