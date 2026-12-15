---
title: Reusable agent workflows - Plan
type: feat
date: 2026-12-15
origin: docs/ai-sdlc-migration/2026-12-14-reusable-agent-workflows.md
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: legacy-requirements
execution: code
---

# Reusable agent workflows - Plan

## Goal Capsule

- **Objective:** Any repo can run the nine agents by adding thin wrapper workflows. A fix to an agent reaches every consumer through a version pin instead of a hand copy. A PR cannot change the tools, code, prompts or settings used on it. PR code never shares a runner with a GitHub token or the App key.
- **Means:** One `on: workflow_call` workflow per agent. Each run is three jobs on separate runners: prepare, agent and publish (KTD4). Every job checks out its own repo at `job.workflow_sha`, installs that code root-owned under `/opt`, and runs every script from there (KTD1, KTD2). The prepare job wires in issue #5's `.agents/` resolver (KTD6).
- **Authority:** The acceptance criteria of #4 and #5 (origin docs) win on behaviour. KTDs win on mechanism. Units override neither.
- **Stop conditions:** Stop and ask if a change would:
  - put a GitHub token or the App key in a job that runs consumer or PR code;
  - run any script from the consumer checkout or the PR in the prepare or publish job;
  - change an agent's label transitions, status comment or outputs beyond what R9–R17 name.
- **Execution profile:** The workflow invariant test (U3) comes before the workflows it checks. Shell scripts are test-first against stub binaries, as `agent-tools/test-agent-tools.sh` does today. End-to-end checks run after merge (KTD9).

---

## Product Contract

### Summary

Move the nine `agent-*.yaml` workflows from `roughley/startup-sourcing` into this repo as reusable workflows, split into prepare, agent and publish jobs. Load the tools, agent code and skills from the pinned central commit into root-owned `/opt`. Wire in the `.agents/` settings from #5. This repo dogfoods its own wrappers. The release process gives consumers a moving `v1` tag and SHA pins Dependabot can bump.

### Problem Frame

Each of the nine workflows holds its whole job, and the agent scripts run from the consumer checkout. A fix has to be copied into every repo by hand (see origin: docs/ai-sdlc-migration/2026-12-14-reusable-agent-workflows.md). Under `pull_request_target`, review, verify, implement-pr and update-branch run agent scripts from the PR head's own checkout, so a PR can change the code that runs on it. In the same job, PR code (`npm install`, or commands the agent runs) can reach the token steps that follow: the runner has passwordless `sudo`, values written to `$GITHUB_ENV` carry over, and processes outlive their step. The #5 resolver exists, but no workflow calls it yet.

### Requirements

**Reusable workflows (#4)**

- R1. A wrapper that calls a central workflow at a tag or SHA runs the agent with the same label transitions, status comment and PR output as today.
- R2. Tools, agent code, prompts and skills come from the central repo at the commit the caller's pin resolved to. They never come from the consumer commit or the PR branch, and they are root-owned.
- R3. No agent step has a GitHub token in its environment, and no job that runs consumer or PR code holds an App token or the App key.
- R4. Wrappers pass secrets and the App client id explicitly, so a wrapper in another account or org resolves the workflow and every checkout succeeds.
- R5. Each wrapper's `permissions:` cover what its called workflow needs, and the required set per agent is documented.
- R6. Under `pull_request_target` (review, verify, implement-pr, update-branch), the PR head is the agent's working directory, and the PR cannot change the tools, code, prompts or settings the run uses.
- R7. A `v1.x.y` release moves `v1`, so a consumer pinned to `@v1` picks it up. A consumer pinned by SHA with a version comment gets Dependabot bumps.
- R8. All nine agents keep today's behaviour, except for the changes R9–R17 name.

**Per-repo settings, workflow half (#5)**

- R9. Issue agents check out the default branch. Implement and bug-fix open PRs against it and count commits against it. Update-branch keeps using the PR's base.
- R10. A `setup` command in `.agents/config.yaml` replaces `npm install`. Without one, no project install runs.
- R11. The configured `plugins` are installed, and the brain tools only when `brain` is on.
- R12. A PR that edits `.agents/` runs with the default branch's version (the resolver reads git objects, per #5).

**Hardening and scope calls (confirmed 2026-12-15)**

- R13. PR code cannot reach a GitHub token or the App key. The Claude token is exposed to PR code that runs during the agent job; this is accepted and documented. The agent job removes a PR-supplied `.sandcastle/.env` and `.claude/` before the agent runs.
- R14. In this repo, triage runs only for issues opened by an owner, member or collaborator. The documented consumer wrapper includes the same gate by default.
- R15. Review, implement-pr and update-branch handle fork PRs up front. Review posts its review without pushing. The other two refuse with a status message. Verify and feature-map refuse fork PRs on any event other than `labeled`, enforced in the called workflow.
- R16. Triage and feature-map install their skills from the vendored copies in `skills/`, not from the private `sdlc-skills` repo.
- R17. A run that fails before its status comment exists still comments on the issue or PR with the run URL and applies the blocked label. Today such a failure leaves no trace.

### Key Decisions

- **The central repo is public.** Governs R4. (session-settled: user-directed — chosen over moving every consumer into the ScaleupCopilot org: GitHub only shares private reusable workflows within one owner; brain `public-central-repo`.)
- **This repo dogfoods its own wrappers.** Governs R1, R8. (session-settled: user-directed — chosen over a throwaway test repo.)
- **Skills are vendored.** `build-ticket` and `build-feature-map` were copied into `skills/` from `sdlc-skills@402ca90`. Governs R16. (session-settled: user-directed — chosen over keeping the private repo, which blocks outside consumers.)
- **Each run is three jobs.** Governs R3, R6, R13. (session-settled: user-directed — chosen over one job with in-job patches: sudo, `LD_PRELOAD`, background processes and the App key in the token refresh can't be closed inside one job; brain `no-token-in-agent-step`.)
- **One PR.** All nine workflows land together. (session-settled: user-directed — chosen over a pilot PR first.)
- **Hardening, the triage gate, fork handling and pre-status failure reporting are in scope.** Governs R13–R15, R17. (session-settled: user-approved at the scope check and plan review.)
- **No feature-map wrapper in this repo.** It would fire on most PRs, and the repo has no feature map. Feature-map is verified when startup-sourcing migrates. (session-settled: user-approved.)

### Acceptance Examples

- AE1. **Covers R2, R6.** Given a PR that edits `agents/review/prompt.md` and `agent-tools/agent-status.sh` in this repo, when `agent:review` is added, then the run uses the default branch's prompt and tools.
- AE2. **Covers R3, R13.** Given a PR whose `npm ci` postinstall writes `LD_PRELOAD` to `$GITHUB_ENV`, starts a background process, and `sudo`-overwrites `/opt/agent-tools`, when a PR agent runs, then the publish job's token, the App key, and the tools publish runs are unaffected.
- AE3. **Covers R9, R10.** Given a consumer whose default branch is `trunk` and whose `.agents/config.yaml` sets `setup: make deps`, when implement runs, then the branch is cut from `trunk`, `make deps` runs, and the draft PR targets `trunk`.
- AE4. **Covers R15.** Given a fork PR labelled `agent:update-branch`, then the run refuses at once with a status message and pushes nothing.
- AE5. **Covers R14.** Given an issue opened in this repo by an account with no association, then triage does not start.
- AE6. **Covers R13.** Given an agent job whose output bundle holds a commit that does not descend from the PR head, or that touches paths outside feature-map's fence, then publish refuses to push and marks the run blocked.

### Scope Boundaries

- Prompt overrides (`per-repo-prompt-overrides`), generating wrappers (`consumer-setup-command`), and switching startup-sourcing over (`migrate-startup-sourcing`) stay out.
- No change to agent prompts or agent TypeScript behaviour, beyond the paths, inputs and file handoffs the move needs.

### Deferred to Follow-Up Work

- Making review re-read the PR head SHA when a run starts, to avoid the feature-map-then-review push race on implement's draft PRs.
- A back-off for triage when the default branch has an invalid `.agents/config.yaml`. Today it fails on every edit of every un-triaged issue.
- Dropping the obsolete `.sandcastle/` entry from feature-map's product filter.
- Automating the `v1` tag move with a release workflow.
- Keeping the vendored skills in sync with `sdlc-skills`.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Self-checkout at `job.workflow_sha`.** Each job checks out `job.workflow_repository` at `job.workflow_sha`, which GitHub resolves once per run from the caller's pin. This replaces the origin's proposed `tools-ref` input. An input default can't follow `@v1` or a SHA pin, and the `github.*` context in a called workflow names the caller. GitHub added `job.workflow_*` in September 2026. It is not on GitHub Enterprise Server, which is unsupported for now.
- KTD2. **One root-owned runtime under `/opt`, installed per job.** Each job sets up Node first. It then checks the central repo out into the workspace, runs `npm ci --ignore-scripts` (with a pinned `ccusage` added to `package.json`), and copies it root-owned: tools to `/opt/agent-tools`, and agent code with its `node_modules`, `tsconfig.json` and `skills/` to `/opt/agent-code`. Then the workspace copy is deleted. In prepare and publish this keeps scripts out of reach of the consumer checkout. In the agent job it is a convenience, not a boundary: the setup command runs PR-influenced code with `sudo` (dropped before the agent runs, though the docker group still reaches root), and the agent's output is untrusted anyway (KTD4). Every script runs through a root-owned launcher that calls `/opt/agent-code`'s `tsx` with `/opt/agent-code/tsconfig.json`. Nothing uses `npx tsx` or a relative `agents/` path. Follows brain `agent-tools-from-trusted-ref`.
- KTD3. **Shared logic moves to root-owned scripts, and the YAML stays per agent.** The bundle push, thread replies, failure reporting and cleanup move into scripts in `agent-tools/`, tested against stubs. A composite action would need its own ref, and that ref can't follow the caller's pin. There are nine called workflows, one per agent, so each wrapper maps to one workflow. Implement and bug-fix stay separate.
- KTD4. **Three jobs, three trust levels.**
  - **prepare** holds the App token. It runs only central code: preflights, labels and status, the resolver, and context fetches, with the consumer checkout as data only. It never runs consumer or PR code. Its outputs (context files, resolved config) go to the agent job as an artifact, and its job outputs (`base_branch`, `setup`, `plugins`, `brain`, `proceed`) reach the other jobs through `needs`.
  - **agent** runs on a fresh runner with no App token and no App key. It checks out the consumer with a read-only `github.token`, without persisted credentials. It installs Claude Code, plugins and brain before the consumer `setup`, then runs the agent with only `CLAUDE_CODE_OAUTH_TOKEN`. It uploads `OUTPUT_DIR`, `usage.json` and a git bundle of new commits.
  - **publish** runs on a fresh runner with `if: always()`. It never runs consumer or PR code. It treats the agent artifact as untrusted data: it validates every payload, checks the bundle descends from the expected head, re-applies path fences, then pushes and posts. It reports done, blocked or cancelled from the agent job's result.
- KTD5. **Wrappers own the trigger, the gate, concurrency and permissions, and pass inputs explicitly.** Called workflows declare `inputs.app-client-id` and named `secrets` (`AGENT_APP_PRIVATE_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`). Wrappers pass them by name instead of `secrets: inherit`, which is not documented to work across owners. Concurrency lives only in the wrapper, with today's group strings, so the caller and callee can't cancel each other. Gates that need more than the event payload (triage's body checks, feature-map's diff) stay as a first job in the called workflow. Security gates the called workflow can see in `github.event` (fork refusals) are enforced there too, not only in the wrapper. Wrappers keep today's `name:`, because the status heading comes from it.
- KTD6. **Order of the #5 wiring.** In prepare: check out the consumer (`fetch-depth: 0`), run the resolver from `/opt`, and put its output in the artifact. A resolver failure posts a reason saying to fix `.agents/config.yaml` on the default branch, not "re-add the label". In the agent job, the resolved config is copied root-owned to `/opt/agents-config` and `AGENTS_CONFIG_DIR` is set in each step's `env:`, before anything else runs. Implement, bug-fix, explore and triage check out `github.event.repository.default_branch` directly, since the resolver can't run before a checkout.
- KTD7. **Brain lives outside the workspace.** The brain checkout moves to `$RUNNER_TEMP`, so feature-map's path fence never sees it as an untracked file.
- KTD8. **The status comment spans jobs.** `agent-status.sh` finds its comment by a marker that today includes `GITHUB_JOB`. It changes to key on the run id and status label, so prepare and publish update the same comment. The publish job's failure path also covers R17: when prepare failed before posting status, publish posts a plain comment with the run URL.
- KTD9. **Verification is static before merge and end-to-end after.** The local `uses: ./` in this repo's wrappers resolves at the default-branch tip, and here `github.sha == job.workflow_sha`. So dogfood runs can't test a PR's own workflow changes, and can't catch a leftover `github.sha`. U3's static invariant test plus `actionlint` in CI cover that gap. A post-merge checklist covers behaviour, starting with explore.
- KTD10. **Explore is the template.** The origin defaulted to review, assuming review pushes nothing, but it does push. Explore is issue-triggered, pushes nothing, and touches every shared step, so it is built first and the other eight follow its shape.

### High-Level Technical Design

```mermaid
flowchart TB
  W[Consumer wrapper: trigger, if, concurrency, permissions] -->|uses at pin, explicit secrets| G
  subgraph G[Called workflow at job.workflow_sha]
    P[prepare: App token, /opt runtime, preflights, status, resolver, fetch context]
    A[agent: fresh runner, read-only checkout, Claude Code + plugins + brain, consumer setup, agent run, bundle]
    U[publish: fresh runner, App token, /opt runtime, validate artifact, push bundle, post results, report]
    P -->|artifact: context + resolved config; outputs via needs| A
    A -->|artifact: OUTPUT_DIR + usage + git bundle, untrusted| U
    P -.->|needs, if always| U
  end
```

PR and consumer code runs only in the agent job. The agent job holds only the Claude token.

### System-Wide Impact

- **startup-sourcing is untouched.** It keeps its own nine workflows until `migrate-startup-sourcing`.
- **Cross-agent handoffs** keep firing because the publish job's App-token events land in the consumer repo: review → `gh pr ready` → verify, implement/bug-fix → `+agent:review`, implement-pr → `+agent:verify`. They rely on each wrapper keeping its `if:` at job level and on the shared concurrency group strings (U5, U6).
- **The status comment heading** now comes from the wrapper's `name:` (KTD5), and its marker from the run id (KTD8).
- **Runs take longer.** Three runners and two artifact hops add roughly one to two minutes per run.
- **This repo's Actions** gain eight label-triggered workflows. Once the repo is public, their logs are public.

### Risks & Dependencies

| Risk | Mitigation |
|---|---|
| A leftover `github.sha` or `vars.` passes every dogfood run but breaks consumers | U3 invariant test fails on both (KTD9) |
| The agent artifact carries hostile content (crafted payloads, a bundle rewriting history or touching workflows) | Publish validates payloads, checks ancestry and fences (U9, AE6) |
| The Claude token is exposed to PR code in the agent job | Accepted and documented in SETUP.md (R13) |
| `job.workflow_sha` behaves differently from the docs for local `uses: ./` | Explore is the first checklist item after merge. A failure there blocks trusting the others |
| A wrapper grants fewer permissions than the workflow requests, so the run fails at startup with no status comment | Permissions table in SETUP.md, checked by U3 against each workflow |
| A stolen publish token on this repo moves `v1` or pushes to `main` for every consumer | Rulesets on `main` and `v*` with no App bypass, confirmed before the repo goes public (U8) |
| A pending run cancelled by concurrency never reaches the workflow and leaves its trigger label on | Existing behaviour; noted in SETUP.md troubleshooting |

Dependencies:
- GitHub's `job.workflow_*` contexts (September 2026).
- The ScaleupCopilot App installed on this repo for dogfooding.
- The rulesets above in place before the repo is made public.

### Assumptions

- Under `pull_request_target` and `issues` events, a local `uses: ./` call resolves at the default-branch tip, so `job.workflow_sha` equals `github.sha` in this repo. For a remote `uses: owner/repo/...@pin`, it equals the commit the pin resolved to. The explore checklist item confirms the local case after merge.
- `vars.*` in a called workflow may not resolve for another owner, which is why the client id is an input.
- A read-only `github.token` checkout in the agent job is acceptable. It never reaches the agent process, since credentials aren't persisted.
- Consumer `setup` commands may use `sudo` in the agent job. Nothing there depends on root ownership.
- The visibility change to public is a manual step, confirmed with the user before it happens.

---

## Implementation Units

### U1. Root-owned runtime installer and launcher

- **Goal:** One script installs the central checkout into root-owned `/opt` and provides the launcher every job uses.
- **Requirements:** R2, R6; KTD2.
- **Dependencies:** none.
- **Files:**
  - `agent-tools/install-central.sh` (create)
  - `agent-tools/agent-tsx` (create)
  - `package.json`, `package-lock.json` (modify: add pinned `ccusage`)
  - `agent-tools/test-agent-tools.sh` (modify)
- **Approach:**
  1. `install-central.sh` takes the workspace checkout path. It runs `npm ci --ignore-scripts`, copies tools, agent code, `node_modules`, `package.json`, `tsconfig.json` and `skills/` into `/opt` root-owned and read-only, keeps today's `gh` retry shim, and deletes the workspace copy.
  2. `agent-tsx` runs `/opt/agent-code/node_modules/.bin/tsx --tsconfig /opt/agent-code/tsconfig.json` with the given script.
  3. Install paths are overridable by environment variable, so tests run without sudo.
- **Patterns to follow:** today's "Install agent tools" step (reference `agent-review.yaml` lines 49–58) and the stub-binary style of `agent-tools/test-agent-tools.sh`.
- **Test scenarios:**
  - Installing a fake checkout into a temporary root yields read-only copies of tools, code and skills, and removes the source directory.
  - `agent-tsx` uses the pinned tsconfig even when the working directory has a `tsconfig.json` whose `paths` remap a module.
  - A failed `npm ci` exits non-zero and leaves nothing half-installed.
- **Verification:** `npm run test:agent-tools` passes with the new cases.

### U2. Shared publish and failure scripts

- **Goal:** The logic duplicated across workflows lives in one tested place.
- **Requirements:** R1, R8, R15, R17; KTD3, KTD8.
- **Dependencies:** U1.
- **Files:**
  - `agent-tools/post-thread-replies.sh` (create)
  - `agent-tools/finish-run.sh` (create)
  - `agent-tools/agent-status.sh` (modify: marker keyed on run id and status label)
  - `agent-tools/test-agent-tools.sh` (modify)
- **Approach:**
  1. `post-thread-replies.sh` covers review's and implement-pr's reply loop, with optional thread resolution.
  2. `finish-run.sh` takes the trigger label, the retry hint, whether to add `agent:blocked`, and the agent job's result. It reproduces each workflow's end steps, plus the R17 fallback.
  3. `agent-status.sh` finds the same comment from any job of one run.
- **Patterns to follow:** the review reply loop (reference `agent-review.yaml` lines 192–211), and `agent-tools/agent-status.sh`.
- **Test scenarios:**
  - Replies: an empty list makes no calls, a comment id that doesn't resolve is skipped, and resolve mode resolves only threads marked resolved.
  - A status written under job `prepare` is updated, not duplicated, when called under job `publish` in the same run.
  - Two runs with different run ids keep separate comments.
  - Failure with a status comment: adds `agent:blocked` and posts the reason with the retry hint.
  - Failure with no status comment: posts a plain comment with the run URL (R17).
  - Cancellation: posts "cancelled or timed out". Every outcome removes `agent:in-progress`.
- **Verification:** `npm run test:agent-tools` passes.

### U9. Job handoff: agent output and publish validation

- **Goal:** The agent job packs its results, and publish accepts only what it expects.
- **Requirements:** R3, R6, R13; KTD4.
- **Dependencies:** U1.
- **Files:**
  - `agent-tools/collect-agent-output.sh` (create: runs in the agent job)
  - `agent-tools/push-bundle.sh` (create: runs in publish)
  - `agent-tools/test-agent-tools.sh` (modify)
  - `agents/shared/publish-checks.ts`, `agents/shared/publish-checks.test.ts` (create)
- **Approach:**
  1. `collect-agent-output.sh` writes a git bundle of commits past the expected base (the PR head, or the default branch for a new issue branch), and copies `OUTPUT_DIR` files and `usage.json` into the upload directory.
  2. `push-bundle.sh` fetches the bundle into a scratch ref with hooks and fsmonitor off. It requires the result to descend from the expected head and, when given a path fence, that every changed path is inside it. For every agent it refuses changes under `.github/`, except that update-branch (given `BASE_SHA`, the base tip publish fetched) may change those paths only to match the base branch. Then it pushes in lease mode (PR agents) or force mode (implement's new branch), keeping today's rejected-push classification and `failure_reason.txt`.
  3. `publish-checks.ts` validates each payload file before publish scripts use it. It checks the existing output schemas, allowed review events, and size limits. It reuses the agents' existing zod schemas where they exist.
- **Patterns to follow:** the review push block (reference `agent-review.yaml` lines 150–168), `agents/shared/feature-map-fence.ts`, and the schemas in `agents/shared/review-output.ts`.
- **Test scenarios:**
  - A bundle with one new commit on the expected head pushes with `--force-with-lease=refs/heads/<branch>:<sha>`.
  - Covers AE6. A bundle whose tip does not descend from the expected head is refused, and the reason file says so.
  - Covers AE6. A bundle touching a path outside the given fence is refused.
  - No new commits gives an empty bundle, and publish skips the push.
  - A non-fast-forward push writes "Branch advanced during … run." and exits non-zero. Other failures exit with git's status.
  - A review payload with event `APPROVE`, or a payload that fails its schema, is rejected before any GitHub call.
- **Verification:** `npm test` passes, including the new TypeScript and shell cases.

### U3. Workflow invariant check

- **Goal:** CI catches the regressions dogfooding can't see.
- **Requirements:** R2–R6, R13, R15; KTD4, KTD9.
- **Dependencies:** none (written before U4 and extended as each workflow lands).
- **Files:**
  - `agents/shared/workflows.test.ts` (create)
  - `.github/workflows/ci.yaml` (modify: add `actionlint`)
- **Approach:** Parse every `.github/workflows/*.yaml` with `yaml`. A called workflow has `workflow_call` as its only trigger. Assert the rules below against a table of expected workflows, which starts empty and gains an entry as each unit lands. U3 passes on whatever workflows exist at the time.
- **Test scenarios:**
  - Fails if a called workflow references `github.sha`, `github.workflow_sha` or `vars.`, or runs `npx`, a project `npm install` (not `-g`), or a relative `agents/` path.
  - Fails unless each called workflow has `prepare`, `agent` and `publish` jobs (plus an optional gate), with `publish` needing both and running on `always()`.
  - Fails if the agent job references `AGENT_APP_PRIVATE_KEY`, mints an App token, or holds any secret other than `CLAUDE_CODE_OAUTH_TOKEN`.
  - Fails if prepare or publish runs the consumer `setup` output or a script from the consumer checkout.
  - Fails if any `actions/checkout` omits `persist-credentials: false`, or a central checkout uses anything other than `job.workflow_repository` / `job.workflow_sha`.
  - Fails if the agent step lacks removal of `.sandcastle/.env` and `.claude/`.
  - Fails if verify or feature-map lacks its fork refusal for non-`labeled` events.
  - Fails if a called workflow sets `concurrency`, or a job's `permissions` exceed those documented for that agent.
  - Fails if a wrapper in this repo uses `secrets: inherit`, omits `app-client-id`, or (triage) lacks the author-association condition.
  - Each rule has an inline YAML fixture that breaks it, proving the rule fires.
- **Verification:** `npm test` passes on the real workflows, and each rule's fixture fails as expected.

### U4. Explore and dogfood scaffolding

- **Goal:** The first called workflow sets the three-job shape, and this repo can run it.
- **Requirements:** R1–R5, R9–R11; KTD1, KTD4–KTD7, KTD10.
- **Dependencies:** U1, U2, U9, U3.
- **Files:**
  - `.github/workflows/explore.yaml` (create)
  - `.github/workflows/agent-explore.yaml` (create: dogfood wrapper)
  - `.agents/config.yaml` (create: `setup: npm ci`)
  - `agents/shared/workflows.test.ts` (modify: register explore)
- **Approach:** Port the reference `agent-explore.yaml` into the KTD4 jobs.
  1. Prepare checks out the default branch, posts status, runs the resolver, and fetches the issue view.
  2. Agent installs Claude Code, plugins and brain from the resolver outputs, runs `setup`, then runs `explore.ts` with `AGENTS_CONFIG_DIR` set per step.
  3. Publish validates `comment.md` and runs `explore/publish.ts`.
  4. Resolver outputs reach `run:` through `env:`. The wrapper grants `contents: read` and `issues: write`, and calls `./.github/workflows/explore.yaml`.
- **Test scenarios:**
  - Invariant test covers explore and its wrapper.
  - Test expectation for runtime behaviour: none locally — verified first in the post-merge checklist.
- **Verification:** `npm test` and `actionlint` pass. After merge, labelling an issue `agent:explore` posts the comment, and the logs show `/opt` paths and three jobs.

### U5. PR agents: review, verify, implement-pr, update-branch

- **Goal:** The four `pull_request_target` agents run in the three-job shape against the PR head.
- **Requirements:** R1–R6, R8, R10–R13, R15; KTD2–KTD6.
- **Dependencies:** U4.
- **Files:**
  - `.github/workflows/review.yaml`, `.github/workflows/verify.yaml`, `.github/workflows/implement-pr.yaml`, `.github/workflows/update-branch.yaml` (create)
  - `.github/workflows/agent-review.yaml`, `.github/workflows/agent-verify.yaml`, `.github/workflows/agent-implement-pr.yaml`, `.github/workflows/agent-update-branch.yaml` (create: dogfood wrappers)
  - `agents/shared/workflows.test.ts` (modify)
- **Approach:**
  1. Port each reference workflow onto the U4 shape. Prepare scripts that need a token (`fetch-context.ts`, `verify/prepare.ts`) run in prepare. Publish scripts (`verify/publish.ts`, posting reviews, comments and replies) run in publish after U9's checks.
  2. The agent job prepares the branch with `git checkout -B "$BRANCH" "$BRANCH_HEAD_SHA"`, so a fork whose branch name matches a base branch still gets the PR head.
  3. Fork handling per R15: prepare decides, review's publish skips the push, implement-pr and update-branch refuse in prepare, and verify refuses non-`labeled` fork events.
  4. The default-branch fetch becomes the resolver's `origin/<default>`. Update-branch keeps `BASE_REF`.
  5. Verify keeps its `run_agent` gate (a prepare output) and its label-only-on-`labeled` behaviour.
  6. Review's `gh pr ready` and implement-pr's `+agent:verify` stay on the App token in publish, so the handoffs still trigger the consumer's wrappers.
- **Test scenarios:**
  - Invariant test covers all four workflows and wrappers.
  - The concurrency group `agent-mutate-pr-<n>` is byte-identical across the review, implement-pr and update-branch wrappers, and `agent-verify-pr-<n>` on verify.
  - Covers AE1 / AE2 / AE4: verified by the post-merge checklist and its drills.
- **Verification:** `npm test` and `actionlint` pass, and the checklist's PR-agent items pass after merge.

### U6. Issue agents: implement, bug-fix, triage

- **Goal:** The issue-triggered agents run in the three-job shape against the default branch.
- **Requirements:** R1–R5, R8–R11, R14, R16; KTD4–KTD6.
- **Dependencies:** U4.
- **Files:**
  - `.github/workflows/implement.yaml`, `.github/workflows/bug-fix.yaml`, `.github/workflows/triage.yaml` (create)
  - `.github/workflows/agent-implement.yaml`, `.github/workflows/agent-bug-fix.yaml`, `.github/workflows/agent-triage.yaml` (create: dogfood wrappers)
  - `agents/shared/workflows.test.ts` (modify)
- **Approach:**
  1. Implement and bug-fix: prepare runs the shape, refusal and existing-PR preflights and computes `agent/issue-<n>-<slug>`. The agent job cuts that branch from the default branch. Publish pushes it with `push-bundle.sh` in force mode, counts commits against `origin/<base_branch>`, opens the draft PR with `--base "$BASE_BRANCH"`, and adds `agent:review`.
  2. Triage keeps its gate job. `triage/prepare.ts` runs in prepare and `triage/publish.ts` in publish. The agent job installs `build-ticket` from `/opt/agent-code/skills`.
  3. This repo's triage wrapper adds `author_association` in OWNER, MEMBER or COLLABORATOR to its `if:` (R14).
  4. Each wrapper keeps its existing gate (`bug` present or absent) at job level, so one label fires one run.
- **Test scenarios:**
  - Invariant test covers all three workflows and wrappers.
  - No called workflow references `sdlc-skills`.
  - Covers AE3 / AE5: verified by the post-merge checklist.
- **Verification:** `npm test` and `actionlint` pass, and the checklist's issue-agent items pass after merge.

### U7. Feature-map

- **Goal:** Feature-map runs in the three-job shape with the vendored skill. It has no dogfood wrapper.
- **Requirements:** R1–R3, R8, R15, R16; KTD7.
- **Dependencies:** U4.
- **Files:**
  - `.github/workflows/feature-map.yaml` (create)
  - `agents/shared/workflows.test.ts` (modify)
- **Approach:**
  1. Keep the gate job. It diffs against `origin/<default branch>`, its `github.token` checkout doesn't persist credentials, and it refuses fork PRs.
  2. The agent job installs `build-feature-map` from `/opt/agent-code/skills`, and puts brain in `$RUNNER_TEMP` (KTD7).
  3. Publish pushes with `push-bundle.sh`, with the `docs/feature-map/` fence re-applied (AE6), and keeps the `agent:feature-map` label lifecycle.
- **Test scenarios:**
  - Invariant test covers feature-map, including its fork refusal.
  - No `sdlc-skills` reference.
- **Verification:** `npm test` and `actionlint` pass. End-to-end testing moves to `migrate-startup-sourcing`.

### U8. Consumer docs, release process and post-merge checklist

- **Goal:** A consumer can adopt the workflows from the docs alone, and the maintainer can release and verify them.
- **Requirements:** R4, R5, R7, R13, R14, R15.
- **Dependencies:** U4–U7.
- **Files:**
  - `docs/SETUP.md` (modify)
  - `docs/RELEASING.md` (create)
  - `docs/VERIFY-WORKFLOWS.md` (create: post-merge checklist)
  - `README.md` (modify)
- **Approach:**
  1. SETUP.md replaces the per-workflow and `github.sha` sections. It covers:
     - adoption by copying this repo's dogfood wrappers and changing `uses:` to `ScaleupCopilot/ai-sdlc-workflow/...@v1`, plus an inline feature-map wrapper;
     - explicit secrets and the client-id input;
     - the per-agent permissions table;
     - the triage author gate, on by default;
     - fork behaviour, and the Claude-token exposure in the agent job;
     - pinning by `@v1` or by SHA with a version comment, plus a Dependabot `github-actions` entry.
  2. The "How the workflows apply it" section from #5 now describes real behaviour.
  3. RELEASING.md covers:
     - `vX.Y.Z` releases and moving `v1`;
     - rulesets on `main` and `v*` with no App bypass;
     - the public-visibility step, done only after the rulesets exist.
  4. The checklist holds the per-agent checks and failure drills, explore first, including AE1, AE2, AE4 and AE6.
  5. Update the brain pages `central-agents-repo-migration` and `consumer-agents-config` through the CLI.
- **Test expectation:** none -- documentation.
- **Verification:** SETUP.md's wrapper guidance matches the dogfood wrappers, and the permissions table matches U3's expectations.

---

## Verification Contract

| Gate | Command | Applies to |
|---|---|---|
| Type-check | `npm run typecheck` | U3, U9 |
| Agent tests, including the workflow invariant test | `npm test` | U1–U7, U9 |
| Agent-tools tests | `npm run test:agent-tools` (part of `npm test`) | U1, U2, U9 |
| Workflow lint | `actionlint` (CI step; run locally when installed) | U3–U7 |
| Post-merge end-to-end | `docs/VERIFY-WORKFLOWS.md` checklist in this repo, explore first | U4–U6 |

## Definition of Done

- Every unit's verification holds, and `npm run typecheck`, `npm test` and `actionlint` pass in CI.
- Each invariant rule in U3 has a fixture showing it fails.
- No called workflow references `github.sha`, `vars.`, `npx`, `sdlc-skills` or a relative `agents/` path.
- The PR states three things:
  - end-to-end checks run after merge with the checklist, explore first;
  - the rulesets must exist before the repo is made public;
  - the repo must be public before other accounts can use the workflows.
- The PR refs #4 and #5, and does not close them until the checklist passes.
- No code from abandoned approaches is left in the diff.
