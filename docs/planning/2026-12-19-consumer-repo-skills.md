# Agents load the skills committed in the consumer's repo

| Field | Value |
| --- | --- |
| Status | Ready |
| Create date | 2026-12-19 |
| Change name | Install the consumer repo's own skills alongside the central plugins |
| Related features | Plugin install and the `agent-skills` plugin ([#45](https://github.com/ScaleupCopilot/ai-sdlc-workflow/issues/45)); [agent-plugins-never-load](2026-12-19-agent-plugins-never-load.md) |
| Complexity | Medium — a new skill source in the install step, both harnesses, all 9 agent workflows |
| Blast radius | Medium — every agent run on every consumer repo; a mistake either loads PR-planted skills or drops the central ones |
| Links | [#46](https://github.com/ScaleupCopilot/ai-sdlc-workflow/issues/46), [install-plugins.ts](../../agents/shared/install-plugins.ts), [implement.yaml](../../.github/workflows/implement.yaml), [common.ts](../../agents/shared/common.ts), [brain: consumer-agents-config](../../brain/pages/consumer-agents-config.md), [brain: agent-tools-from-trusted-ref](../../brain/pages/agent-tools-from-trusted-ref.md) |

## 1. The change

**Today** — The agent loads only the plugins in `/opt/agent-plugins`. The "Remove repo-supplied agent settings" step deletes the workspace `.claude`, `.opencode` and `.agents/skills` before the agent runs, so skills a consumer commits to its own repo are never available.

**Proposed** — Skills in the consumer's repo on its default branch are read from git objects (like `.agents/config.yaml`), installed root-owned as one more generated plugin, and loaded by both `claude` and `opencode`. The agent prompts tell the agent to use a repo skill when its description fits the task.

**Why** — Consumers keep project-specific skills (conventions, domain workflows) in their repo, and the agents ignore them.

**Out of scope** — Skills added or changed on a PR branch (they load once merged to the default branch); repo `.claude/settings.json` and its `enabledPlugins` (consumers add plugins through `plugins:` in `.agents/config.yaml`).

## 2. Acceptance criteria

- [ ] Given a skill committed under a supported folder on the consumer's default branch, when any agent workflow runs on either harness, then the skill is installed under `/opt/agent-plugins`, listed in the manifest, and the agent can load it with the Skill tool.
- [ ] Given a PR that adds or edits a skill in those folders, when an agent runs on that PR, then the agent gets the default-branch version or none, never the PR's.
- [ ] Given a repo skill, when the agent's prompt is built, then it names the available repo skills and tells the agent to use one when it fits the task.
- [ ] Given a repo skill with a missing or invalid `SKILL.md`, when the install step runs, then the job fails before the agent starts and names the skill.
- [ ] Given a repo with no skills, when any agent workflow runs, then it behaves as today.
- [ ] Given a repo skill whose symlink points outside its skill folder, when the install step runs, then the job fails and names the skill.
- [ ] Existing behaviour still works: central plugins and `agent-skills` install as before, required-skill checks pass, and the remove step still deletes the workspace folders before the agent runs.

## Open questions

- [ ] **Agent:** Which repo folders count as skill sources? — default: `.claude/skills/` and `.agents/skills/`, plus `.opencode/skills/`; a skill name found in two folders fails the run.
- [ ] **Agent:** Generated plugin name and collisions with central skills on opencode (bare names) — default: reserve `repo-skills` like `agent-skills`; on opencode, a repo skill sharing a bare name with a required skill fails the run.
- [ ] **Agent:** Should consumers be able to turn this off? — default: no setting; a repo with no skills is unaffected.
