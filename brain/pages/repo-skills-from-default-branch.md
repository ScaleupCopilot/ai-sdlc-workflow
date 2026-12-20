---
id: repo-skills-from-default-branch
title: Consumer repo skills load from the default branch as a generated repo-skills plugin
category: decision
status: active
tags: [security, skills, consumers]
created: "2026-12-20T12:27:56"
updated: "2026-12-20T12:27:56"
---

<!-- compiled_truth -->
## Decision
Skills a consumer commits under `.claude/skills/`, `.agents/skills/` or `.opencode/skills/` reach every agent. `agents/shared/read-repo-skills.ts` reads them in the **prepare** job from `origin/<default>` git objects (never the working tree, which is the PR head on review/implement-pr), validates them, and the resolver writes one `repo-skills.json` (files base64, symlinks already resolved) next to `agents-config.json`. The agent job installs it root-owned into `AGENTS_CONFIG_DIR` with the other settings; `install-plugins.ts` generates the `repo-skills` plugin from it in `/opt/agent-plugins`; `resolvePrompt()` adds a "Repository skills" block listing them (on replacement prompts too). The workspace-removal step is unchanged.

## Why
- Same trust shape as [[consumer-agents-config]] and [[per-repo-prompt-overrides]]: a PR can't plant or edit a skill its own run loads (v2's rule that nothing loads from a PR-writable path).
- One JSON file, not a tarball or a tree: `handoff.sh` carries only top-level files, and JSON avoids extracting an archive as root. The installer re-checks every path.

## Rules worth remembering
- SKILL.md needs frontmatter `name` (= folder name, `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 64) and `description`; both harnesses' rules, so a skill can't silently fail to load on opencode.
- In-skill symlinks are dereferenced; one leaving the skill folder fails. A skills folder may be a symlink to another supported folder (read once).
- A name in two folders fails; any mistake fails prepare for every agent, naming the skill. Total 2 MiB cap.
- **Repo copies of `agent-skills` skills are skipped** (vendored `build-ticket`/`build-feature-map`/`find-docs`, `brain-*` when brain is on). `setup --skills-only` (#38) puts those in `.claude/skills/`; loading them would collide by bare name on opencode and fail the required-skill check.
- No opt-out setting (issue default). `repo-skills` is a reserved plugin name.

## Open follow-up
Agent pushes are not fenced from the skill folders (only `.github/`), same gap as prompt overrides: a steered agent could land a lasting skill through a merged bot PR.


## Timeline

- time: 2026-12-20T12:27:56
  kind: decision
  summary: "Created this page: Consumer repo skills load from the default branch as a generated repo-skills plugin"
  source: "issue #46"
  affects: [repo-skills-from-default-branch]

- time: 2026-12-20T12:27:56
  kind: decision
  summary: initial decision
  source: "issue #46"
  affects: [repo-skills-from-default-branch]
