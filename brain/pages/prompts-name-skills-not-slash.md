---
id: prompts-name-skills-not-slash
title: "Agent prompts name skills for the Skill tool, never as slash commands; plugins install with stdin closed"
category: decision
status: active
tags: [prompts, plugins, skills]
created: "2026-12-17T19:08:29"
updated: "2026-12-19T14:14:09"
---

<!-- compiled_truth -->
**Skills in prompts.** Sandcastle pipes each prompt into `claude --print` on stdin. Headless
Claude Code only expands a slash command when it is the very first thing in the input, and our
prompts start with `# TASK`, so `/ce-plan` and the like were plain text the model often ignored.
Prompts therefore say "Load the `<plugin>:<skill>` skill with the Skill tool and use it to ...".
Since issue #29 every reference is dual-form: "`compound-engineering:ce-work` skill (just
`ce-work` if skills aren't prefixed by plugin)". opencode loads plugin skills from their folders
and names them bare, and one wording has to work on both harnesses. `prompts.test.ts` fails any
prompt that names a required skill without that wording, or that tells the agent to carry on,
fall back, or read a skill file by path when the skill won't load. See
[[harness-setting-and-agent-factory]].

**Plugin loading (#45).** `claude-plugins` was dropped: it cloned marketplaces and set
`enabledPlugins` but never wrote Claude Code's install records, so no plugin ever loaded in CI
(earlier `< /dev/null` and `--setting-sources` fixes were necessary but not sufficient). Now a
trusted step (`agents/shared/install-plugins.ts`) fetches each plugin from its public marketplace
repo, before sudo is dropped, into root-owned `/opt/agent-plugins/<name>` plus `manifest.json`.
`agent()` passes one `--plugin-dir` per plugin and `--setting-sources project,local`; opencode
gets the skill folders in `skills.paths`. The brain skills, `build-ticket` and
`build-feature-map` ship as a generated `agent-skills` plugin.

**Required skills fail visibly.** `agents/shared/required-skills.ts` maps each prompt id to its
`plugin:skill` list. A "Check required skills" step fails before the consumer setup command when
one is missing (skipped only when the consumer replaced that prompt.md). `resolvePrompt` appends
a code-owned "Required skills" block; if a skill won't load, the agent writes
`skill-unavailable.txt` and `assertSkillsLoaded()` fails the run before extraction or publish.
Agents must never improvise without their skill.

**Plan agent.** It runs `ce-plan` in its pipeline mode (no questions, no hand-off). The plan
file ce-plan writes is discarded with the runner, so the plan reaches the issue only as the
comment, capped under 60,000 characters (the comment check rejects over 65,536).

Related: [[label-driven-pipeline]], [[consumer-agents-config]].


## Timeline

- time: 2026-12-17T19:08:29
  kind: decision
  summary: "Created this page: Agent prompts name skills for the Skill tool, never as slash commands; plugins install with stdin closed"
  source: "chat 2026-12-17; plan run 50185999460"
  affects: [prompts-name-skills-not-slash]

- time: 2026-12-17T19:08:29
  kind: decision
  summary: "Prompts load skills by qualified name via the Skill tool; claude-plugins install reads < /dev/null"
  source: chat 2026-12-17
  affects: [prompts-name-skills-not-slash]

- time: 2026-12-18T12:56:55
  kind: decision
  summary: "Installed plugins still did not LOAD: headless 'claude --print' reads no filesystem settings unless --setting-sources names them, so enabledPlugins and the personal skills dir were skipped. The agent() factory now wraps buildPrintCommand to inject --setting-sources user,project,local (claude harness only; opencode has no such flag)."
  source: "issue #37; chat 2026-12-18"
  affects: [prompts-name-skills-not-slash]

- time: 2026-12-18T16:23:05
  kind: decision
  summary: "Prompts now give each skill in dual form, qualified then bare, because opencode may load plugin skills without the plugin prefix (issue #29, OQ2)"
  source: "issue #29"
  affects: [prompts-name-skills-not-slash]

- time: 2026-12-19T13:16:52
  kind: evidence
  summary: "claude-plugins@0.2.0 never makes plugins loadable: it clones the marketplace and sets enabledPlugins but writes no plugins/installed_plugins.json or plugins/cache, so Claude Code ignores every plugin even with stdin closed and --setting-sources set. Native loading via --plugin-dir works headless. Ticket docs/planning/2026-12-19-agent-plugins-never-load.md (#45)."
  source: "plan run 50517528056; local repro 2026-12-19"
  affects: [prompts-name-skills-not-slash]

- time: 2026-12-19T13:16:52
  kind: decision
  summary: "Fix (#45): plugins are fetched by a trusted step into root-owned /opt/agent-plugins; claude loads them with --plugin-dir, opencode via skills.paths. Each agent checks its required skills before setup and fails visibly (skill-unavailable.txt) instead of improvising. Prompts keep the two-form skill name because opencode names skills bare. Ships as v2.0.0, plus a v1.x patch that removes the carry-on fallbacks."
  source: docs/plans/2026-12-19-1302-fix-agent-plugins-and-skills-plan.md
  affects: [prompts-name-skills-not-slash, consumer-agents-config]

- time: 2026-12-19T13:52:55
  kind: decision
  summary: "claude-plugins replaced by a root-owned plugin install loaded via --plugin-dir / skills.paths; required skills checked and fail visibly"
  source: "issue #45"
  affects: [prompts-name-skills-not-slash]

- time: 2026-12-19T14:14:09
  kind: decision
  summary: "Install keeps the manifest and Claude's --plugin-dir loading in step: when a marketplace entry's skills resolve to a different set than plugin.json's (else skills/), the staged plugin.json gets the entry's list. Chosen over failing staging because the pinned default marketplaces could not all be checked offline. Plugin roots must also realpath inside their fetched repo."
  source: "code review 20261219-140310 findings #3, #5"
  affects: [prompts-name-skills-not-slash]
