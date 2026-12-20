---
id: per-agent-plugin-sets
title: "Each agent installs only the plugins and skills its prompts need; consumers add per agent in .agents/prompts/<id>/config.yaml"
category: decision
status: active
tags: [plugins, skills, consumers, prompts]
created: "2026-12-20T16:58:55"
updated: "2026-12-20T17:11:27"
---

<!-- compiled_truth -->
## Decision
Each agent's install step (`install-plugins.ts <prompt-id>[,<prompt-id>]`) installs only what its prompts need, computed by `selectInstall()` in `agents/shared/agent-plugins.ts`:
- the central plugins used by the prompts' `REQUIRED_SKILLS` plus `INSTALLED_EXTRAS` (plugins and agent-skills skills installed but not required);
- every global `plugins:` extra (unchanged: extras stay global);
- the consumer's per-prompt `plugins:` from `.agents/prompts/<id>/config.yaml`, each replacing a same-name entry for that agent only.

`agent-skills` holds only the skills the prompts declare, plus `brain-page` whenever brain is on, because the `brain` command on PATH runs `agent-skills/skills/brain-page/bin/brain.mjs`. Triage installs the union of `triage-format` and `triage-dedupe`.

`INSTALLED_EXTRAS` (judgement calls, not in the issue text):
- `ponytail` plugin on implement, implement-pr and bug-fix only: the user decided ponytail mode (its claude-only SessionStart hook) belongs on code-writing agents, not plan. Review gets ponytail anyway for its `ponytail-review` skill.
- `find-docs` on plan, implement, implement-pr, bug-fix and review: no prompt names it, but dropping it would remove Context7 docs lookup from the code agents.

Consumer additions: `.agents/prompts/<id>/config.yaml` with `plugins:` (the global entry form) and `skills:` (`<plugin>:<skill>`). The resolver reads it from the default branch, checks it in prepare (needs a prompt.md or append.md beside it; each skill's plugin must be installed for that agent: resolved plugin list, its own plugins, agent-skills or repo-skills) and stores it as `prompts` in agents-config.json. A declared skill from a central plugin pulls that plugin in for that agent. Declared skills are checked by check-required-skills and named in the "Required skills" block; a replacement prompt.md drops the central skills but keeps the declared ones. Central plugins stay installed for a replaced prompt.

## Why
- An outage of one plugin repo now stops only the agents that use it, and runs load less.
- A consumer's custom prompt can get the skills it is written around without giving them to every agent.

## Watch for
- A central prompt that starts using a new skill must add it to `REQUIRED_SKILLS` (or `INSTALLED_EXTRAS` if optional), or the agent won't have it.
- `workflows.test.ts` checks each workflow passes the same id(s) to install-plugins.ts and check-required-skills.ts; the shared-step drift check blanks that argument.


## Timeline

- time: 2026-12-20T16:58:55
  kind: decision
  summary: "Created this page: Each agent installs only the plugins and skills its prompts need; consumers add per agent in .agents/prompts/<id>/config.yaml"
  source: "issue #47"
  affects: [per-agent-plugin-sets]

- time: 2026-12-20T16:58:55
  kind: decision
  summary: initial decision
  source: "issue #47"
  affects: [per-agent-plugin-sets]

- time: 2026-12-20T17:11:27
  kind: decision
  summary: "A repo's committed copy of a built-in skill (find-docs, build-ticket, brain-*) is still skipped, but every agent then installs the workflow's pinned copy (repoSkillCopies in agents-config.json), so per-agent selection never removes a skill the repo chose to have."
  affects: [per-agent-plugin-sets]
