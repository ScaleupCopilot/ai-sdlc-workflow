---
id: consumer-setup-command
title: Consumers adopt the agents with an npx setup command that writes managed shims pinned to a floating tag
category: decision
status: active
tags: [consumers, setup, releases]
created: "2026-12-16T14:27:13"
updated: "2026-12-16T14:27:13"
---

<!-- compiled_truth -->
## Decision
`npx github:ScaleupCopilot/ai-sdlc-workflow#v1 setup`, run inside a consumer repo, writes one wrapper workflow ("shim") per selected agent, seeds `.agents/` with starter files, creates every label in `setup/manifest.mjs`, and reports (and can ask for) the App, the `AGENT_APP_CLIENT_ID` variable and the two secrets.

- **Pin:** shims call `@v<major>` by default, or `@v<major>.<minor>` with `--pin minor`. The version comes from `package.json`, so a release must bump `version` and move both floating tags (see `docs/RELEASING.md`). The user chose this over pinning the exact `vX.Y.Z`.
- **Managed shims:** the first line is `# ai-sdlc-workflow-shim: <agent> sha256:<hash of the rest>`. An unchanged shim is regenerated or removed. An edited shim, or a hand-copied one with no marker, keeps its text, only its central `uses:` ref changes, and setup never removes it. The user chose this over "always overwrite unless --force".
- **Selection:** `agents:` in `.agents/config.yaml` (default: all). The resolver validates it but agents ignore it; only setup acts on it. Removing a name removes that agent's unedited shim on the next run.
- **README.md files** are allowed in `.agents/prompts/` and `.agents/prompts/<id>/` (the resolver skips them), so setup can explain the folder in place.
- **Plain `.mjs`, no build:** `npx github:` installs under `node_modules`, where Node won't strip TypeScript types and devDependencies (`tsx`) aren't installed. `tsc` checks the `.mjs` with `checkJs`.
- **Templates** live in `setup/templates/`. `workflows.test.ts` keeps them equal to the dogfood `agent-*.yaml` wrappers apart from the leading comment and the `uses:` line.

## Why
- One command replaces copying nine wrappers, creating `.agents/` and about a dozen labels by hand, where a missed step fails in hard-to-diagnose ways.
- Re-running after a release must not lose a repo's own edits, hence the hash marker instead of overwrite-or-skip.

## Gotchas
- Every `gh` call passes `--repo` for the repo resolved once at the start, so a fork or `upstream` clone can't send secrets to the wrong repo.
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
