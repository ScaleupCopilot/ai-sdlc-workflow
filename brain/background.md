---
slug: background
title: Project background
role: project background
updated: "2026-12-15T10:13:09"
---

# Project background

## Why this exists

A set of Claude Code agents that carry GitHub issues and PRs through the SDLC: triage, explore, implement, review, verify, update-branch and the feature map. GitHub labels drive them and they run in GitHub Actions. They were built inside `roughley/startup-sourcing` and moved here (with history, Dec 2026) so **other projects can reuse them** instead of copying fixes into each repo by hand. See [[central-agents-repo-migration]].

## Goals

- One central, versioned home for the agent code, the agent tools and (soon) the reusable workflows. Consumers pin a `v*` tag.
- Keep the security invariants intact across the move: no GitHub token next to the agent ([[no-token-in-agent-step]]), and tools and code loaded from a trusted ref ([[agent-tools-from-trusted-ref]]).
- Make the agents usable by repos that differ from startup-sourcing (default branch, language and setup command, model, prompts).

## Target users

- **Low confidence: needs confirmation.** Today: maintainers of `roughley/startup-sourcing`, the first consumer. Next: other repos under `roughley` / `ScaleupCopilot` that want the same agent pipeline. It is not clear whether this is meant to serve outside users.

## Non-goals

- Changing agent behaviour during the migration (stated in `migrate-startup-sourcing`).
- Letting consumers override `extraction.md` (it is tied to the output schemas).
- Agents closing issues or merging PRs: dedupe is comment-only, and a human decides.

## Open questions

- Public or private repo? (The ticket defaults to private.)
- Is support for outside users (beyond roughley/ScaleupCopilot repos) in scope?
