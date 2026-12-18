---
title: Install skills into a repo independently - Plan
type: feat
date: 2026-12-18
origin: GitHub issue #38
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
execution: code
---

# Install skills into a repo independently (#38) - Plan

## Problem frame

The `setup` command (`setup/cli.mjs`, run via `npx 'github:ScaleupCopilot/ai-sdlc-workflow#v1' setup`)
prepares a consumer repo for the shared agents: it writes one wrapper workflow ("shim") per selected
agent, seeds `.agents/`, creates labels, and checks the GitHub App/variable/secrets. The two vendored
skills in `skills/` (`build-ticket`, `build-feature-map`) are **never** written into the consumer
repo by `setup` — they are copied onto the CI runner at agent-run time (e.g. `triage.yaml` /
`feature-map.yaml` copy `/opt/agent-code/skills/<name>` → `$HOME/.claude/skills/<name>`).

This issue adds a way for a consumer to install the vendored skills **into their own repo**, on
their own, without running (or re-running) the full workflow setup — e.g. so their own interactive
Claude Code sessions can use them.

## Scope

- **In scope:** a new mode of `setup` that copies the skills in `skills/` into the target repo and
  does nothing else; packaging the `skills/` directory so it ships with the npx install; tests; docs.
- **Out of scope (per the issue):** changing how the existing workflow install behaves. A normal
  `setup` run must behave exactly as before and must **not** start installing skills.

## Decisions

1. **Flag on `setup`, runnable on its own.** Add a `--skills-only` boolean flag to `setup`. When set,
   the command finds the repo root, copies the skills into it, prints a summary, and returns — it does
   **not** write shims, seed `.agents/`, create labels, or check the App/secrets. A normal run (no
   flag) is unchanged and installs no skills.
2. **Install all skills under `skills/`.** Discover every sub-directory of `skills/` that contains a
   `SKILL.md` and install all of them. No hardcoded list, so a future vendored skill is picked up
   automatically.
3. **Destination: `.claude/skills/<skill>/` in the consumer repo.** This is where Claude Code
   discovers project-scoped skills, mirroring how the agents install them into
   `$HOME/.claude/skills/<skill>/` at runtime.
4. **Refresh on re-run (overwrite vendored content).** Skill files are compared by content and
   written as `create`/`update`/`unchanged`. Re-running upgrades a repo's skills to the installed
   version. These are vendored upstream artifacts, not consumer-owned config. `--dry-run` plans
   without writing.
5. **`--skills-only` needs no GitHub.** It is a pure local file copy, so it skips `resolveRepo`,
   `checkRef`, label and readiness checks, the gh runner, and the central-repo guard. It works
   offline and without the App installed.

## Units of work

1. **Ship `skills/` with the npx package** — `package.json`: add `"skills/"` to the `files`
   whitelist. Without this, an `npx github:…` install excludes `skills/` and `--skills-only` finds
   nothing to copy. Verify with `npm pack --dry-run`.
2. **Skill planning/listing** — `setup/files.mjs`: `skillsSourceDir()`, `listSkills(srcDir)` (sub-dirs
   with a `SKILL.md`), `planSkills(repoDir, srcDir)` (recursive walk → `Action[]` targeting
   `.claude/skills/<skill>/<relpath>`, each `create`/`update`/`unchanged` by content compare). Reuse
   the existing `Action` type and `applyFiles`.
3. **Wire the flag** — `setup/cli.mjs`: `parseOptions` adds `"skills-only"`; `main` short-circuits on
   `options.skillsOnly` after `gitTopLevel(cwd)`, runs `planSkills` → (unless `--dry-run`)
   `applyFiles` → prints a `Skills` summary with `actionLine`, then returns — before `resolveRepo`.
4. **Docs** — `docs/CONSUMER-SETUP.md`, `docs/SETUP.md`, and the `USAGE` string in `cli.mjs`.
5. **Tests** — `setup/skills.test.ts` (new) for `listSkills`/`planSkills`/`applyFiles`; extend
   `setup/cli.test.ts` for `--skills-only`, `--skills-only --dry-run`, the no-gh promise, and the
   normal-run out-of-scope guard; add a `parseOptions` case.

## Risks

- **Packaging (primary).** `package.json#files` gates the npx-from-git install; `skills/` is omitted
  today, so without Unit 1 the feature silently copies nothing. Confirm with `npm pack --dry-run`.
- **Overwrite semantics.** Decision 4 overwrites edited skill files on re-run; acceptable because
  these are vendored upstream artifacts.
- **`install-central.sh` unaffected.** It copies `skills/` from the checkout, not the packed package.
