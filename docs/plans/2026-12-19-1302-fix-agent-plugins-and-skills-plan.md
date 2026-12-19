---
title: Agent Plugins and Skills Load on Every Agent - Plan
type: fix
date: 2026-12-19
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
---

# Agent Plugins and Skills Load on Every Agent - Plan

## Goal Capsule

- **Objective:** Every agent run (plan, implement, implement-pr, review, verify, triage, bug-fix, feature-map, update-branch) on either harness uses the skills its prompt names. A run that cannot have those skills fails visibly and posts nothing, instead of improvising and posting output that looks normal.
- **Means:** A trusted step fetches each plugin into a root-owned folder. Claude loads it with `--plugin-dir` and opencode reads its skill folders (KTD1).
- **Authority:** Issue [#45](https://github.com/ScaleupCopilot/ai-sdlc-workflow/issues/45) and `docs/planning/2026-12-19-agent-plugins-never-load.md` set the product scope. On product behavior the Requirements below win. On mechanism the KTDs win.
- **Stop conditions:** Stop and report if headless `claude --print --plugin-dir` stops exposing plugin skills under the pinned Claude Code version. Stop and report if a default plugin's marketplace uses a source shape that KTD5 rejects.
- **Execution profile:** Cross-cutting change to all 9 called workflows, shared TypeScript, the setup CLI and docs. It is a breaking change to the consumer `plugins:` contract, so it ships as v2.0.0 per `docs/RELEASING.md` (KTD11). Ship U1 to U8 as one PR so the wrapper pin and the config change land together. U9 is a separate v1.x patch.
- **Tail ownership:** The implementer updates the brain pages named in U8, and opens the PR with the `mattpocock-skills:pr` skill.

---

## Product Contract

### Summary

Replace the `claude-plugins` install with a trusted fetch into a root-owned plugin folder that both harnesses read.
The plugins the agents need are always installed, and consumer `plugins:` entries add extras in a new harness-neutral format.
Each agent checks for its required skills before it starts, and stops without posting if one won't load.
The brain skills and the vendored skills move into the same root-owned folder.

### Problem Frame

Every agent workflow runs `claude-plugins@0.2.0 install` for each plugin. That tool clones the marketplace and sets `enabledPlugins` in `~/.claude/settings.json`. It never writes `~/.claude/plugins/installed_plugins.json` or `plugins/cache/`, so Claude Code treats no plugin as installed. Plan run [50517528056](https://github.com/ScaleupCopilot/ai-sdlc-workflow/actions/runs/50517528056/job/155875474931) shows the result: "The ce-plan skill's plugin didn't load in this session", after which the agent planned without it. A local reproduction confirmed the cause. `claude plugin list` shows only built-ins after a `claude-plugins` install.

Two earlier fixes were needed but did not fix this: `--setting-sources user,project,local` in `agent()`, and `< /dev/null` on each install. The brain tools step has the same kind of fault. `./setup` waits on an unanswered `[y/N]` prompt, so the brain skills never install. Prompts also tell the agent to fall back to bare skill names, and the triage format prompt tells it to carry on without its skill. A missing skill is therefore silent.

### Key Decisions

- **Only the new `plugins:` format is accepted.** Old `@owner/marketplace/plugin` IDs fail. (session-settled: user-directed — chosen over translating old IDs to the new format: a clean break is acceptable and keeps one parser path.) Governs R7.
- **One entry gives the same skills on both harnesses.** (session-settled: user-directed — chosen over per-harness plugin lists: consistency across Claude and opencode is required.) Governs R9.
- **The plugins the agents need are always installed. `plugins:` lists extras.** A consumer list can no longer remove a plugin a central prompt depends on. Governs R8.

### Requirements

**Install and load**

- R1. All 9 called workflows install the required plugins and the configured extras before the agent runs, on both harnesses.
- R2. On `claude`, each installed plugin's skills are available as `<plugin>:<skill>`. On `opencode`, each plugin's skill folders are in the opencode config's `skills.paths`.
- R3. If any plugin cannot be fetched or resolved, the job fails before the consumer setup command runs, and names the plugin and the reason.
- R4. Before the agent starts, every skill its central prompt needs is confirmed installed. Otherwise the job fails and names the skill and its plugin.
- R5. If a skill still fails to load at runtime, the agent stops, the run fails, and nothing is posted.
- R6. The brain skills and the vendored `build-ticket` and `build-feature-map` skills install without an interactive prompt, the same way as plugins.

**Consumer config**

- R7. A `plugins:` entry names a public marketplace repo, a plugin, and an optional git ref. An old registry ID fails config parsing with an error that shows the new format.
- R8. The required plugins install whatever `plugins:` says. An entry with the same plugin name as a required plugin replaces its repo and ref.
- R9. The same entry gives the same skills on `claude` and `opencode`. MCP servers, hooks and commands load only on `claude`, and the docs say so.

**Trust boundary**

- R10. Plugin and skill files are root-owned and read-only before any PR code runs. The agent loads no user-level Claude settings or skills that PR code could write.

**Prompts**

- R11. Each task prompt names the skills its task uses, by plugin-qualified name. No prompt tells the agent to proceed without a named skill.

**Docs and release**

- R12. Defaults, the setup CLI, `docs/SETUP.md`, the README and the release notes use the new format, and the release notes mark it as a breaking change.
- R13. Consumers who stay on `@v1` get visible failures instead of silent improvisation when a skill does not load.

### Scope Boundaries

- No change to which plugins the agents use. The required set is compound-engineering, mattpocock-skills and ponytail, plus the default extra context7.
- No private marketplace repos. The agent job holds no GitHub credentials ([no-token-in-agent-step](../../brain/pages/no-token-in-agent-step.md)).
- No opencode support for plugin MCP servers, hooks or commands.
- No new skills for verify, update-branch or triage dedupe. None of the installed skills fits those tasks.
- No change to the opencode structured-output limit in [harness-setting-and-agent-factory](../../brain/pages/harness-setting-and-agent-factory.md).

#### Deferred to Follow-Up Work

- Fence agent pushes from `.agents/prompts/`. This is the open follow-up in `per-repo-prompt-overrides`.
- Teach the setup CLI to rewrite an existing explicit `plugins:` list. U1's error message prints the replacement line instead.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Fetch plugins ourselves into root-owned `/opt/agent-plugins/<name>`.** Claude gets one `--plugin-dir` per plugin. opencode gets each plugin's skill folders in `skills.paths`. Both read one manifest written by the install step. Verified locally: headless `claude -p --setting-sources "" --plugin-dir <dir>` lists `compound-engineering:ce-plan` and `ce-work`, and lists none without the flag. Every default plugin source has a `.claude-plugin/plugin.json`. (session-settled: user-approved — chosen over `claude plugin install` for Claude with opencode reading Claude's install records: one install path serves both harnesses and does not depend on Claude's private install state.)
- KTD2. **Entry syntax is `<owner>/<repo>:<plugin>[@<ref>]`.** The repo is a marketplace with `.claude-plugin/marketplace.json`, and `<plugin>` is its entry name. The ref may be a branch, tag or full SHA, so fetch by ref rather than `git clone --branch`. Two entries with the same plugin name fail parsing. The error for an old ID prints the new form, and the exact replacement line when the old ID is one of the four former defaults.
- KTD3. **The required set lives in central code, separate from consumer extras.** `REQUIRED_PLUGINS` holds compound-engineering, mattpocock-skills and ponytail. `DEFAULT_PLUGINS` becomes the default extras (context7). The resolver merges required plus extras, and a consumer entry replaces a required one by plugin name (R8). The resolved, merged list is what the install step reads.
- KTD4. **Central entries pin a full SHA. Consumer entries may float.** This matches the `workflows.test.ts` rule that third-party checkouts pin a full SHA. An unpinned consumer entry fetches the repo's default branch. The manifest and the step summary record the resolved commit of every plugin.
- KTD5. **Support only these marketplace source shapes:**
  - a relative path in the marketplace repo, honouring `metadata.pluginRoot`
  - `{source: "url", url, sha?}`
  - `{source: "github", repo, sha?}`

  A url or github source is fetched at its `sha`, or at its default branch when there is none. A `path` on a url or github source is the plugin root inside the fetched repo. Anything else fails and names the plugin. That includes `strict: false` entries with no `plugin.json`, and npm or git-subdir sources. The plugin's `plugin.json` `name` must equal the entry name, because that name is the skill namespace. Skill folders come from the entry's or `plugin.json`'s `skills`, else `skills/`. This reuses the resolution in `agents/shared/opencode-config.ts` (`skillDirsOf` and the source handling).
- KTD6. **Fetch in the agent job, before sudo is dropped, from public repos only.** Clone into `$RUNNER_TEMP`, never the workspace. Then copy root-owned and read-only into `/opt/agent-plugins` the way `agent-tools/install-central.sh` does: refuse an existing target, keep the env overrides for tests. A clone that fails with "not found" reports "not found or private".
- KTD7. **Package the local skills as a generated plugin named `agent-skills`.** It holds the brain skills from the pinned mindmuxai/brain.md checkout (`skills/brain-*`) and the vendored `skills/build-ticket` and `skills/build-feature-map`. The install step writes its `plugin.json`. The brain `./setup` call and the `cp` into `~/.claude/skills` go away. The `brain` CLI wrapper points at the root-owned copy.
- KTD8. **Load no skills or settings that PR code can write.** `agent()` changes `--setting-sources user,project,local` to `project,local`. "Remove repo-supplied agent settings" also removes `~/.claude/settings.json`, `~/.claude/skills`, `~/.claude/plugins`, `~/.agents/skills` and the workspace `.agents/skills`. opencode discovers skills in both `.agents/skills` folders. This closes the path where PR setup code plants a bare `ce-plan` skill that a bare-name lookup would pick up. That matters most on opencode, where skill names are always bare. Plugins no longer need user settings to load (KTD1).
- KTD9. **One table of required skills per agent, checked before the setup command.** `agents/shared/required-skills.ts` maps each prompt id to its `plugin:skill` list. A workflow step after the plugin install runs the check against the manifest. On `claude` it matches `plugin:skill`. On `opencode` it matches the bare skill name and fails if two installed plugins provide the same required bare name. The check is skipped for a prompt id whose `prompt.md` a consumer has replaced. An `append.md` does not skip it.
- KTD10. **Stop-and-report is owned by code, not prompt text.** `resolvePrompt()` appends a fixed "Required skills" block after any `append.md`, listing the required skills in the run's harness form: `plugin:skill` on `claude`, the bare name on `opencode`. It tells the agent to write `skill-unavailable.txt` to the output dir and stop if one won't load. After the produce run, a shared `assertSkillsLoaded()` checks for that file and fails before extraction or publish. Every agent calls it, whether it uses `runWithExtraction` or calls `sandcastle.run` directly. A replaced `prompt.md` gets no block, the same rule as KTD9.
- KTD11. **Release as v2.0.0, with a v1.x patch for consumers who stay on v1.** The `plugins:` change requires consumers to act, so `docs/RELEASING.md` makes it a new major. A v1.x patch removes the prompts' "carry on" fallback and adds a short instruction to stop and fail when a named skill does not load. `@v1` runs then fail visibly instead of posting output made without their skills. The v1 patch does not fix the install, because the install fix needs the v2 config format.

### High-Level Technical Design

Job flow for one agent run. New or changed steps are marked.

```mermaid
flowchart TB
  P[prepare: resolve-config merges REQUIRED_PLUGINS + consumer plugins] --> S[agent job: install agent settings root-owned]
  S --> I["NEW install plugins: clone to RUNNER_TEMP, resolve source, validate, copy to /opt/agent-plugins, write manifest"]
  I --> L["NEW package agent-skills: brain + build-ticket + build-feature-map"]
  L --> O[write opencode config from manifest]
  O --> C["NEW check required skills for this prompt id"]
  C --> D[drop sudo]
  D --> U[consumer setup command]
  U --> R["CHANGED remove repo-supplied settings, plus ~/.claude settings, skills, plugins and both .agents/skills"]
  R --> A["agent(): claude --setting-sources project,local --plugin-dir ... | opencode skills.paths"]
  A --> X{skill-unavailable.txt?}
  X -->|yes| F[fail run, nothing posted]
  X -->|no| E[extraction / publish as today]
```

Plugin manifest (directional, not a spec): one entry per plugin with `name`, `dir`, `skillDirs`, `skills` (the bare skill names found), `repo`, `ref` and `commit`. The `agent-skills` plugin is listed like any other.

### Assumptions

- The compound-engineering skills the prompts use (ce-plan, ce-work, ce-code-review, ce-debug) work without bun. The install warning said its packages need bun. U6 verification confirms this in a real run. If a used skill fails without bun, install a pinned bun in the plugin step.
- context7's MCP server loads under `--plugin-dir` in headless `--print`. Only skill loading was verified. If it doesn't load, document context7 as having no effect in CI, rather than adding MCP wiring.

### Risks and Dependencies

| Risk | Mitigation |
| --- | --- |
| A future Claude Code version changes `--plugin-dir` | The R4 check reads only the manifest, so it cannot detect this. The guards are the version pin and the KTD10 runtime stop. Re-run the Verification Contract's "Live run, claude" gate whenever the pinned Claude Code version changes. |
| A marketplace moves a plugin or changes source shape | Central entries pin SHAs (KTD4). Unsupported shapes fail with the plugin named (KTD5). |
| Consumers upgrade the wrapper pin without changing `plugins:` | Prepare fails with the replacement line (KTD2). The existing "Fix .agents/ on `<default>`" comment surfaces it. |
| Root-owned `/opt` is defense in depth, not a hard boundary, since docker gives root | The behaviour is unchanged from today's `/opt/agent-tools`. The docs already state this. |
| Bare-name collisions on opencode | The KTD9 check fails on a duplicate required bare name. |

---

## Implementation Units

### U1. Plugin entry format and required set in config

- **Goal:** Parse, validate and resolve the new `plugins:` format, and merge the required set with consumer extras.
- **Requirements:** R7, R8, R12 (defaults)
- **Dependencies:** none
- **Files:** `agents/shared/parse-agents-config.ts`, `agents/shared/agents-config.ts`, `agents/shared/resolve-config.ts`, `setup/agents-dir.mjs`, `agents/shared/agents-config.test.ts`, `agents/shared/resolve-config.test.ts`, `setup/files.test.ts`
- **Approach:**
  1. Add a structured entry type (repo, plugin, optional ref) and parse each string per KTD2. `AgentsSettings.plugins` and `checkResolved()` move to that type.
  2. Add `REQUIRED_PLUGINS`, and turn `DEFAULT_PLUGINS` into the default extras, all with full-SHA refs (KTD3, KTD4). Fix the stale "except feature-map" comment.
  3. The resolver emits the merged list. The prepare `plugins` output stays one entry per line, in the new format.
  4. Mirror the defaults in `setup/agents-dir.mjs` and its starter comment.
- **Patterns to follow:** hand-rolled validation with `invalid()` / `nonEmptyString()` in `parse-agents-config.ts`, not Zod.
- **Test scenarios:**
  - `EveryInc/compound-engineering-plugin:compound-engineering` parses to repo, plugin and no ref.
  - `owner/repo:plugin@v1.2` and `owner/repo:plugin@<40-hex sha>` parse with that ref.
  - `@EveryInc/every-marketplace/compound-engineering` fails, and the error contains `EveryInc/compound-engineering-plugin:compound-engineering`.
  - An unknown old ID fails with the generic new-format hint.
  - `owner/repo`, `owner/repo:`, `:plugin` and `a/b/c:d` each fail and name `plugins[<i>]`.
  - Two entries with plugin name `ponytail` fail.
  - Omitted `plugins:` resolves to required plus context7.
  - `plugins: []` resolves to the required set only.
  - A consumer `compound-engineering` entry at another ref replaces the required entry.
  - The `setup/agents-dir.mjs` defaults equal `DEFAULT_PLUGINS`.
- **Verification:** The config tests pass with the new format, and no test fixture uses an old ID.

### U2. Plugin installer

- **Goal:** Fetch, resolve, validate and install each plugin root-owned, and write the manifest.
- **Requirements:** R1, R3, R10
- **Dependencies:** U1
- **Files:** `agents/shared/install-plugins.ts` (new), `agents/shared/install-plugins.test.ts` (new), `agents/shared/plugin-source.ts` (new, the source and skill resolution moved out of `opencode-config.ts`), `agent-tools/install-plugins.sh` (new, the root copy), `agent-tools/test-install-plugins.sh` (new)
- **Approach:**
  1. For each resolved entry, fetch the marketplace repo at its ref into `$RUNNER_TEMP`, without credentials (KTD6).
  2. Resolve the entry's source per KTD5, fetching a url or github source as a second repo.
  3. Validate `plugin.json` and its name, collect skill folders and skill names, and record the resolved commit.
  4. Stage every plugin, then hand off to the shell script for the root-owned copy into `/opt/agent-plugins` and the manifest.
  5. Write the plugin, ref and commit table to the step summary.
  6. Any failure exits non-zero and names the plugin.
- **Patterns to follow:** `agent-tools/install-central.sh` (staging, root copy, refuse-if-exists, `INSTALL_SUDO` / `INSTALL_OWNER` test overrides). The resolution code in `agents/shared/opencode-config.ts`.
- **Execution note:** Test against local git fixture repos over `file://`, never the network.
- **Test scenarios:**
  - A marketplace with a relative-path plugin installs, and its manifest entry lists its skill names and commit.
  - A plugin under `metadata.pluginRoot` resolves.
  - A `{source:"url", sha}` plugin is fetched from the second repo at that sha.
  - A `{source:"github", repo}` plugin with no sha uses the default branch, and the manifest records the commit.
  - A `{source:"url", url, path, sha}` plugin installs from that subfolder of the fetched repo.
  - A ref given as a full SHA is fetched.
  - A missing ref fails and names the plugin and ref.
  - A missing repo fails with "not found or private".
  - A missing marketplace entry fails.
  - A `strict: false` entry with no `plugin.json` fails.
  - An npm source fails.
  - A `plugin.json` name that differs from the entry name fails.
  - A plugin with no skills (context7) installs, with an empty skill list.
  - The installed tree is root-owned and has no write bits (shell test with overrides).
  - An existing target dir makes the shell installer refuse.
- **Verification:** The installer tests pass, and a run against the four default entries installs all four.

### U3. `agent-skills` local plugin

- **Goal:** Install the brain and vendored skills non-interactively as one root-owned plugin.
- **Requirements:** R6, R10
- **Dependencies:** U2
- **Files:** `agents/shared/install-plugins.ts`, `agents/shared/install-plugins.test.ts`
- **Approach:**
  1. After the fetched plugins, build `agent-skills` per KTD7 from the brain checkout's `skills/brain-*` and the trusted `/opt/agent-code/skills/{build-ticket,build-feature-map}`.
  2. Generate its `plugin.json` and add it to the manifest.
  3. When `brain` is false, leave out the brain skills.
- **Test scenarios:**
  - With brain on, `agent-skills` holds `brain-page`, `brain-ingest`, `brain-bootstrap`, `brain-setup`, `build-ticket` and `build-feature-map`.
  - With brain off it holds only `build-ticket` and `build-feature-map`.
  - The generated `plugin.json` has name `agent-skills`.
- **Verification:** The manifest lists `agent-skills` with the expected skill names.

### U4. Harness wiring

- **Goal:** Make both harnesses load the installed plugins from the manifest.
- **Requirements:** R2, R9, R10
- **Dependencies:** U2
- **Files:** `agents/shared/common.ts`, `agents/shared/agent-factory.test.ts`, `agents/shared/opencode-config.ts`, `agents/shared/opencode-config.test.ts`
- **Approach:**
  1. `agent()` reads the manifest from its root-owned location and adds one shell-quoted `--plugin-dir` per plugin to the `claude` prefix. It uses `--setting-sources project,local` (KTD8).
  2. A missing or unreadable manifest throws, failing closed like `AGENTS_CONFIG_DIR`.
  3. `opencode-config.ts` builds `skills.paths` from the manifest's skill dirs and drops the `~/.claude` lookup. A plugin with no skills logs a notice and adds nothing.
- **Patterns to follow:** the existing `buildPrintCommand` wrapper and its loud failure when the prefix doesn't match.
- **Test scenarios:**
  - With a two-plugin manifest, the command starts `claude --setting-sources project,local --plugin-dir <a> --plugin-dir <b> --print`.
  - A plugin dir with a space or quote is shell-quoted.
  - A missing manifest throws.
  - The opencode provider gets no Claude flags.
  - opencode `skills.paths` equals the manifest's skill dirs in order.
  - A no-skill plugin adds nothing to `skills.paths`.
- **Verification:** The factory and opencode-config tests pass, and the command regex test pins the new shape.

### U5. Required-skill check and stop-and-report

- **Goal:** Fail before the setup command when a required skill is missing, and fail without posting when a skill won't load at runtime.
- **Requirements:** R4, R5
- **Dependencies:** U2, U4
- **Files:** `agents/shared/required-skills.ts` (new), `agents/shared/check-required-skills.ts` (new CLI), `agents/shared/required-skills.test.ts` (new), `agents/shared/prompts.ts`, `agents/shared/prompts.test.ts`, `agents/shared/run-with-extraction.ts`, `agents/shared/run-with-extraction.test.ts`, `agents/implement/implement.ts`, `agents/bug-fix/bug-fix.ts`, `agents/feature-map/feature-map.ts`
- **Approach:**
  1. Build the table per KTD9, from the current prompts:

     | Prompt id | Required skills |
     | --- | --- |
     | plan | `compound-engineering:ce-plan` |
     | implement | `compound-engineering:ce-work`, `mattpocock-skills:pr` |
     | implement-pr | `compound-engineering:ce-work` |
     | review | `compound-engineering:ce-code-review`, `ponytail:ponytail-review` |
     | bug-fix | `compound-engineering:ce-debug`, `mattpocock-skills:pr` |
     | feature-map | `agent-skills:build-feature-map` |
     | triage-format | `agent-skills:build-ticket` |
     | verify, update-branch, triage-dedupe | none |

  2. The check CLI takes a prompt id and the harness, reads the manifest and the override files in `AGENTS_CONFIG_DIR`, and exits non-zero naming each missing skill and its plugin.
  3. Add the KTD10 block in `resolvePrompt()`, in the run's harness form.
  4. Add `assertSkillsLoaded()` to `agents/shared`. Call it in `runWithExtraction` before extraction or parsing, on both paths. Also call it directly after `sandcastle.run` in `implement.ts`, `bug-fix.ts` and `feature-map.ts`, which do not use a shared runner.
  5. A test asserts that every `plugin:skill` a central prompt names is in the table, and that the table names nothing the prompt doesn't.
- **Patterns to follow:** `prompt-args.test.ts`, which checks script declarations against the central prompts.
- **Test scenarios:**
  - plan with compound-engineering installed passes.
  - plan with compound-engineering missing fails and names `compound-engineering:ce-plan`.
  - review with ponytail missing fails and names `ponytail:ponytail-review`.
  - On opencode, two installed plugins with a `code-review` skill do not fail review, because review requires `ce-code-review`.
  - On opencode, a required bare name provided twice fails.
  - With a consumer `agent-prompt.plan.prompt.md` present, the check passes even with compound-engineering missing.
  - With only `append.md`, the check still runs.
  - The resolved plan prompt ends with the "Required skills" block after the append text.
  - On `claude` the block names `compound-engineering:ce-plan`. On `opencode` it names `ce-plan`.
  - When implement's `sandcastle.run` leaves `skill-unavailable.txt`, the script throws before publish handoff.
  - A replaced prompt gets no block.
  - When the produce run writes `skill-unavailable.txt`, the run throws before extraction and its message names the skill.
  - The table matches the skills the central prompts name.
- **Verification:** The new tests pass, and a plan run with compound-engineering removed fails at the check step.

### U6. Workflow steps

- **Goal:** Replace the install steps in all 9 called workflows and lock the order with tests.
- **Requirements:** R1, R3, R4, R6, R10
- **Dependencies:** U2, U3, U4, U5
- **Files:** `.github/workflows/{plan,implement,implement-pr,review,verify,triage,bug-fix,feature-map,update-branch}.yaml`, `agents/shared/workflows.test.ts`
- **Approach:**
  1. "Install Claude Code and plugins" installs only the pinned Claude Code. A new "Install plugins and skills" step runs U2 and U3. A new "Check required skills" step runs U5 with the workflow's prompt id (triage runs it for `triage-format`).
  2. Step order, matching the High-Level Technical Design: "Install plugins and skills", "Write opencode config", "Check required skills", "Drop sudo".
  3. Remove the brain `./setup`, the triage and feature-map `cp` steps, and `claude-plugins`. Keep the pinned brain checkout as input to U3, and move "Check out brain tools" (still gated on `brain == 'true'`) before "Install plugins and skills".
  4. Extend "Remove repo-supplied agent settings" with the five paths in KTD8.
  5. In `workflows.test.ts`:
     - update `SHARED_STEPS` and the step-name lookups;
     - add rules that no workflow references `claude-plugins`, and that plugin install and check come after "Install agent settings" and before "Drop sudo";
     - add a rule that the removal step deletes the five KTD8 paths;
    - add a rule that "Check out brain tools" comes before "Install plugins and skills";
     - replace the `< /dev/null` rule and its fixtures.
- **Patterns to follow:** the existing rule plus broken-fixture `fires(...)` tests.
- **Test scenarios:**
  - A workflow that still runs `claude-plugins install` fires the new rule.
  - Plugin install placed after Drop sudo fires.
  - A removal step missing `~/.claude/skills` fires.
  - A removal step missing `~/.agents/skills` or the workspace `.agents/skills` fires.
  - A brain checkout placed after the plugin install fires.
  - A workflow whose shared step differs from the others fires `checkSharedSteps`.
  - All 9 real workflows pass every rule.
- **Execution note:** After the unit tests pass, prove it with a real run (see the Verification Contract).
- **Verification:** `workflows.test.ts` passes, and a dogfood plan run's log shows the agent loading `compound-engineering:ce-plan`.

### U7. Prompt updates

- **Goal:** Prompts name the right skills by qualified name and never tell the agent to proceed without one.
- **Requirements:** R11
- **Dependencies:** U3, U5
- **Files:** `agents/triage/format.prompt.md`, `agents/feature-map/prompt.md`, `agents/plan/prompt.md`, `agents/implement/prompt.md`, `agents/implement-pr/prompt.md`, `agents/review/prompt.md`, `agents/bug-fix/prompt.md`, `agents/shared/prompts.test.ts`
- **Approach:**
  1. Triage format names `agent-skills:build-ticket`, drops the `~/.claude/skills/build-ticket/` path, and drops the "carry on" fallback.
  2. Feature-map names `agent-skills:build-feature-map`.
  3. Plan, implement, implement-pr, review and bug-fix keep the existing two-form wording (`plugin:skill`, or just `skill` if skills aren't prefixed). opencode loads plugin skills only by bare name. Triage format and feature-map adopt the same two-form wording.
  4. verify, update-branch and triage dedupe stay without skills. verify keeps its passing mention of `build-ticket` as context, not a load instruction.
  5. `prompts.test.ts` keeps its two-form rule and adds a rule against "carry on" fallbacks.
- **Test scenarios:**
  - No central prompt contains "carry on" or another proceed-without-the-skill instruction next to a skill.
  - Every prompt with a required skill names it in the two-form wording.
- **Verification:** The prompt tests and the U5 table test pass.

### U8. Docs, release notes and brain

- **Goal:** Document the new format and the breaking change, and correct the brain record.
- **Requirements:** R9, R12
- **Dependencies:** U1 to U7
- **Files:** `docs/SETUP.md`, `docs/CONSUMER-SETUP.md`, `README.md`, `docs/VERIFY-WORKFLOWS.md`, `docs/RELEASING.md` (release notes for the next tag), brain pages through the `brain` CLI
- **Approach:**
  1. In SETUP.md, replace the claude-plugins text, format, defaults, opencode plugins section and step order, and add the required-versus-extras rule.
  2. State that MCP servers, hooks and commands load only on `claude`, and that marketplaces must be public.
  3. Write the migration line for each former default, and mark the release as v2.0.0 (KTD11).
  4. In the brain, update `prompts-name-skills-not-slash`, `consumer-agents-config` and `harness-setting-and-agent-factory`.
- **Test expectation:** none — documentation only.
- **Verification:** No doc mentions `claude-plugins` or an old-format ID, except the migration table.

### U9. v1.x patch: fail visibly when a skill does not load

- **Goal:** `@v1` consumers stop getting normal-looking output made without the agent's skills.
- **Requirements:** R13
- **Dependencies:** none. Branch from the latest v1 tag, not from the v2 work.
- **Files:** `agents/triage/format.prompt.md`, `agents/plan/prompt.md`, `agents/implement/prompt.md`, `agents/implement-pr/prompt.md`, `agents/review/prompt.md`, `agents/bug-fix/prompt.md`, `agents/feature-map/prompt.md`, `agents/shared/prompts.test.ts`
- **Approach:**
  1. Remove the triage format "carry on" fallback.
  2. In each prompt that names a skill, add one instruction: if the named skill does not load, stop, write the reason to the run's failure file, and do not produce output. Follow the existing `failure_reason.txt` path that `finish-run.sh` reports.
  3. Release as the next v1 patch, per `docs/RELEASING.md`.
- **Test scenarios:**
  - No v1 prompt contains a proceed-without-the-skill instruction.
  - Every v1 prompt that names a skill contains the stop instruction.
- **Verification:** A v1 plan run on a runner where the plugins do not load fails with a reason that names the skill, and posts no plan comment.

---

## Verification Contract

| Gate | Command or check | Applies to |
| --- | --- | --- |
| Types | `npm run typecheck` | all units |
| Agent tests | `npm run test:agents` | U1, U2, U3, U4, U5, U6, U7 |
| Setup tests | `npm run test:setup` | U1 |
| Shell tool tests | `npm run test:agent-tools` | U2 |
| Live run, claude | Dogfood `agent:plan` on a test issue on this repo after merge to a test tag. The log shows `compound-engineering:ce-plan` loaded and no "didn't load" message. | U6 |
| Live run, failure path | Dogfood run with a consumer `plugins:` entry pointing at a missing repo. The job fails at "Install plugins and skills", before setup. | U2, U6 |
| Live run, review | Dogfood `agent:review` on a PR. The log shows `ce-code-review` and `ponytail-review` loaded. | U5, U6 |
| Live run, v1 patch | A v1 plan run fails visibly and posts nothing when its skill does not load. | U9 |

## Definition of Done

- All four test gates pass in CI.
- The three live runs behave as described in the Verification Contract.
- No file references `claude-plugins` except the migration notes.
- The required-skills table test passes against the central prompts.
- The brain pages named in U8 are updated through the CLI.
- No dead-end or experimental code from abandoned approaches is left in the diff.
