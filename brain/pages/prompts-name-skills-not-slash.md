---
id: prompts-name-skills-not-slash
title: "Agent prompts name skills for the Skill tool, never as slash commands; plugins install with stdin closed"
category: decision
status: active
tags: [prompts, plugins, skills]
created: "2026-12-17T19:08:29"
updated: "2026-12-18T12:56:55"
---

<!-- compiled_truth -->
**Skills in prompts.** Sandcastle pipes each prompt into `claude --print` on stdin. Headless
Claude Code only expands a slash command when it is the very first thing in the input, and our
prompts start with `# TASK`, so `/ce-plan` and the like were plain text the model often ignored.
Prompts therefore say "Load the `<plugin>:<skill>` skill with the Skill tool and use it to ...",
using the plugin-qualified name (e.g. `compound-engineering:ce-work`, `ponytail:ponytail-review`).

**Plugin install.** `claude-plugins install` reads stdin. Inside the workflows'
`while read plugin ... done <<< "$PLUGINS"` loop it swallowed the remaining names, so only the
first plugin (ponytail) was ever installed in CI and compound-engineering, context7 and
mattpocock-skills were missing. Every install now runs `< /dev/null`; `workflows.test.ts` fails
any workflow that drops the redirect.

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
