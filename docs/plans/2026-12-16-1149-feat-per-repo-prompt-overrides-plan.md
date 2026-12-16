---
title: Per-repo prompt overrides - Plan
type: feat
date: 2026-12-16
origin: docs/ai-sdlc-migration/2026-12-14-per-repo-prompt-overrides.md
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: legacy-requirements
execution: code
---

# Per-repo prompt overrides - Plan

## Goal Capsule

- **Objective:** A consumer repo can fit each agent's instructions to its own stack, by replacing or extending the task prompt, and a PR author cannot use that to steer the agents on their own PR.
- **Means:** The existing settings resolver also reads `.agents/prompts/` from the default branch, and the files travel to the agent job by the same root-owned path as the rest of the settings (KTD1, KTD2). A shared helper builds each run's prompt (KTD3).
- **Authority:** The issue's acceptance criteria (origin doc) win on behaviour. KTDs win on mechanism. Units override neither.
- **Stop conditions:** Stop and ask if a change would read overrides from the PR head or working tree, give the agent step a token, or let an override touch an extraction prompt or output schema.
- **Execution profile:** Test-first for the resolver and the prompt builder. Workflow edits are verified by the workflow tests and actionlint.

---

## Product Contract

### Summary

A consumer repo can add `.agents/prompts/<agent>/prompt.md` to replace an agent's central task prompt, or `append.md` to add text after it. Overrides are read only from the default branch. A replacement must keep the placeholders the agent needs. Extraction prompts stay central.

### Problem Frame

Every repo gets the same agent instructions today. Repos need instructions that fit their own stack and conventions (see origin: docs/ai-sdlc-migration/2026-12-14-per-repo-prompt-overrides.md). Overrides are instructions to an agent, so where they are read from is a trust boundary.

### Requirements

**Override behaviour**

- R1. When `.agents/prompts/<agent>/append.md` exists on the default branch, the agent receives the central prompt, then a "Project-specific instructions" heading, then the appended text.
- R2. When `.agents/prompts/<agent>/prompt.md` exists on the default branch, it replaces the central prompt, and placeholders are still filled.
- R3. When both files exist, the replacement prompt is used, and the appended text follows it.
- R4. With no `.agents/prompts/`, every agent uses its central prompt unchanged.

**Safety**

- R5. A replacement prompt missing one of the agent's required placeholders fails that agent's run with an error naming each missing placeholder.
- R6. Overrides come only from the default branch's git objects. A PR that adds or edits `.agents/prompts/**` does not change the prompts used on that PR.
- R7. Extraction prompts and output validation are never overridable. A `.agents/prompts/` entry that is not a known agent folder holding `prompt.md` and/or `append.md` fails the prepare step, for every agent, and names the entry (KTD4).

### Key Decisions

- **Extraction prompts stay central, with no append.** They are tied to the output schemas. Governs R7. (see origin)
- **Required placeholders are declared by each script next to its `promptArgs`.** Context-carrying ones such as `ISSUE_CONTEXT` and `DIFF_TO_MAIN` are required. Governs R5. (see origin)

### Scope Boundaries

- Overriding or appending to `extraction.md` / `*.extraction.md` is out of scope (R7).
- Overriding skills the agents install (`build-ticket`, `build-feature-map`) is out of scope.
- Per-PR or per-label prompt choice is out of scope. One set of overrides per repo, from the default branch.

#### Deferred to Follow-Up Work

- Fence agent pushes from changing `.agents/prompts/` (as `.github/` is fenced), so a steered agent can't land a lasting override through a merged bot PR.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Carry overrides through the existing settings path, not a new `/opt/agent-prompts` and `PROMPT_OVERRIDES_DIR`.** `resolve-config.ts` already reads `.agents/` from `origin/<default>` git objects, and each workflow already copies its output into the root-owned `AGENTS_CONFIG_DIR` before PR code runs. The resolver now also writes the override files, and the install step copies them. The trust properties are the same as the origin's design, with one less directory, env var and fail-closed rule to keep in sync. (session-settled: user-approved — chosen over the origin's separate `/opt/agent-prompts` + `PROMPT_OVERRIDES_DIR`: same protection, one handoff instead of two.)
- KTD2. **Flat file names in the handoff.** `handoff.sh` digests and copies only top-level regular files. The resolver writes `agent-prompt.<id>.prompt.md` and `agent-prompt.<id>.append.md` to its output dir, never a subdirectory. It removes stale `agent-prompt.*` files there first, as it does for the standards copy.
- KTD3. **One registry of prompt ids, shared by the resolver and the scripts.** A small module lists each overridable prompt id and its central file. The ids are `implement`, `bug-fix`, `review`, `verify`, `implement-pr`, `update-branch`, `explore`, `feature-map`, `triage-format` and `triage-dedupe`. Triage has two task prompts, so each gets its own folder name. (session-settled: user-approved — chosen over one `triage` folder: the two prompts take different placeholders and are run separately.) The module must not import `yaml` (same rule as `agents-config.ts`).
- KTD4. **Structural checks fail at prepare; placeholder checks fail at agent start.** The resolver rejects unknown folders, unknown files, non-regular git entries (symlinks, submodules), empty files and files over 64 KiB. That blocks every agent in the repo, like an unknown config key. Required placeholders are checked when that agent builds its prompt, so a broken `review` replacement does not block `implement`. (session-settled: user-approved — chosen over checking everything at prepare: keeps one agent's mistake from stopping the others.)
- KTD5. **Override text may use sandcastle shell blocks** (`` !`cmd` ``), as `update-branch`'s central prompt does. They run in the agent step, which holds no GitHub token (only `CLAUDE_CODE_OAUTH_TOKEN`), and the command text comes only from the default branch. (session-settled: user-approved — chosen over rejecting shell blocks in overrides: consistent with the central prompts, and the default branch is maintainer-controlled.) The commands run in the PR-head checkout, so their **output** is PR-controlled data, not trusted instruction. The docs tell consumers not to `cat` working-tree files or run repo scripts in an override, and to read a repo file from the default branch with `` !`git show origin/<default>:path` `` instead. Placeholders in `append.md` are filled like any other. An unknown one fails the run through sandcastle's own check. Any `{{ identifier }}` in an override is a placeholder, with no escape, so template examples (Vue, Handlebars) must be reworded.
- KTD6. **The built prompt goes to a fresh temp file passed as `promptFile`.** Sandcastle only fills `promptArgs` for `promptFile`, not inline `prompt`. The helper writes to a new `mkdtemp` directory under the OS temp dir, not `OUTPUT_DIR`, so it is not collected into the agent output.
- KTD7. **The agent side fails closed, matching `agents-config.ts`.** With `AGENTS_CONFIG_DIR` unset, the helper returns the central prompt. With it set, it reads override files only from there, never `OUTPUT_DIR`.

### High-Level Technical Design

```mermaid
flowchart TB
  A[Default branch git objects: .agents/prompts/id/prompt.md, append.md] -->|resolve-config.ts validates structure| B[prepare OUTPUT_DIR: agent-prompt.id.prompt.md / .append.md]
  B -->|digest-checked prepare artifact| C[agent job: Install agent settings]
  C -->|sudo install, root-owned 444| D[AGENTS_CONFIG_DIR]
  D -->|resolvePrompt id, required| E{override present?}
  E -->|prompt.md| F[replacement text, required placeholders checked]
  E -->|none| G[central prompt.md]
  F --> H[+ Project-specific instructions + append.md when present]
  G --> H
  H -->|temp file| I[sandcastle promptFile + promptArgs]
```

### Required placeholders (starting set)

The rule: a placeholder is required when it carries run context the agent cannot get another way, or names a file the workflow later reads. Each script declares its list beside `promptArgs`.

| Prompt id | Required |
|---|---|
| implement, bug-fix | `ISSUE_CONTEXT`, `BRANCH`, `PR_BODY_FILE` |
| explore | `ISSUE_CONTEXT` |
| review, implement-pr | `DIFF_TO_MAIN`, `PR_COMMENTS_JSON`, `LINKED_ISSUE` |
| verify | `DIFF_TO_MAIN`, `CRITERIA`, `LINKED_ISSUE` |
| update-branch | `PR_VIEW`, `BASE_REF` |
| feature-map | `FEATURE_MAP_PREFIX`, `BRANCH` |
| triage-format | `ISSUE_BODY`, `EXISTING_LABELS` |
| triage-dedupe | `ISSUE_BODY`, `CANDIDATES` |

---

## Implementation Units

### U1. Prompt registry and prompt builder

- **Goal:** Build each run's prompt from the central file and any installed overrides.
- **Requirements:** R1, R2, R3, R4, R5; KTD3, KTD5, KTD6, KTD7.
- **Dependencies:** none.
- **Files:** `agents/shared/prompts.ts` (new), `agents/shared/prompts.test.ts` (new).
- **Approach:**
  1. Export the registry of ids to central files (relative to `agents/`), the override file-name helper (KTD2), the allowed override names (`prompt.md`, `append.md`) and the 64 KiB cap, so the resolver imports the same values.
  2. Export a builder that takes an id, its required placeholders and an optional config dir. It returns a temp file path. Missing required placeholders throw one error naming all of them and the source file.
  3. Placeholder detection uses the same pattern as sandcastle (`{{ KEY }}` with optional spaces).
- **Execution note:** Test-first.
- **Patterns to follow:** `agents/shared/agents-config.ts` (fail closed, `AGENTS_CONFIG_DIR` only, no `yaml`).
- **Test scenarios:**
  - No config dir: output text equals the central prompt. Covers R4.
  - Config dir with no override files: output equals the central prompt.
  - `append.md` only: output is central text, then the "Project-specific instructions" heading, then the appended text. Covers R1.
  - `prompt.md` only, with every required placeholder: output is the replacement text. Covers R2.
  - Both files: replacement then heading then append. Covers R3.
  - Replacement missing two required placeholders: throws, and the message names both.
  - Placeholder written with spaces (`{{ ISSUE_CONTEXT }}`) counts as present.
  - Unknown id: throws.
  - Each call returns a new file path outside `OUTPUT_DIR`.
- **Verification:** The builder tests pass, and the module imports nothing from `yaml`.

### U2. Resolver reads and checks overrides from the default branch

- **Goal:** Copy valid overrides from `origin/<default>` into the resolver output, and reject a malformed `.agents/prompts/`.
- **Requirements:** R6, R7; KTD1, KTD2, KTD4.
- **Dependencies:** U1.
- **Files:** `agents/shared/resolve-config.ts`, `agents/shared/resolve-config.test.ts`.
- **Approach:**
  1. Check the type of `.agents/prompts` at the ref first. Absent means no overrides. A tree is listed with `git ls-tree -r -z` (argument array). Anything else (symlink, file, submodule) fails and names the path.
  2. Check each entry per KTD4: path shape, known id, allowed file name, regular blob mode, non-empty, within the cap. The error names the path and, for an unknown id, lists the valid ids.
  3. Remove stale `agent-prompt.*` files from the output dir, then write each override flat (KTD2).
  4. Add the override count to the CLI's summary line. No new step outputs.
- **Execution note:** Test-first, with real temporary git repos as the existing tests do.
- **Patterns to follow:** `readAtRef` and `makeClone` in the existing resolver and its test.
- **Test scenarios:**
  - Default branch has `implement/append.md` and `review/prompt.md`: both are written under their flat names.
  - The working tree and checked-out PR branch carry a different `review/prompt.md`: the default-branch content is written. Covers R6.
  - A new override present only on the PR branch: nothing is written. Covers R6.
  - No `.agents/prompts`: no `agent-prompt.*` files, and stale ones from an earlier run are removed. Covers R4.
  - `review/extraction.md`: fails and names the path. Covers R7.
  - Unknown folder `implment/`: fails, names it and lists the valid ids.
  - File directly under `.agents/prompts/` or nested deeper: fails.
  - Symlink entry inside the tree: fails.
  - `.agents/prompts` itself committed as a symlink: fails, not "no overrides".
  - Output file names are built only from the validated id and allowed name, never from raw tree paths.
  - Empty file and a file over the cap: each fails with its reason.
- **Verification:** Resolver tests pass, and existing config tests are unchanged.

### U3. Agent scripts build their prompts through the helper

- **Goal:** Every task-prompt run goes through the builder with its required list, and extraction prompts stay as they are.
- **Requirements:** R1–R5, R7.
- **Dependencies:** U1.
- **Files:** `agents/implement/implement.ts`, `agents/bug-fix/bug-fix.ts`, `agents/explore/explore.ts`, `agents/feature-map/feature-map.ts`, `agents/implement-pr/implement-pr.ts`, `agents/review/review.ts`, `agents/verify/verify.ts`, `agents/update-branch/update-branch.ts`, `agents/triage/triage.ts`, `agents/shared/prompt-args.test.ts`.
- **Approach:**
  1. Replace each `promptFile: path.join(import.meta.dirname, "<file>.md")` with the builder call. Put the required list (table above) on the line before `promptArgs`.
  2. In `triage.ts`, build both the `triage-format` and `triage-dedupe` prompts before the first run, so a broken dedupe replacement fails at agent start (KTD4), not after the format run.
  3. Leave every `extractionPrompt: fs.readFileSync(...)` read untouched.
  4. Update the placeholder test: find builder calls by id, map the id through the registry to the central file, and keep the existing promptArgs-covers-placeholders check.
- **Patterns to follow:** The existing source-text parsing in `prompt-args.test.ts`.
- **Test scenarios:**
  - Each script supplies every placeholder in its central prompt (existing check, now resolved through the registry).
  - Each script's required list is a subset of its central prompt's placeholders and of its `promptArgs` keys.
  - Every registry id is used by exactly one call, and every call uses a registry id.
  - No script passes an extraction file through the builder. Covers R7.
- **Verification:** `npm test` and `npm run typecheck` pass.

### U4. Workflows install the overrides

- **Goal:** The agent job copies override files into the root-owned settings dir, and prepare failures point at `.agents/`.
- **Requirements:** R6; KTD1, KTD2.
- **Dependencies:** U2.
- **Files:** `.github/workflows/{bug-fix,explore,feature-map,implement-pr,implement,review,triage,update-branch,verify}.yaml`, `agents/shared/workflows.test.ts` if a new check is added.
- **Approach:**
  1. In the shared "Install agent settings" step, also install each `"$OUTPUT_DIR"/agent-prompt.*.md` that is a regular file, root-owned, mode 444. Keep the step byte-identical across workflows (SHARED_STEPS).
  2. In the shared "Record the failure reason" step, change the config-failure text from `.agents/config.yaml` to `.agents/` so a prompts error reads correctly.
- **Execution note:** Mostly config. Prefer the workflow tests and actionlint over new unit tests.
- **Test scenarios:**
  - The shared-step check still passes, so all nine copies are identical.
  - The install step installs `agent-prompt.*` files (a test asserting the glob is present, if the workflow tests have a natural place for it).
- **Verification:** `npm test` passes, and actionlint (`.github/actionlint.yaml`) reports no new findings.

### U5. Docs and brain

- **Goal:** Consumers can find how to write an override, and the decision is recorded.
- **Requirements:** R1–R7.
- **Dependencies:** U2, U3, U4.
- **Files:** `docs/SETUP.md` ("Per-repo settings" section), brain page via the `brain` CLI.
- **Approach:**
  1. Add a "Prompt overrides" subsection: folder layout, the prompt ids, append vs replace, required placeholders per id, default-branch-only reads, what fails at prepare vs agent start, shell blocks allowed with their PR-controlled output (KTD5), and no literal `{{ name }}` text.
  2. Record a brain decision page for KTD1, KTD4 and KTD5, and update `agent-tools-from-trusted-ref`, which names `/opt/agent-prompts`.
- **Test expectation:** none -- documentation only.
- **Verification:** The docs match the code's ids, file names and error behaviour.

---

## Verification Contract

| Gate | Command | Proves |
|---|---|---|
| Unit tests | `npm run test:agents` | U1–U3, shared-step parity for U4 |
| Tool tests | `npm run test:agent-tools` | handoff and install scripts unaffected |
| Types | `npm run typecheck` | Scripts compile against the new helper |
| Workflow lint | `actionlint` (if installed) | U4 YAML is valid |

---

## Definition of Done

- Every acceptance criterion in the origin doc maps to a passing test (R1–R7).
- All nine workflows install overrides through the identical shared step.
- `docs/SETUP.md` documents overrides, and the brain records the decision.
- No abandoned-attempt code remains in the diff.

---

## Risks & Dependencies

- **Depends on #4 and #5**, both landed: the resolver, root-owned settings dir and digest-checked handoff exist.
- **A broken override stops agents in that repo.** Structural errors stop all of them (KTD4). The failure reason names `.agents/` on the default branch, so the fix is clear.
- **Append text with an unknown `{{KEY}}`** fails through sandcastle's error, not ours. This is documented rather than pre-checked.

## Sources

- `agents/shared/resolve-config.ts`, `agents/shared/agents-config.ts`: the read-from-default-branch and fail-closed patterns this extends.
- `agent-tools/handoff.sh`: top-level files only, which forces KTD2.
- `node_modules/@ai-hero/sandcastle/dist/index.js` (`PromptArgumentSubstitution`): placeholder pattern, shell blocks, `promptArgs` only with `promptFile`.
- Brain pages `consumer-agents-config`, `agent-tools-from-trusted-ref`, `no-token-in-agent-step`.
