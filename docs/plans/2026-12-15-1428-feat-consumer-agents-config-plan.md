---
title: Consumer .agents config - Plan
type: feat
date: 2026-12-15
origin: docs/ai-sdlc-migration/2026-12-14-consumer-agents-config.md
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: legacy-requirements
execution: code
---

# Consumer .agents config - Plan

## Goal Capsule

- **Objective:** A repo whose default branch is not `main`, or that does not use npm, can run the agents with its own coding standards, model, plugins and brain setting, and a PR cannot change those settings for its own run.
- **Means:** A config resolver in `agents/shared/` reads `.agents/` from the default-branch git ref. It hands the agent scripts a JSON file and hands the workflows step outputs (KTD1, KTD2).
- **Authority:** The issue's acceptance criteria (origin doc) win on behaviour. KTDs win on mechanism. Units override neither.
- **Scope this pass (user decision, 2026-12-15):** The agent-code half only. The workflow YAML does not exist in this repo until #4 (`reusable-agent-workflows`) lands. This plan delivers the code and documents the contract #4 wires in. Issue #5 stays open until then.
- **Stop conditions:** Stop and ask if a change would need a GitHub token in the agent step, or would make an agent read config from the PR working tree.
- **Execution profile:** Test-first for the parser and resolver. Prompt edits are verified by a placeholder check and by type-check.

---

## Product Contract

### Summary

Add a consumer-owned `.agents/` folder: `CODING_STANDARDS.md` and an optional `config.yaml` with `setup`, `model`, `plugins` and `brain`. A resolver reads both from the default branch, checks the config, and writes the resolved settings. Agent scripts and prompts stop hard-coding `main`, `claude-opus-4-8` and `.sandcastle/CODING_STANDARDS.md`.

### Problem Frame

The agents assume `startup-sourcing`: branch `main`, `npm install`, `.sandcastle/CODING_STANDARDS.md`, model `claude-opus-4-8`, a fixed plugin list, and the brain tools. A Python-only repo, or a repo whose default branch is not `main`, can't use them unchanged (see origin: docs/ai-sdlc-migration/2026-12-14-consumer-agents-config.md).

### Requirements

**Config file**

- R1. `.agents/config.yaml` is optional. Its keys are `setup` (string), `model` (string), `plugins` (list of strings) and `brain` (boolean). Every key is optional.
- R2. A missing file, or a missing key, gets the default: no setup command, model `claude-opus-4-8`, today's four plugins, brain on.
- R3. An invalid config fails the run with an error that names the bad field. Unknown keys are invalid.
- R4. The config and `CODING_STANDARDS.md` are read from the default branch, never from the PR head or the working tree.

**Agent behaviour**

- R5. The base branch is the repo's default branch (`github.event.repository.default_branch`). It is used for `rev-list` commit counts, diffs, and the "created from" line in prompts.
- R6. The agent runs on the configured model.
- R7. When `.agents/CODING_STANDARDS.md` exists on the default branch, the prompts point the agent at it. When it is missing, the prompts don't mention it.
- R8. When `brain: false`, prompts don't tell the agent to use the `brain` CLI.

**Workflow contract (delivered as outputs and docs; wired by #4)**

- R9. The resolver emits `setup`, `plugins`, `brain` and `base_branch` as step outputs, so the workflows can run the setup command (or skip project install), install the configured plugins, install brain only when on, and check out and open PRs against the base branch. The model is not a step output. Only the agent scripts use it.

### Key Decisions

- **Ship the agent-code half before #4.** The workflows that hold `npm install`, plugins, brain and PR base are not in this repo yet. Governs R9. (session-settled: user-directed — chosen over doing #4 first or doing #4 and #5 together: unblocks #5's code now; #4 wires it.)
- **Missing `setup` runs no project install.** A new consumer may not use npm. `startup-sourcing` sets `setup: npm install` in #8. Governs R2. (see origin)
- **`CONTEXT.md`, `docs/adr/` and `docs/plans/` stay "if present" conventions with no config keys.** Governs R7. (see origin)

### Acceptance Examples

- AE1. **Covers R4.** Given the default branch has `model: a` and the PR head has `model: b`, when the resolver runs on the PR checkout, then the resolved model is `a`.
- AE2. **Covers R3.** Given `plugins: [ok, 3]`, when the resolver runs, then it fails with a message naming `plugins[1]`, and `failure_reason.txt` holds that message.
- AE3. **Covers R3.** Given a key `modle: x`, then the run fails naming `modle` as an unknown key.
- AE4. **Covers R2.** Given no `.agents/` folder on the default branch, then the resolved config is model `claude-opus-4-8`, the four default plugins, brain on, no setup, and no coding-standards file.
- AE5. **Covers R4.** Given the default-branch ref was not fetched, then the resolver fails and says so. It does not fall back to defaults.

### Scope Boundaries

- Prompt overrides (`per-repo-prompt-overrides`, #6) and creating the folder (`consumer-setup-command`, #7) are out of scope (see origin).
- No `.agents/` folder is added to this repo. It is the central repo, not a consumer.
- The `update-branch` agent keeps its `BASE_REF` (the PR's base). Merging the PR's own base is correct for that agent.
- The `DIFF_TO_MAIN` prompt-argument name stays. Renaming it is churn that #6's overrides would also have to absorb.

### Deferred to Follow-Up Work

- Wiring the resolver into the nine workflows: #4 (`reusable-agent-workflows`).
- Adding `.agents/config.yaml` with `setup: npm install` to `startup-sourcing`: #8 (`migrate-startup-sourcing`).
- Deferred question for #4: once every workflow runs the resolver, should agent scripts fail instead of using defaults when `agents-config.json` is missing (KTD6)? Not blocking: the defaults are safe, and the config directory is root-owned (KTD8).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **One resolver, two outputs.** `agents/shared/resolve-config.ts` runs as a workflow step before setup and before the agent step. It writes `agents-config.json` (and a copy of the coding standards) to a config directory, and writes step outputs to `$GITHUB_OUTPUT` when that is set. Agent scripts read the JSON from `AGENTS_CONFIG_DIR` only (code review dropped an `OUTPUT_DIR` fallback, since PR code can write there; when `AGENTS_CONFIG_DIR` is set the file must exist), so the agent step needs no git ref logic and no token. This follows the brain decision `no-token-in-agent-step`.
- KTD8. **The resolved config is root-owned before any PR code runs.** Under `pull_request_target` the setup command runs the PR head's install scripts as the runner user. Those scripts could rewrite a runner-writable `agents-config.json` and choose their own model, base branch or standards. So the #4 contract moves the resolver's output into a root-owned, read-only `/opt/agents-config` right after the resolver, before setup, and sets `AGENTS_CONFIG_DIR` to it. This is the same protection the brain decision `agent-tools-from-trusted-ref` gives `/opt/agent-tools`.
- KTD2. **Read from git objects, not the working tree.** The resolver reads `git show <ref>:.agents/config.yaml`, with `<ref>` defaulting to `origin/<DEFAULT_BRANCH>`. Under `pull_request_target` the working tree is the PR head, so this is what makes R4 hold. `origin` must be the base repository, never a fork's head repository. The resolver checks that the ref exists first and fails if not (AE5). A silent fallback to defaults would hide a missing fetch.
- KTD3. **The prompts reference a copy of the coding standards.** When the default branch has `.agents/CODING_STANDARDS.md`, the resolver copies it to `agents-coding-standards.md` in the config directory, and the prompt points at that absolute path. A PR that edits the file can't change what its own run reads.
- KTD9. **Git commands that take a ref get an argument array.** Branch names and refs come from env and config. The resolver and the agent scripts run those git commands with `execFileSync` and an argument array, as `gh()` already does in `agents/shared/common.ts`, never through the shell-string `sh`.
- KTD10. **Scripts compare against `origin/<baseBranch>`.** A bare branch name resolves only when a workflow has created that local branch (the `startup-sourcing` PR workflows run `fetch origin main:main` for this). `origin/<baseBranch>` is the ref KTD2 already needs, so `rev-list` and `git diff` use it.
- KTD4. **Hand-rolled validation, not Zod.** The origin's default suggested a Zod schema. The repo already validates agent output with `asRecord`/`asString` and `standardSchema` in `agents/shared/common.ts`, and has no Zod dependency. A small strict validator that names the field path (`plugins[1]`, unknown key `modle`) meets R3 with no new schema library.
- KTD5. **Parse YAML with the `yaml` package, in a module only the resolver imports.** It is the one new runtime dependency. Agent scripts import the defaults and the JSON loader from a module with no `yaml` import, so copies of the agents running under a consumer's own `package.json` don't need `yaml`.
- KTD6. **Fallback when `agents-config.json` is absent.** Scripts use the defaults (R2), with the base branch taken from `BASE_BRANCH` env or else `main`. The `startup-sourcing` workflows don't run the resolver yet, so today's behaviour is unchanged until #4 wires it.
- KTD7. **Optional prompt lines are always-present placeholders.** Sandcastle fails on any `{{KEY}}` with no value, but accepts `""`. So `{{PROJECT_DOCS}}` and `{{BRAIN_NOTE}}` are always passed, and render empty or as a doc list. Each script passes only the keys its prompt uses, because unused args log a warning.

### High-Level Technical Design

```mermaid
flowchart TB
  A[Workflow: checkout, fetch default branch] --> B[resolve-config.ts]
  G[(origin/DEFAULT_BRANCH:.agents/)] --> B
  B -->|invalid| F[fail: failure_reason.txt names field]
  B --> C[agents-config.json + agents-coding-standards.md]
  C --> R[Workflow copies to root-owned /opt/agents-config]
  B --> D[GITHUB_OUTPUT: setup, plugins, brain, base_branch]
  R --> E[Workflow steps: setup cmd, plugin install, brain install, PR base]
  D --> E
  R --> H[Agent scripts: model, base branch, prompt args]
```

The resolved JSON shape, as directional guidance: `baseBranch`, `model`, `plugins` (list), `brain` (boolean), `setup` (string or null), `codingStandardsFile` (absolute path or null).

### Assumptions

- Under #4 the workflows check out with `fetch-depth: 0`, so `origin/<default>` exists. The resolver fails if it doesn't (KTD2).
- Feature-map installs its own skill rather than the shared plugin list, so `plugins` doesn't apply to it. The four defaults come from the `startup-sourcing` workflows as of 2026-12-15: `@MoxyWolfLLC/moxywolf-plugins/ponytail`, `@EveryInc/every-marketplace/compound-engineering`, `@anthropics/claude-plugins-official/context7` and `@mattpocock/mattpocock/mattpocock-skills`.

---

## Implementation Units

### U1. Config schema, parser and defaults

- **Goal:** Parse and validate `config.yaml` text into a resolved config with defaults.
- **Requirements:** R1, R2, R3, AE2, AE3, AE4.
- **Dependencies:** none.
- **Files:** `agents/shared/agents-config.ts` (create: types, defaults, loader, no `yaml` import), `agents/shared/parse-agents-config.ts` (create: YAML parse and validation), `agents/shared/agents-config.test.ts` (create), `package.json`, `package-lock.json`.
- **Approach:**
  1. Add the `yaml` dependency (KTD5).
  2. In `agents-config.ts`, export the types, the defaults and the loader. In `parse-agents-config.ts`, export a parse function that takes the file text or nothing (missing file).
  3. Validate strictly (KTD4). An empty or null document means all defaults. A non-mapping top level is an error. Every error message starts with `.agents/config.yaml` and names the field path. The parser throws and never exits the process.
  4. The loader reads `agents-config.json` from `AGENTS_CONFIG_DIR` (KTD1); with it unset, it uses the KTD6 fallback, and with it set but the file missing, it fails.
- **Patterns to follow:** `asRecord`/`asString` in `agents/shared/common.ts`. The test style in `agents/shared/triage-comments.test.ts` (`node:test`, `describe`/`it`, `assert`).
- **Test scenarios:**
  - No file: all defaults, setup null. Covers AE4.
  - Empty file and a comment-only file: all defaults.
  - All four keys set: values pass through.
  - `plugins: []`: an empty plugin list, not the defaults.
  - `brain: false`: brain off.
  - Unknown key `modle`: error names `modle`. Covers AE3.
  - `plugins: [ok, 3]`: error names `plugins[1]`. Covers AE2.
  - `brain: "no"`, `model: ""`, `setup: 5`: each error names its field.
  - Top-level list or scalar: error says the file must be a mapping.
  - Malformed YAML: error names the file.
  - Loader with no JSON file: defaults, base branch from `BASE_BRANCH` env, else `main`.
- **Verification:** All scenarios pass. `npm run typecheck` is clean.

### U2. Resolver CLI

- **Goal:** Read `.agents/` from the default-branch ref and emit the JSON file, the standards copy and step outputs.
- **Requirements:** R3, R4, R9, AE1, AE5.
- **Dependencies:** U1.
- **Files:** `agents/shared/resolve-config.ts` (create), `agents/shared/resolve-config.test.ts` (create).
- **Approach:**
  1. Inputs: `DEFAULT_BRANCH` (required) and optional `AGENTS_CONFIG_REF`, which defaults to `origin/<DEFAULT_BRANCH>` (KTD2).
  2. Check that the ref exists. If not, throw an error naming the ref.
  3. For each `.agents/` file, tell "absent in the ref" (defaults) apart from a git error (throw). Run git with an argument array (KTD9).
  4. Write `agents-config.json` and, when present, `agents-coding-standards.md` (KTD3) to the output directory.
  5. When `GITHUB_OUTPUT` is set, append `base_branch`, `brain` and `setup`, plus `plugins` one per line (R9). Use GitHub's multiline form with a random delimiter per write, and throw if a value contains the delimiter.
  6. Keep the logic in an exported function that tests can call with a repo dir and an output dir. It throws and never calls `fail()` or `required()`, because those exit the test process. The CLI entry is a thin wrapper that catches and calls `fail()`, so `failure_reason.txt` carries the field-naming message.
- **Execution note:** Prove AE1 with a real temporary git repo, not mocks. The point is that the working tree is ignored.
- **Patterns to follow:** `fail`, `writeJson`, `writeText` and `sh` in `agents/shared/common.ts`.
- **Test scenarios:**
  - Temp repo whose default branch has `model: a`, and whose checked-out branch has `model: b` committed plus an uncommitted edit: resolved model is `a`. Covers AE1.
  - Default branch has no `.agents/`: defaults, `codingStandardsFile` null, no copy written.
  - Default branch has `CODING_STANDARDS.md`: copy written with default-branch content, path recorded.
  - Missing ref: throws naming the ref, no JSON written. Covers AE5.
  - Invalid config on the default branch: throws naming the field.
  - The CLI, run as a subprocess against an invalid config: exits non-zero, and `failure_reason.txt` names the field. Covers AE2.
  - `GITHUB_OUTPUT` set: the file has each key, `plugins` lists one per line, and a multiline `setup` survives the round trip.
  - A `setup` value containing a newline then `base_branch=x`: no second `base_branch` output is created.
  - A default branch named `trunk`: `base_branch=trunk`.
- **Verification:** All scenarios pass in `npm test`.

### U3. Agent scripts use the resolved config

- **Goal:** Remove hard-coded `main` and the hard-coded model from agent code.
- **Requirements:** R5, R6.
- **Dependencies:** U1.
- **Files:** `agents/shared/common.ts`, `agents/implement/implement.ts`, `agents/bug-fix/bug-fix.ts`, `agents/shared/review-context.ts`.
- **Approach:**
  1. `claudeAgent()` uses the loaded config's model.
  2. The `rev-list --count` calls in implement and bug-fix, and the `git diff` calls in `loadPullRequestContext`, compare against `origin/<baseBranch>` (KTD10) and run with an argument array (KTD9).
  3. Load the config once per process, before the agent runs.
- **Test scenarios:**
  - Covered by U1's loader tests (model and base-branch resolution). The changed call sites are thin, and the repo has no harness for the agent entry scripts.
- **Verification:** Type-check is clean. No `main..HEAD`, `main...HEAD` or `claude-opus-4-8` literal remains outside the defaults in `agents-config.ts`.

### U4. Prompts follow the config

- **Goal:** Prompts name the base branch, list the coding standards only when present, and mention brain only when on.
- **Requirements:** R5, R7, R8.
- **Dependencies:** U1, U3.
- **Files:** `agents/shared/agents-config.ts` (prompt helpers), `agents/shared/agents-config.test.ts`, prompts and scripts for implement, bug-fix, explore, review, verify, update-branch and feature-map.
- **Approach:**
  1. Add helpers that render `PROJECT_DOCS` and `BRAIN_NOTE` from the resolved config (KTD7). `PROJECT_DOCS` lists `CONTEXT.md`, `docs/adr/` and `docs/plans/` as "if present". It adds the coding-standards copy path only when `codingStandardsFile` is set.
  2. Replace the fixed doc lists, and the inline `.sandcastle/CODING_STANDARDS.md` mentions in review and verify, with `{{PROJECT_DOCS}}`.
  3. Replace "already created from `main`" with `{{BASE_BRANCH}}`.
  4. Replace the feature-map brain line with `{{BRAIN_NOTE}}`.
  5. Reword the `npm run typecheck` / `npm run test` hints in explore and update-branch as the project's own type-check and test commands. A non-npm repo must not be told to run npm.
  6. Pass each prompt's new keys from its script.
- **Test scenarios:**
  - `PROJECT_DOCS` with a standards file includes its path. Without one, it has no "CODING_STANDARDS" text.
  - `BRAIN_NOTE` is empty when brain is off, and mentions the `brain` CLI when on.
  - Placeholder audit (a test): for each agent script, read its source text (importing it would run it), find each `promptFile: path.join(..., "<name>")` and the `promptArgs: { ... }` literal after it, and check that every `{{KEY}}` in that prompt file is a key there. This handles triage's two prompts in one script, and catches a missing arg before a live run does.
- **Verification:** Tests pass. No prompt still contains `.sandcastle/` or "created from `main`".

### U5. Document the config and the workflow contract

- **Goal:** Consumers know the file format. #4 knows exactly what to wire.
- **Requirements:** R9, plus the origin's acceptance criteria that #4 completes.
- **Dependencies:** U2.
- **Files:** `docs/SETUP.md`, `README.md`.
- **Approach:**
  1. Add a "Per-repo settings (`.agents/`)" section to `docs/SETUP.md`: keys, defaults, validation, and the default-branch-only rule.
  2. Add the workflow contract for #4, as ordered steps:
     1. Check out the base repository (never a fork's head repository) with `fetch-depth: 0`, so `origin/<default>` exists (KTD2).
     2. Set up Node and install the central repo's own dependencies in the agent-code checkout. This is separate from the consumer's `setup`, which may be empty.
     3. Run the resolver from the central pinned ref, never from the PR working tree. Pass `DEFAULT_BRANCH` from `github.event.repository.default_branch`. Never fill `AGENTS_CONFIG_REF` from a PR-influenced value.
     4. Copy its output into root-owned, read-only `/opt/agents-config` and set `AGENTS_CONFIG_DIR` to it, before any PR code runs (KTD8).
     5. Use `setup` (skip project install when empty), `plugins`, `brain` and `base_branch` (checkout ref, `--base`, the push-step `rev-list`, the feature-map gate diff). The `fetch origin main:main` steps are no longer needed, because the scripts use `origin/<baseBranch>` (KTD10).
     6. The `setup` step never holds a GitHub token. It runs PR-head install scripts under `pull_request_target`.
  3. Add one README line pointing at the section.
- **Test expectation:** none. Documentation only.
- **Verification:** Each origin acceptance criterion maps to code in this plan or to a named contract step for #4.

---

## Verification Contract

| Gate | Command | Applies to |
|---|---|---|
| Type-check | `npm run typecheck` | U1–U4 |
| Unit and integration tests | `npm test` (all `agents/**/*.test.ts`, then the agent-tools tests) | U1, U2, U4 |
| Literal audit | Search `agents/` for `main..HEAD`, `main...HEAD`, `claude-opus-4-8` and `.sandcastle/`, excluding the defaults in `agents/shared/agents-config.ts` and its test | U3, U4 |

CI runs the same type-check and tests on the PR.

## Definition of Done

- Every unit's verification holds, and `npm run typecheck` and `npm test` pass locally.
- AE1–AE5 each have a passing test.
- No code from abandoned approaches is left in the diff.
- `docs/SETUP.md` documents the config and the #4 wiring contract.
- The PR says #5 is only partly done. The workflow criteria (setup command, plugins, brain install, checkout and PR base, `pull_request_target` reading) complete in #4.
