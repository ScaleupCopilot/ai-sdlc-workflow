---
id: github-app-identity
title: "Agents act on GitHub as the ai-sdlc-workflow GitHub App, not GITHUB_TOKEN or a PAT"
category: decision
status: active
tags: [security, github]
created: "2026-12-15T10:13:52"
updated: "2026-12-15T17:18:10"
---

<!-- compiled_truth -->
## Decision
Every agent workflow acts on GitHub as a GitHub App named **`ai-sdlc-workflow`**. Its comments, PRs, labels, pushes and commits show as `ai-sdlc-workflow[bot]`. Each job mints a short-lived installation token (`actions/create-github-app-token`, authenticated with the App's **Client ID**, stored as the variable `AGENT_APP_CLIENT_ID`; the key is the secret `AGENT_APP_PRIVATE_KEY`).

## Alternatives rejected
- **`GITHUB_TOKEN`**: events it creates don't trigger other workflows, and the pipeline depends on chaining (implement adds `agent:review`; agent pushes must start CI). See [[label-driven-pipeline]].
- **Personal access token**: actions get credited to a person, and a long-lived token would be exposed to every step.

## Details and consequences
- The token expires after about an hour, so a **second token is minted after the agent step** for push and comment steps.
- One token can't span two owners. The feature-map and triage jobs mint a separate read-only token for `ScaleupCopilot/sdlc-skills` (08adbf4).
- The bot user ID is looked up at run time, so renaming the App needs no workflow change. (It was renamed from `sdlc-agent` to `ai-sdlc-workflow` in 4e16b30.)
- The first rollout was reverted and re-landed (044ab98 → 57e91c8) after hardening of token handling.
- Works together with [[no-token-in-agent-step]].


## Timeline

- time: 2026-12-15T10:13:52
  kind: decision
  summary: "Created this page: Agents act on GitHub as the ai-sdlc-workflow GitHub App, not GITHUB_TOKEN or a PAT"
  source: "docs/SETUP.md; git log (57e91c8, 8db6655, 4e16b30)"
  affects: [github-app-identity]

- time: 2026-12-15T10:13:52
  kind: decision
  summary: captured from project history at bootstrap
  source: "docs/SETUP.md; git log (57e91c8, 8db6655, 4e16b30)"
  affects: [github-app-identity]

- time: 2026-12-15T17:18:10
  kind: decision
  summary: "Wrappers grant only contents: read: the built-in token only checks code out, every write uses the App token, so the App permissions (not workflow permissions) bound what agents can do."
  source: "issue #4"
  affects: [github-app-identity]
