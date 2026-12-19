# Each agent installs only the plugins and skills it needs

| Field | Value |
| --- | --- |
| Status | Ready |
| Create date | 2026-12-19 |
| Change name | Per-agent plugin and skill sets, with consumer additions per overridden prompt |
| Related features | Plugin install ([#45](https://github.com/ScaleupCopilot/ai-sdlc-workflow/issues/45)); prompt overrides ([brain: per-repo-prompt-overrides](../../brain/pages/per-repo-prompt-overrides.md)); consumer-repo-skills ([#46](https://github.com/ScaleupCopilot/ai-sdlc-workflow/issues/46)) |
| Complexity | Medium — config parsing, the resolver, the install step and the required-skill check, across 9 workflows |
| Blast radius | Medium — an agent missing a plugin it needs stops at the required-skill check on every consumer repo |
| Links | [#47](https://github.com/ScaleupCopilot/ai-sdlc-workflow/issues/47), [agents-config.ts](../../agents/shared/agents-config.ts), [required-skills.ts](../../agents/shared/required-skills.ts), [brain: consumer-agents-config](../../brain/pages/consumer-agents-config.md) |

## 1. The change

**Today** — Every agent installs the same set: all of `REQUIRED_PLUGINS`, the consumer's `plugins:` extras, and the whole `agent-skills` plugin. A consumer that replaces or extends a prompt can't add a plugin or skill for just that agent.

**Proposed** — Each central prompt declares the plugins and skills it needs, and its workflow installs only those plus the consumer's global `plugins:`. A consumer that overrides a prompt in `.agents/prompts/<id>/` can declare extra plugins and required skills for that agent, read from the default branch like the rest of `.agents/`.

**Why** — Agents load plugins they never use, and a consumer's custom prompt can't get the skills it is written around.

**Out of scope** — Loading skills committed in the consumer's repo (consumer-repo-skills, #46).

## 2. Acceptance criteria

- [ ] Given no consumer overrides, when any agent workflow runs, then it installs only the plugins its prompt declares plus the consumer's global `plugins:`, and the step summary lists them. This includes the `agent-skills` plugin: each agent gets only the vendored and brain skills its prompt declares. Triage installs the union of `triage-format` and `triage-dedupe`.
- [ ] Given a prompt's declared skills, when the required-skill check runs, then it passes with only that agent's plugins installed (on both claude and opencode).
- [ ] Given `.agents/prompts/<id>/` with an override and extra plugins and skills on the default branch, when that agent runs, then those plugins are installed, the skills are checked and named in the prompt's "Required skills" block (also when `prompt.md` replaces the central prompt), and other agents don't get them.
- [ ] Given extra plugins or skills for an id with no `prompt.md` or `append.md`, a skill whose plugin isn't installed for that agent, or an invalid entry, when prepare runs, then it fails and names the file and entry.
- [ ] Given a PR that changes `.agents/prompts/<id>/`, when an agent runs on that PR, then it uses the default-branch declarations.
- [ ] Existing behaviour still works: the global `plugins:` list, replacing a required plugin by name, and `plugins: []`.

## Open questions

- [ ] **Agent:** Where do consumer per-agent additions live? — default: `.agents/prompts/<id>/config.yaml` with `plugins:` (the existing entry format) and `skills:` (`plugin:skill`), validated like the other override files.
- [ ] **Agent:** Does `append.md` alone allow additions, or only `prompt.md`? — default: either. With `prompt.md` the central prompt's own required skills are dropped (as the check does today) and only the consumer's declared skills are checked; with `append.md` alone the central skills stay and the consumer's are added.
- [ ] **Agent:** How does a central prompt declare its plugins? — default: derived from the plugins of its `REQUIRED_SKILLS`, with the SHA pins staying in a central plugin table; an agent with no skills (`verify`, `update-branch`) installs only the global `plugins:`.
- [ ] **Agent:** A per-agent plugin with the same name as a global or central one — default: it replaces that entry for that agent only, matching the global replace-by-name rule.
