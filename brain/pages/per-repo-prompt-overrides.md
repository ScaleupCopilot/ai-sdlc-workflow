---
id: per-repo-prompt-overrides
title: "Consumers override task prompts from .agents/prompts on the default branch, through the settings path"
category: decision
status: active
tags: [prompts, security, consumers]
created: "2026-12-16T12:11:28"
updated: "2026-12-20T16:58:55"
---

<!-- compiled_truth -->
## Decision
A consumer repo may add `.agents/prompts/<id>/append.md` (added after the central task prompt under "Project-specific instructions") and/or `prompt.md` (replaces it). Ids are one per task prompt: `implement`, `bug-fix`, `review`, `verify`, `implement-pr`, `update-branch`, `plan`, `feature-map`, `triage-format`, `triage-dedupe`. Extraction prompts are never overridable (tied to the output schemas).

Overrides ride the existing settings path, not a separate `/opt/agent-prompts` + `PROMPT_OVERRIDES_DIR` (the issue's first design): `resolve-config.ts` reads them from `origin/<default>` git objects and writes flat `agent-prompt.<id>.<file>.md` files (flat because `handoff.sh` only carries top-level files); the agent job installs them root-owned into `AGENTS_CONFIG_DIR`. `resolvePrompt()` in `agents/shared/prompts.ts` builds each run's prompt into a temp file.

## Why
- Same trust properties as [[consumer-agents-config]]: a PR can't pick its own prompts, and the copy is root-owned before PR code runs. One path instead of two.
- Structural mistakes (unknown id, extra file, symlink, empty, > 64 KiB) fail prepare for every agent, like an unknown config key, so a typo never silently runs the central prompts. A replacement missing a script's required placeholders fails only that agent at start, so one bad override doesn't stop the others.

## Rules worth remembering
- Shell blocks (`` !`cmd` ``) are allowed in overrides, like the central prompts. The command text is trusted (default branch) but it runs in the PR-head checkout, so its **output** is PR-controlled. Docs tell consumers to read files with `git show origin/<default>:path`, never the working tree.
- Sandcastle treats every `{{ name }}` as a placeholder with no escape.
- Each script declares its required placeholders next to `promptArgs`; `prompt-args.test.ts` checks them against the central prompts.

## Open follow-up
Agent pushes are not yet fenced from `.agents/prompts/` (only `.github/` is, per [[agents-never-push-github-dir]]). A steered agent could land a lasting override through a merged bot PR; merge review is the control today.


## Timeline

- time: 2026-12-16T12:11:28
  kind: decision
  summary: "Created this page: Consumers override task prompts from .agents/prompts on the default branch, through the settings path"
  source: "issue #6; docs/plans/2026-12-16-1149-feat-per-repo-prompt-overrides-plan.md"
  affects: [per-repo-prompt-overrides]

- time: 2026-12-16T12:11:28
  kind: decision
  summary: initial decision
  source: "issue #6"
  affects: [per-repo-prompt-overrides]

- time: 2026-12-16T12:22:01
  kind: decision
  summary: "Overrides (prompt.md and append.md) may use only the central prompt's placeholders plus sandcastle's SOURCE_BRANCH/TARGET_BRANCH. resolvePrompt rejects any other name at agent start, naming the file, so triage's dedupe override can't fail after the format run has already run. Found in code review."
  source: "issue #6 code review"
  affects: [per-repo-prompt-overrides]

- time: 2026-12-16T14:27:13
  kind: decision
  summary: "README.md at .agents/prompts/ and .agents/prompts/<id>/ is now skipped by the resolver instead of failing every agent, so the setup command can explain the folder in place. Any other extra file still fails."
  source: "issue #7"
  affects: [per-repo-prompt-overrides, consumer-setup-command]

- time: 2026-12-17T16:43:31
  kind: decision
  summary: "Renamed the explore agent to plan: its prompt id is now plan (.agents/prompts/plan/)."
  source: "issue #32"
  affects: [per-repo-prompt-overrides]

- time: 2026-12-20T16:52:05
  kind: decision
  summary: "Four large placeholders now carry a file PATH, not inline content: DIFF_TO_MAIN->DIFF_PATH, PR_COMMENTS_JSON->PR_COMMENTS_PATH, ISSUE_BODY->ISSUE_BODY_PATH, ISSUE_CONTEXT->ISSUE_CONTEXT_PATH. The agent reads the file, so a big diff/issue can't overflow opencode's 128 KiB argv limit (opencode passes the whole prompt as one arg; claude/codex/pi/cursor use stdin). Old inline names keep resolving for one release via RENAMED_PLACEHOLDERS in prompts.ts (required satisfied by old-or-new name, old names stay allowed, deprecation ::warning::); scripts pass both the path and the old inline value so old-name overrides substitute as before. Removed next release -> old name then errors naming the replacement."
  source: "issue #30; docs/plans/2026-12-20-feat-pass-large-prompt-context-as-files-plan.md"
  affects: [per-repo-prompt-overrides]

- time: 2026-12-20T12:27:57
  kind: note
  summary: "Consumer repo skills (#46) ride the same settings path: repo-skills.json in AGENTS_CONFIG_DIR; see repo-skills-from-default-branch."
  source: "issue #46"
  affects: [per-repo-prompt-overrides, repo-skills-from-default-branch]

- time: 2026-12-20T16:58:55
  kind: decision
  summary: "A prompt folder may now hold config.yaml (plugins: and skills:) adding plugins and required skills for that agent only; needs a prompt.md or append.md beside it. A replacement prompt.md now drops only the central skills: its declared skills are still checked and named in the Required skills block. See per-agent-plugin-sets."
  source: "issue #47"
  affects: [per-repo-prompt-overrides, per-agent-plugin-sets]
