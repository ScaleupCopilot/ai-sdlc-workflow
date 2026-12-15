---
slug: stack
title: Tech stack
role: tech-stack choices
updated: "2026-12-15T10:12:52"
---

# Tech stack

| Domain | Choice | Rationale |
|---|---|---|
| Agent runtime | Claude Code via `@ai-hero/sandcastle` (`claudeCode("claude-opus-4-8")`, `noSandbox()`) | Sandcastle wraps Claude Code runs, sessions, commit tracking and typed output. The model is hard-coded in `agents/shared/common.ts` until `consumer-agents-config` makes it configurable. |
| Language | TypeScript, ESM (`"type": "module"`), run directly with `tsx` | No build step. `tsc --noEmit` is only a type-check (`module: preserve`, `moduleResolution: bundler`). |
| Structured output | Standard Schema (`@standard-schema/spec`), Zod-style schemas | Validates the extraction pass. See [[produce-then-extract]]. |
| Tests | `node:test` via `tsx --test 'agents/**/*.test.ts'`; bash tests with stub `gh` for agent-tools | Pure helpers are unit-tested. Agent runs are not. |
| Shell tooling | bash + `jq` 1.6+, `gh` CLI wrapped by `gh-retry.sh` | Retries transient GitHub failures with backoff. |
| Runtime | Node 22+ | `engines` in `package.json`. CI uses Node 22. |
| CI | GitHub Actions (`.github/workflows/ci.yaml`) | Type-check plus both test suites on push to `main`, `v*` tags and PRs. Runs on `main` and tags are never cancelled, so every pinnable commit has a finished run. |
| GitHub identity | GitHub App `ai-sdlc-workflow` | See [[github-app-identity]]. |
| Distribution | Release tags (`v1.0.0`…) that consumers pin | See [[central-agents-repo-migration]]. |
