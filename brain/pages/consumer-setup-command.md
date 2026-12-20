---
id: consumer-setup-command
title: Consumers adopt the agents with an npx setup command that writes managed shims pinned to a floating tag
category: decision
status: active
tags: [consumers, setup, releases]
created: "2026-12-16T14:27:13"
updated: "2026-12-20T17:36:39"
---

<!-- compiled_truth -->
## Decision
`npx github:ScaleupCopilot/ai-sdlc-workflow#v1 setup`, run inside a consumer repo, writes one wrapper workflow ("shim") per selected agent, seeds `.agents/` with starter files, creates every label in `setup/manifest.mjs`, and reports (and can ask for) the App, the `AGENT_APP_CLIENT_ID` variable and the two secrets: `AGENT_APP_PRIVATE_KEY` and the chosen harness's agent secret (`CLAUDE_CODE_OAUTH_TOKEN` or `OPENCODE_API_KEY`; see [[setup-cli-harness-choice]]).

- **Pin:** shims call `@v<major>` by default, or `@v<major>.<minor>` with `--pin minor`. The version comes from `package.json`, so a release must bump `version` and move both floating tags (see `docs/RELEASING.md`). The user chose this over pinning the exact `vX.Y.Z`.
- **SHA pins are kept:** a shim whose central refs are all commit SHAs is skipped on a run without `--ref` ("pinned to a commit; pass --ref to change it"). Only an explicit `--ref` moves it, so a Dependabot-maintained exact pin is never silently loosened to a floating tag.
- **Managed shims:** the first line is `# ai-sdlc-workflow-shim: <agent> sha256:<hash of the rest>`. An unchanged shim is regenerated or removed. An edited shim, or a hand-copied one with no marker, keeps its text, only its central `uses:` ref changes, and setup never removes it. The user chose this over "always overwrite unless --force".
- **Selection:** `agents:` in `.agents/config.yaml` (default: all). The resolver validates it but agents ignore it; only setup acts on it. Removing a name removes that agent's unedited shim on the next run.
- **README.md files** are allowed in `.agents/prompts/` and `.agents/prompts/<id>/` (the resolver skips them), so setup can explain the folder in place.
- **Plain `.mjs`, no build:** `npx github:` installs under `node_modules`, where Node won't strip TypeScript types and devDependencies (`tsx`) aren't installed. `tsc` checks the `.mjs` with `checkJs`.
- **Templates** live in `setup/templates/`. `workflows.test.ts` keeps them equal to the dogfood `agent-*.yaml` wrappers apart from the leading comment and the `uses:` line.
- **Exit code:** 1 when any label, variable or secret setup tried to set failed; the summary still prints. Closed input at a prompt skips the rest of the questions.

## Why
- One command replaces copying nine wrappers, creating `.agents/` and about a dozen labels by hand, where a missed step fails in hard-to-diagnose ways.
- Re-running after a release must not lose a repo's own edits, hence the hash marker instead of overwrite-or-skip.

## Gotchas
- The repo is resolved once, then every `gh` call passes `--repo` for it. When `git remote -v` names more than one repo (a fork with `upstream`), bare `gh repo view` may pick the upstream, so setup uses `gh repo set-default` if set and otherwise stops and asks for `--repo owner/name`.
- A user's `gh` token can't read `/user/installations`; the App check matches org installations by the `AGENT_APP_CLIENT_ID` value and reports "unknown" for personal-account repos and selected-repo installs.


## Timeline

- time: 2026-12-16T14:27:13
  kind: decision
  summary: "Created this page: Consumers adopt the agents with an npx setup command that writes managed shims pinned to a floating tag"
  source: "issue #7; docs/plans/2026-12-16-1356-feat-consumer-setup-command-plan.md"
  affects: [consumer-setup-command]

- time: 2026-12-16T14:27:13
  kind: decision
  summary: initial decision
  source: "issue #7"
  affects: [consumer-setup-command]

- time: 2026-12-16T14:51:58
  kind: decision
  summary: "Keep SHA pins without --ref; choose the repo with --repo when remotes point at several repos"
  source: "PR #26 code review"
  affects: [consumer-setup-command]

- time: 2026-12-16T14:51:58
  kind: reversal
  summary: "Re-runs without --ref no longer rewrite SHA-pinned shims to the floating tag; a fork checkout needs --repo or a gh default repo"
  source: "PR #26 code review"
  affects: [consumer-setup-command]

- time: 2026-12-17T16:43:36
  kind: decision
  summary: "Renaming an agent (explore -> plan, issue #32) gets no setup support: setup still never deletes orphan shims, labels or .agents/prompts folders, and has no alias for the old name. With only two consumer repos, the owner chose a hand-run checklist in docs/CONSUMER-SETUP.md ('Moving from explore to plan') instead. A rename is breaking under a floating @v1: an old shim calls a workflow that no longer exists, and a stale agents: entry fails every agent and setup itself."
  source: "issue #32 comments"
  affects: [consumer-setup-command]

- time: 2026-12-18T13:52:41
  kind: decision
  summary: "setup --skills-only copies the vendored skills/ into the consumer repo's .claude/skills/ and stops: no shims, no .agents/, no labels, no GitHub (works offline, no App/token). Re-run refreshes (overwrites) the skill files, since they are vendored upstream copies, unlike the create-once .agents/ starters. skills/ was added to package.json#files so the npx-from-git install ships it; without that the copy finds nothing. A normal setup run still installs no skills (out-of-scope guard)."
  source: "issue #38"
  affects: [consumer-setup-command]

- time: 2026-12-19T14:35:14
  kind: decision
  summary: "Re-running setup at #v2 migrates an existing .agents/config.yaml plugins: list (the only edit setup makes to an existing config): the three former required IDs are deleted, context7 is rewritten to the new form, and a list left holding only the former defaults loses the key so the central SHA pins apply; plugins: [] when only required ones were listed; unknown @ IDs and flow lists are left with a warning. Line-based, comment-preserving, idempotent."
  source: "issue #45"
  affects: [consumer-setup-command]

- time: 2026-12-20T17:36:39
  kind: decision
  summary: The agent secret setup checks now depends on the harness
  source: "PR #60"
  affects: [consumer-setup-command]
