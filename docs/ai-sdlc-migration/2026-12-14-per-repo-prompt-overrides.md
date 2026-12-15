# Per-repo prompt overrides

2026-12-14

| Field | Value |
| --- | --- |
| Status | Ready |
| Change name | Let each consumer repo append to or replace an agent's task prompt |
| Related features | Depends on `reusable-agent-workflows` and `consumer-agents-config` |
| Complexity | Medium — a shared resolver, a trusted copy step and a placeholder check |
| Blast radius | Medium — a bad override weakens one repo's agent; an untrusted read would let PR authors steer agents |
| Links | Conversation, 2026-12-14 (`/tmp/ai-sdlc-migration-source.md`) |

## 1. The change

**Today** — Each agent script loads its `prompt.md` from its own folder, and every repo gets the same instructions.

**Proposed** — A shared `resolvePrompt(agent)` checks `.agents/prompts/<agent>/` in the consumer. If `prompt.md` is there, it replaces the central prompt. If `append.md` is there, it is added after the prompt under a "Project-specific instructions" heading. The result is written to a temp file and passed to sandcastle. Workflows copy `.agents/prompts` from the default-branch commit into a root-owned `/opt/agent-prompts` and set `PROMPT_OVERRIDES_DIR`.

**Why** — Repos need agent instructions that fit their own stack and conventions.

**Out of scope** — Overriding `extraction.md`, which stays central because it is tied to the Zod output schemas.

## 2. Acceptance criteria

- [ ] Given `.agents/prompts/implement/append.md`, when implement runs, then the agent receives the central prompt followed by the appended text.
- [ ] Given `.agents/prompts/review/prompt.md`, when review runs, then that file replaces the central prompt and placeholders are still filled.
- [ ] Given a replacement prompt missing one of the script's required placeholders, when the agent starts, then the run fails with an error naming the missing placeholder.
- [ ] Given a PR that adds or edits `.agents/prompts/**`, when review, verify or implement-pr runs on that PR, then the default-branch prompts are used, not the PR's.
- [ ] Given no `.agents/prompts/`, then every agent uses the central prompt unchanged.
- [ ] Given any override, then extraction prompts and output validation are unchanged.

## Open questions

- [ ] **Agent:** Which placeholders are required for each agent? — default: each script declares them next to its `promptArgs`. Context-carrying ones such as `ISSUE_CONTEXT` and `DIFF_TO_MAIN` are required.
- [ ] **Agent:** Allow appending to `extraction.md`? — default: no.
