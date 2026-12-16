---
title: Consumer setup command - Plan
type: feat
date: 2026-12-16
origin: docs/ai-sdlc-migration/2026-12-14-consumer-setup-command.md
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: legacy-requirements
execution: code
---

# Consumer setup command - Plan

## Goal Capsule

- **Objective:** A maintainer can make any repo ready to run the shared agents with one command, and can run it again after a central release to bring the repo up to date without losing their own changes.
- **Means:** A zero-build Node CLI in this repo, run with `npx github:ScaleupCopilot/ai-sdlc-workflow setup`. It writes managed wrapper workflows (shims) and starter `.agents/` files, creates labels with `gh`, and checks the App, the variable and the secrets (KTD1–KTD6).
- **Authority:** The issue's acceptance criteria (origin doc, GitHub issue #7) and the user's answers in this session win on behaviour. KTDs win on mechanism. Units override neither.
- **Stop conditions:** Stop and ask if a change would print a secret value, overwrite an existing `.agents/` file, change an existing label, or delete a shim the user has edited.
- **Execution profile:** Test-first for the pure logic (shim render/hash/update, file plan, label and readiness parsing) against temp dirs and a fake `gh`. Packaging is proven by a local smoke run of the bin in a scratch git repo.

---

## Product Contract

### Summary

A `setup` command, run from inside a consumer repo, writes one wrapper workflow per selected agent, seeds `.agents/` with starter files, creates every label the agents use, and reports whether the App, the variable and the two secrets are in place. It can ask for missing secrets. Re-running it updates the shims to the chosen version and leaves the repo's own files and labels alone.

### Problem Frame

Adopting the agents today means copying nine wrapper workflows, creating `.agents/` by hand and creating about a dozen labels. A missed step fails in ways that are hard to diagnose (see origin: docs/ai-sdlc-migration/2026-12-14-consumer-setup-command.md).

### Requirements

**Shims**

- R1. Given a repo with no agent files, the command writes one wrapper workflow per selected agent to `.github/workflows/`, with the trigger, `if:`, concurrency and permissions the dogfood wrappers have today, calling the central workflow at the chosen ref.
- R2. The ref defaults to the major tag of the running package's version (`v1`). `--pin minor` uses the major.minor tag (`v1.1`). `--ref <ref>` uses any tag, branch or SHA.
- R3. On a re-run, a shim the user has not edited is regenerated in full. A shim the user has edited keeps its edits, and only its central `uses:` ref changes.
- R4. A repo chooses which agents it gets with an `agents:` list in `.agents/config.yaml` (default: all). After the list changes, a re-run adds shims for newly listed agents and removes shims for unlisted ones, but only shims setup wrote and the user has not edited.

**`.agents/`**

- R5. When `.agents/` files are missing, the command creates a starter `CODING_STANDARDS.md` (generic headings), a `config.yaml` that shows every key and its default in comments, and a `prompts/<id>/README.md` per prompt id of the selected agents, explaining `append.md` and `prompt.md`.
- R6. Existing `.agents/` files are never changed.
- R7. A `README.md` in `.agents/prompts/` or in `.agents/prompts/<id>/` does not fail any agent run.

**Labels**

- R8. Every label the workflows read or write exists on the repo after the command runs, with a set colour and description. The list lives in this repo. Existing labels are left unchanged.

**Readiness and secrets**

- R9. The command reports whether the App is installed on the repo, and whether the variable `AGENT_APP_CLIENT_ID` and the secrets `AGENT_APP_PRIVATE_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` exist. It never prints their values. A check the user's `gh` login can't make is reported as "unknown", not "missing".
- R10. In an interactive terminal, the command asks for each missing variable or secret, and an empty answer skips it. With no terminal, or with `--dry-run` or `--no-input`, it only reports.

**Run behaviour**

- R11. A summary lists every shim, `.agents/` file and label as created, updated, removed, unchanged, skipped or failed, with the reason for each skip or failure. A dry run says "would create", "would update" or "would remove" instead. The command exits 1 when anything failed.
- R12. `--dry-run` writes nothing, creates no labels, asks nothing, and the summary shows what would change.
- R13. A user guide explains how to run the command, its flags, what it changes, re-runs, agent selection, and the next steps (commit and merge, App and secrets, the public-repo policy).

### Key Decisions

- **Pin to a floating major or major.minor tag, not an exact version** (session-settled: user-directed, chosen over pinning the exact `vX.Y.Z` tag). Governs R2.
- **Setup asks for missing secrets but expects no answer** (session-settled: user-directed, chosen over report-only). Governs R10.
- **Agents are selectable, and the selection can change later, including removal** (session-settled: user-directed, chosen over always installing all agents, and over the origin's "removing shims is later"). Governs R4.
- **A README in the prompts folder is allowed** (session-settled: user-approved, chosen over a single `.agents/README.md` outside `prompts/`). It keeps the criterion as written. Governs R5, R7.
- **Edited shims keep their edits** (session-settled: user-approved, chosen over always overwriting unless `--force`). Governs R3, R4.

### Scope Boundaries

- Opening a PR with the changes is out of scope. The user commits and merges.
- Creating the `pull_request_target` Actions policy for public repos is out of scope. The summary and the guide remind the user of it.
- Removing labels or `.agents/prompts/<id>/` folders of deselected agents is out of scope.
- The `agents:` list does not stop a run of a deselected agent whose wrapper still exists. It only drives setup.

#### Deferred to Follow-Up Work

- Language-specific `CODING_STANDARDS.md` starters.
- Publishing the CLI to the npm registry.

### Outstanding Questions

None blocking. Deferred to implementation: the exact API calls that can prove App installation with a user's `gh` token (KTD6 gives the fallback rule).

---

## Planning Contract

### Key Technical Decisions

- **KTD1. Plain ESM JavaScript, no build step.** The CLI is `.mjs` with JSDoc types, type-checked by `tsc` with `checkJs`. Rationale: `npx github:` installs the repo as a package under `node_modules`, where Node will not strip TypeScript types, and `tsx` is a devDependency that is not installed for a git dependency. Runtime dependencies are limited to Node built-ins plus `yaml`, which is already a dependency.
- **KTD2. Shims come from templates in `setup/templates/`, and a test keeps them equal to the dogfood wrappers.** One template per agent (nine, including feature-map, which has no dogfood wrapper). Each template has a `{{REF}}` slot in its `uses:` line. The workflow tests check that each dogfood wrapper `.github/workflows/agent-<agent>.yaml` equals its template after the `uses:` is changed to the local form and the header comment is removed. The tests also run the existing `checkWrapper` rules on each rendered template. Rationale: shims can't drift from the wrappers this repo runs.
- **KTD3. Managed-shim marker with a content hash** (session-settled: user-approved, chosen over always overwriting unless `--force`). Setup writes a header line `# ai-sdlc-workflow-shim: <agent> sha256:<hash>`. The hash covers the rest of the file. Unchanged (hash matches): regenerate in full or remove. Edited, or no marker (hand-copied): rewrite only lines matching `uses: ScaleupCopilot/ai-sdlc-workflow/.github/workflows/<name>.yaml@<ref>`, and never remove the file. No such line: skip with a reason. Governs the mechanism for R3, R4.
- **KTD4. The ref comes from `package.json` `version`, checked against the central repo before anything is written.** `package.json` gets a `version` (set to `1.1.0`, the release this ships in) and a `bin`. The major tag is `v<major>`, the minor tag is `v<major>.<minor>`. Before writing, setup checks with `gh api` that the ref exists in `ScaleupCopilot/ai-sdlc-workflow`. It stops with a clear error on a 404. It warns and continues when the check can't be made (network or auth). Releases must create and move both floating tags (U6). Note: `v1` does not exist on the remote today, only `v1.0.0` and `v1.0.1`.
- **KTD5. `agents:` lives in `.agents/config.yaml` and the resolver accepts it.** `parse-agents-config.ts` adds `agents` to its allowed keys. The value must be a list of known agent names with no duplicates. It is validated but not added to the resolved settings. Setup reads the same key from the working-tree file (it is a local tool, not a workflow), with the same rules. `--agents a,b` applies only when setup creates `config.yaml`. If `config.yaml` exists and `--agents` is given, setup stops and tells the user to edit `agents:` instead. Rationale: one place to look, and R6 forbids rewriting an existing config.
- **KTD6. All `gh` calls go through one injectable runner; anything inconclusive is "unknown".** Repo: `gh repo view` in the git top level. Labels: list, then `gh label create` for each missing one. Variable and secrets: `gh variable list` and `gh secret list` (names only). App installation: try the listings a user token can read (`/user/installations`, then `/orgs/<owner>/installations` for org-owned repos). Report "installed" or "not installed" only from a conclusive listing, otherwise "unknown". Setting values uses `gh variable set` and `gh secret set` with the value on stdin, never in argv. The private key is asked for as a path to the `.pem` file.
- **KTD7. One manifest module owns agent names, prompt ids per agent, labels and the central repo name.** Tests check it against `PROMPT_IDS` (`agents/shared/prompts.ts`), against the agent names the resolver accepts (KTD5), against the called workflows (`EXPECTED` in `agents/shared/workflows.test.ts`), and against every `agent:*`/`agent-*` label string that appears in the workflows and agent code. Setup always creates all labels, whatever the selection (labels are cheap, and one agent's flow often adds another's label).
- **KTD8. Setup refuses to run in the central repo itself.** That repo's `agent-*.yaml` files are dogfood wrappers with local `uses:`.

### High-Level Technical Design

```mermaid
flowchart TD
  A[parse flags] --> B[find git top level, gh repo view]
  B --> C{central repo?}
  C -- yes --> X[stop: KTD8]
  C -- no --> D[read .agents/config.yaml agents: or --agents]
  D --> E[resolve ref: --ref or v-major / v-major.minor, check it exists]
  E --> F[plan file changes: shims + .agents starters]
  F --> G[plan labels: list existing, diff with manifest]
  G --> H[readiness: App, variable, secrets]
  H --> I{dry run?}
  I -- yes --> S[summary: would ...]
  I -- no --> J[write files, create labels]
  J --> K{TTY and not --no-input?}
  K -- yes --> L[ask for each missing value, Enter skips, set via stdin]
  K -- no --> S2[summary]
  L --> S2
```

Shim decision per agent (directional):

| File state | Agent selected | Agent not selected |
|---|---|---|
| absent | create | nothing |
| marker, hash matches | regenerate (`updated` or `unchanged`) | remove |
| marker, hash differs, or no marker | rewrite ref lines only (`updated (edited locally, ref only)`), or skip when no ref line | skip (`edited; delete by hand`), and leave files without a marker alone |
| any of the above, every central ref a commit SHA, no `--ref` | skip (`pinned to a commit; pass --ref to change it`) | as above |

### Output Structure

```
bin/ai-sdlc-workflow.mjs        # npx entry: runs setup/cli.mjs main()
setup/
  manifest.mjs                  # agents, prompt ids, labels with colours, central repo (KTD7)
  shims.mjs                     # render, hash, classify, ref rewrite, refForVersion (KTD3)
  agents-dir.mjs                # starter .agents/ files and config reading (KTD5)
  files.mjs                     # selection, plan and apply for shims and .agents/ files
  github.mjs                    # gh runner, repo (with --repo / several remotes), ref check, labels, readiness, set values (KTD6)
  ask.mjs                       # TTY prompts, hidden input, stop on closed input
  cli.mjs                       # flags, orchestration, summary, exit code
  templates/agent-<agent>.yaml  # nine shim templates (KTD2)
  *.test.ts                     # unit, drift and CLI tests (npm run test:setup, run in CI)
docs/CONSUMER-SETUP.md          # user guide (R13)
docs/SETUP.md, docs/RELEASING.md, README.md   # point at setup; floating-tag release steps
.github/workflows/ci.yaml       # setup tests; release tag must match package.json
agents/shared/parse-agents-config.ts, resolve-config.ts   # agents: key; README.md in prompts (U1)
```

### Assumptions

- `npx github:ScaleupCopilot/ai-sdlc-workflow` installs `dependencies` (including `yaml`) and runs the single `bin`. Proven by the smoke run in U5.
- The central repo stays public, so the ref check needs no special access (brain: `public-central-repo`).

### Risks & Dependencies

- **Installing via npx pulls the heavy runtime dependencies** (`@ai-hero/sandcastle`, `ccusage`). This is a slower first run, not a correctness problem. A `files` list in `package.json` keeps the packed tree small.
- **The floating tags don't exist yet.** Until the first release after this merges, the default ref fails the existence check with a message pointing at `--ref`. U6 changes the release doc so every release creates them.

---

## Implementation Units

### U1. Resolver accepts `agents:` and prompt-folder READMEs

**Goal:** Consumer config can carry the agent selection, and README files in `.agents/prompts/` don't break runs.

**Requirements:** R4, R7 (KTD5)

**Dependencies:** none

**Files:**
- `agents/shared/parse-agents-config.ts`
- `agents/shared/resolve-config.ts`
- `agents/shared/agents-config.test.ts`
- `agents/shared/resolve-config.test.ts`

**Approach:**
- Add an exported list of agent names (the nine selection units) to `parse-agents-config.ts`, and accept and validate `agents`. It does not join `AgentsSettings`.
- In `readPromptOverrides`, skip an entry named exactly `README.md` at the root of `prompts/` or inside a known `<id>/` folder before the other checks. A README under an unknown id still fails as an unknown id.

**Patterns to follow:** the existing key and type errors in `parse-agents-config.ts`, and the problem-list style in `readPromptOverrides`.

**Test scenarios:**
- `agents: [review, verify]` parses. The resolved settings are unchanged from the defaults.
- `agents: [revew]` fails, naming `agents[0]` and listing the allowed names.
- `agents: review` (not a list) fails. `agents: [review, review]` fails as a duplicate.
- `agents: []` is accepted.
- `.agents/prompts/README.md` and `.agents/prompts/review/README.md` on the default branch give no overrides and no error.
- `.agents/prompts/revew/README.md` still fails as an unknown id. `.agents/prompts/review/readme.txt` still fails.

**Verification:** Resolver and parser tests pass. Existing override tests are unchanged.

### U2. Manifest, shim templates and shim logic

**Goal:** One source for agents, prompt ids and labels, nine templates that match the dogfood wrappers, and pure functions that render, hash, classify and ref-update shims.

**Requirements:** R1, R2, R3, R4, R8 (KTD2, KTD3, KTD7)

**Dependencies:** U1 (agent-name list to check against)

**Files:**
- `setup/manifest.mjs`
- `setup/templates/agent-*.yaml` (nine)
- `setup/shims.mjs`
- `setup/shims.test.ts`
- `setup/manifest.test.ts`
- `agents/shared/workflows.test.ts` (template ↔ dogfood equality, `checkWrapper` on rendered templates)

**Approach:**
- Manifest: the agent names, each with its prompt ids and workflow file; labels with name, colour and description (the twelve in the origin, with these colours: `#c2e0c6` for every `agent-*` marker, `#5319e7` for every `agent:*` label except `agent:in-progress` (`#fbca04`) and `agent:blocked` (`#b60205`); `agent:in-progress` and `agent:blocked` are created explicitly like the rest); `CENTRAL_REPO = ScaleupCopilot/ai-sdlc-workflow`.
- Templates: copy each dogfood wrapper body. Feature-map is taken from the SETUP.md example, adjusted to the same rules. Use a generated header comment that links the user guide.
- `checkWrapper` today only matches local `uses:`. Extend it, or add a sibling, so it also matches the central `uses:` form for rendered templates.
- Shim functions: render(agent, ref), hash, classify(existing text) → absent / managed-unchanged / edited / unmanaged, rewriteRef(text, ref).

**Execution note:** Write the template ↔ dogfood equality test first; it pins the templates.

**Test scenarios:**
- Each rendered template passes the wrapper rules and calls `ScaleupCopilot/ai-sdlc-workflow/.github/workflows/<agent>.yaml@v1`.
- Each dogfood wrapper equals its template after the header and `uses:` are normalised. Changing a dogfood `if:` makes this test fail.
- Manifest agent names equal the resolver's list and the called workflows in `EXPECTED`. Manifest prompt ids, flattened, equal `PROMPT_IDS`.
- Every `agent:<x>` and `agent-verified`/`agent-triaged` string in `.github/workflows/*.yaml`, `agents/**/*.ts` and `agent-tools/*.sh` that is used as a label is in the manifest (allowlist non-label names such as `agent-tools` and concurrency prefixes).
- Classification: a freshly rendered shim is unchanged-managed. Editing one character makes it edited. A file without a marker is unmanaged.
- rewriteRef changes `@v1` to `@v1.1` and `@<sha>` to `@v2` on central `uses:` lines only. It leaves other `uses:` lines and comments alone. Text with no central line reports "no ref line".

**Verification:** Unit and workflow tests pass. Templates lint clean under actionlint (CI lints only `.github/workflows`, so lint the rendered templates in a test or the smoke run).

### U3. File plan and apply: shims and `.agents/`

**Goal:** Turn the selection, the ref and the current files into a list of actions, and apply them unless it is a dry run.

**Requirements:** R1, R3, R4, R5, R6, R11, R12 (KTD3, KTD5)

**Dependencies:** U2

**Files:**
- `setup/agents-dir.mjs`
- `setup/files.mjs`
- `setup/files.test.ts`

**Approach:**
- Selection: `agents:` from the working-tree `.agents/config.yaml` if it is set, else `--agents` when `config.yaml` will be created, else all agents. Conflict rule per KTD5.
- Starter content: `CODING_STANDARDS.md` with headings and HTML comment hints; `config.yaml` with every key commented and showing its default (taken from the defaults in `agents/shared/agents-config.ts`, checked by a drift test). `agents:` is written uncommented only when `--agents` was given. `prompts/README.md` plus `prompts/<id>/README.md` for the selected agents' ids.
- Each action is `{path, kind: create|update|remove|skip|unchanged, reason}`. Apply writes, or deletes, only those actions. Dry run returns the same list unapplied.

**Test scenarios:**
- Empty repo, all agents: nine shims plus every starter file are planned as create. Applying writes them, and a second plan shows all as unchanged.
- `--agents review,verify` on an empty repo: two shims; `config.yaml` has an uncommented `agents: [review, verify]`; README folders only for `review` and `verify`.
- `config.yaml` exists with no `agents:`, and `--agents` is given: stops with the "edit agents:" message and writes nothing.
- An existing `CODING_STANDARDS.md` with custom text is skipped and unchanged.
- Re-run with a new ref: an unchanged shim is updated in full. An edited shim gets only its ref changed, and the rest of its edits survive byte for byte.
- Remove `verify` from `agents:`: its unchanged shim is removed. An edited one is skipped with "edited; delete by hand". A hand-copied `agent-verify.yaml` without a marker is left alone.
- Dry run: same actions, and the file tree is unchanged afterwards.
- Covers R5: a fully commented starter `config.yaml` parses with `parseAgentsConfig` to the defaults.

**Verification:** Tests run against temp directories and pass.

### U4. GitHub side: repo, ref check, labels, readiness, setting values

**Goal:** Every GitHub interaction, behind one injectable `gh` runner.

**Requirements:** R2, R8, R9, R10, R12 (KTD4, KTD6)

**Dependencies:** U2

**Files:**
- `setup/github.mjs`
- `setup/ask.mjs`
- `setup/github.test.ts`

**Approach:**
- The runner runs `gh` with argv and optional stdin, and returns `{code, stdout, stderr}`. Tests pass a fake runner that answers based on its arguments.
- Ref check: `gh api repos/<central>/commits/<ref>`. A 404 stops the run; any other failure warns.
- Labels: list names, plan create for missing ones, and on apply treat an "already exists" error as skipped.
- Readiness per KTD6, each item one of present / missing / unknown (App: installed / not installed / unknown).
- Asking: only for items that are missing, only with a TTY and without `--dry-run` or `--no-input`. Hidden input for the token. A file path for the private key; read the file and pass it on stdin. The variable is plain input. An empty answer skips.

**Test scenarios:**
- Ref check: 200 continues. A 404 error names the ref and suggests `--ref`. A network error warns and continues.
- Labels: with 3 of 12 existing, the plan creates 9. An existing label with a different colour is not edited. A create that fails with "already exists" counts as skipped.
- Secrets: `gh secret list` returning names marks each one present or missing. A 403 marks both unknown, not missing.
- App: no listing succeeds → unknown. An org listing that succeeds without the app → not installed. A listing with the app on `all` repositories → installed.
- Setting: the fake runner sees `gh secret set CLAUDE_CODE_OAUTH_TOKEN` with the value on stdin and not in argv. An empty answer makes no call. With no TTY, nothing is asked.
- No output, summary or error text contains a secret value (assert against a sentinel value).

**Verification:** Tests pass with no network.

### U5. CLI entry, summary and packaging

**Goal:** `npx github:ScaleupCopilot/ai-sdlc-workflow setup` works end to end.

**Requirements:** R1–R12 (KTD1, KTD4, KTD8)

**Dependencies:** U3, U4

**Files:**
- `bin/ai-sdlc-workflow.mjs`
- `setup/cli.mjs`
- `setup/cli.test.ts`
- `package.json` (`version`, `bin`, `files`, a `test:setup` script included in `test`)
- `tsconfig.json` (`allowJs`, `checkJs`, include `setup/` and `bin/`)

**Approach:**
- Flags: `setup`, `--dry-run`, `--ref <ref>`, `--pin major|minor`, `--agents a,b`, `--no-input`, `--help`. Unknown flags and a bad `--pin` fail with usage.
- Order as in the High-Level Technical Design. Errors exit non-zero with one clear line.
- Summary grouped by Shims / `.agents/` / Labels / Readiness, each line with a status and a reason. It ends with next steps: commit and merge to the default branch, plus the public-repo `pull_request_target` policy reminder when the repo is public.
- KTD8: stop when the repo is `ScaleupCopilot/ai-sdlc-workflow`.

**Execution note:** Mostly wiring. Finish with a smoke run of the bin in a scratch git repo using `--dry-run`, then a real run, against a fake `gh` on `PATH`. Also check `npm pack --dry-run` lists `bin/`, `setup/` and the templates.

**Test scenarios:**
- `--pin minor` with version `1.1.0` gives ref `v1.1`. The default gives `v1`. `--ref abc123` wins over both.
- Running in the central repo stops with the KTD8 message.
- A dry run prints "would create" lines and leaves the tree and the fake label state unchanged.
- Integration: from an empty scratch repo, a full run with the fake `gh` creates files and labels. A second run reports everything unchanged or skipped.

**Verification:** `npm test` and `npm run typecheck` pass. The smoke run behaves as the summary says.

### U6. User guide, docs and release process

**Goal:** Users know how to run and re-run the tool. Releases keep the floating tags and the package version right.

**Requirements:** R2, R13 (KTD4)

**Dependencies:** U5

**Files:**
- `docs/CONSUMER-SETUP.md` (new user guide)
- `docs/SETUP.md` ("Adopting the workflows" points at the command first, with the manual copy as fallback; prompt-overrides rules mention README files; `agents:` key added to the settings table)
- `README.md` (link the guide and the `setup/` folder)
- `docs/RELEASING.md` (bump `package.json` `version` before tagging; create or move `vX` and `vX.Y` on each release)
- `.github/workflows/ci.yaml` (on a `v*.*.*` tag push, fail if the tag doesn't equal `v` + `package.json` version)

**Approach:** The guide covers prerequisites (`gh` logged in, Node 22+), the one-line run, each flag, what gets written, the created / updated / skipped / removed statuses, editing shims and what a re-run then does, choosing agents with `agents:`, the readiness report and "unknown", secret prompts, and next steps (commit, merge, App install, public-repo policy). Keep the style of the existing docs: short, direct sentences.

**Test expectation:** none for the docs. The CI tag check is exercised on the next release. Run actionlint on `ci.yaml`.

**Verification:** The guide's commands match the CLI's `--help`. Actionlint passes.

---

## Verification Contract

- `npm run typecheck` (now covering `setup/` and `bin/` via `checkJs`)
- `npm test`: `agents/**/*.test.ts`, `setup/**/*.test.ts`, `agent-tools/test-*.sh`
- actionlint on `.github/workflows/` (as CI runs it), and on the rendered templates
- Smoke: run `node bin/ai-sdlc-workflow.mjs setup --dry-run`, then without `--dry-run`, in a scratch git repo with a stub `gh` on `PATH`; then `npm pack --dry-run`

## Definition of Done

- Every R1–R13 is covered by a unit, a test or the guide.
- All the commands in the Verification Contract pass.
- No secret value can reach stdout, stderr or argv (U4 sentinel test).
- The brain records the setup-command decisions (managed-shim marker, floating pin, `agents:` key, README allowance), and `per-repo-prompt-overrides` notes the README exception.
- No dead code, unused templates or leftover experiments remain in the diff.

## Sources

- Origin: `docs/ai-sdlc-migration/2026-12-14-consumer-setup-command.md`, GitHub issue #7 (with the user's answers)
- `docs/SETUP.md` (manual adoption steps, wrapper rules, one-time setup), `docs/RELEASING.md`
- `.github/workflows/agent-*.yaml` (dogfood wrappers), `agents/shared/workflows.test.ts` (`EXPECTED`, `checkWrapper`)
- `agents/shared/parse-agents-config.ts`, `agents/shared/resolve-config.ts` (`readPromptOverrides`), `agents/shared/prompts.ts` (`PROMPT_IDS`)
- Brain: `consumer-agents-config`, `per-repo-prompt-overrides`, `public-central-repo`
