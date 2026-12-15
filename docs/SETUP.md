# Agent workflows setup

The `agent-*` workflows in `.github/workflows/` run Claude Code agents on issues
and PRs, triggered by `agent:*` labels: `agent:explore`, `agent:implement`
(feature or bug fix on an issue, follow-up on a PR), `agent:review`,
`agent:verify`, `agent:update-branch`, plus the feature-map run on every new PR
and the triage run on every new human-authored issue. They act on GitHub as a
GitHub App called **`ai-sdlc-workflow`**, so their comments, PRs, label changes,
pushes and commits show up as `ai-sdlc-workflow[bot]`.

The **Issue Triage Agent** runs automatically when a human opens or edits an
issue (`issues: [opened, edited]`). A read-only `gate` job on the built-in token
(mirroring feature-map's gate) decides whether to run: it skips bot-authored
issues (the `build-ticket` skill already formats and labels them), issues that
already carry the `agent-triaged` marker (so it fires once, and the bot ticking
verify checkboxes or triage's own reformat edit never re-triggers it), closed
issues, and issues whose body is still near-empty (an `opened` event often has
no content — the human's first real edit fires `edited` and triage runs then).
Like the other agents it holds no token; a prepare step fetches the issue, the
duplicate candidates (`gh issue list --state all`) and the existing labels into
`$RUNNER_TEMP`, the agent step reads those, and a publish step does every write.
It makes **two agent calls**: one runs the `build-ticket` skill against the body
(checked out from the private `ScaleupCopilot/sdlc-skills` repo and installed on
the runner, as feature-map does with `build-feature-map`) to bring it to the
same ticket template downstream agents expect — review mode when it is already
in shape, reformat mode when it is not, never inventing requirements — and
proposes labels; a second, handed the candidate issues, decides whether the
issue duplicates an existing one. The publish step then, in order: adds the
`agent-triaged` marker label (a hyphen, so it starts no workflow — same
convention as `agent-verified` — created on demand); applies the proposed
topical labels, each created on demand (best-effort, so one un-addable label
can't abort the run); replaces the body with the reformatted
version **only if the body is unchanged since the prepare step read it** (so a
concurrent human edit is never clobbered); and posts one possible-duplicate
comment linking the match. It never closes an issue — deduping is comment-only
and a human decides. Its own failures add `agent:blocked` and show in its status
comment. It runs in its own concurrency group, `agent-triage-issue-N`.

The **Ticket Verification Agent** runs when `agent:verify` is added to a PR,
when a PR is opened ready for review (not as a draft), or when a draft PR is
marked ready for review (the last two only for branches in this repo, not
forks). It checks the PR
against the acceptance criteria of its linked issue (`Closes #N`): the
checkboxes in the issue body's `Acceptance criteria` section (or `Done when` for
spikes), as written by the `build-ticket` skill. It changes no code and never
pushes. Workflow steps around the agent, which holds no token, do the writes:

- **Incremental.** Each run checks only unticked criteria, plus ticked ones that
  still have an open gap comment. When nothing needs checking it skips the agent
  and reports "Nothing to verify". To force a full re-check, untick the boxes and
  re-add `agent:verify`.
- **Ticks met criteria** in the issue body. Only `[ ]` becomes `[x]`; no other
  text changes, and it never unticks.
- **A live criteria checklist in its status comment.** As soon as the plan
  step picks the criteria, the status comment lists every one (⏳ checking, ☑️
  done in an earlier run); when the agent finishes, each flips to ✅ met, ❌ not
  met, or ❓ couldn't confirm. Per-criterion progress while the agent works is
  in the workflow run log. (Updating the comment mid-run would need a token next
  to the agent, which the token rule forbids.)
- **One review thread per unmet criterion**, attached to the PR file the fix
  most concerns. It says what's missing, where, the change needed, and how to
  confirm it, so the next `agent:implement` run can fix it from the thread
  alone. That run treats it like any other unresolved review feedback: it fixes
  the code, replies, and resolves the thread. On later runs verify updates it
  in place: when the criterion passes it marks it "✅ Now met" and resolves it;
  if a resolved thread's criterion still fails, it reopens it; if the criterion
  was reworded or removed, it marks it "Criterion no longer in the issue" and
  resolves it. Verification never starts a fix run. (Older runs posted gaps as
  top-level PR comments; the next run marks those superseded and opens a
  thread instead.)
- **A Ticket Verification comment on the linked issue**, updated in place.
  Its table always lists every criterion in the issue; a run changes only the
  rows it checked, and each row shows the commit it was checked at. A reworded
  criterion gets a fresh row. There is one comment per PR, so two PRs for the
  same ticket each keep their own. It is a report, not a to-do list; the status
  comment and gap comments stay on the PR.
- **`agent-verified`** (a hyphen, so it starts nothing) is added to the PR and
  its linked issue when every criterion is ticked and no gap comment is open,
  and removed from both otherwise. The
  workflow creates the label if it is missing.
- If the PR's branch moves while the agent runs, its results are discarded and
  nothing is written; the run for the newer push verifies it.
- It runs in its own concurrency group, alongside review, and never touches
  `agent:in-progress` or `agent:blocked`. Unmet criteria and run failures
  show only in its status comment and gap comments.
- An issue with no acceptance-criteria section has its criteria taken from its
  `docs/planning/` ticket or inferred. Failures still get gap comments, but
  nothing is ticked and `agent-verified` is never set. Because inferred criteria
  aren't stable between runs, each run marks the previous run's inferred-gap
  comments superseded and posts its own.

Agent PRs open as drafts, so verification doesn't run on them straight away.
In the issue flows (`agent:implement` → `agent:review`), review marks the PR
ready once its fixes have pushed. That `ready_for_review` event starts
verification, so it sees the final state. Review does not add `agent:verify`
itself: a PR that is already ready for review when review runs isn't
re-verified unless someone adds the label. The fix-PR-comments flow still
requests `agent:verify` directly. Review no longer judges whether the issue is
satisfied; that is verification's job.

## One-time setup

1. **Create the App.** Settings → Developer settings → GitHub Apps → New GitHub
   App under your personal account (an App owned by an organisation can't be
   installed on `roughley` repos unless it allows *Any account*). Name it
   `ai-sdlc-workflow`. Turn off the webhook (uncheck *Active*). Give it these
   repository permissions:
   - Contents: Read & write
   - Issues: Read & write
   - Pull requests: Read & write
   - Workflows: Read & write (GitHub rejects an App's push that touches
     `.github/workflows/`, e.g. when update-branch merges in workflow changes)
   - Metadata: Read
2. **Generate a private key** on the App's page and download the `.pem` file.
3. **Install the App** on `roughley/startup-sourcing`, and on the ScaleupCopilot
   org with access to `ScaleupCopilot/sdlc-skills` (the private skills repo the
   feature-map job checks out). The App must allow installs on *Any account* for
   the org install. The public
   `mindmuxai/brain.md` checkout uses no token, so it needs no install.
4. **Add the repo variable and secrets** under Settings → Secrets and variables
   → Actions on `roughley/startup-sourcing`:

   | Variable | Value |
   |---|---|
   | `AGENT_APP_CLIENT_ID` | The App's **Client ID** from its settings page (not sensitive, so it is a variable, not a secret) |

   | Secret | Value |
   |---|---|
   | `AGENT_APP_PRIVATE_KEY` | The full contents of the `.pem` file |
   | `CLAUDE_CODE_OAUTH_TOKEN` | The Claude Code OAuth token the agent steps run with |

   The workflows authenticate `actions/create-github-app-token` with the
   **Client ID** (its recommended input) rather than the legacy App ID.

5. **Remove the old secrets.** Once a run has worked under the App, delete
   `GH_TOKEN`, `AGENT_PAT`, and the now-unused `AGENT_APP_ID` secret; no workflow
   references them.

You don't need to configure the bot's user ID. Each job looks it up at run time
(`gh api '/users/ai-sdlc-workflow%5Bbot%5D' --jq .id`) and sets the commit email
to `<id>+ai-sdlc-workflow[bot]@users.noreply.github.com`, which links commits to
the bot's avatar. The name comes from the token, so renaming the App needs no
workflow change. You can run the same command to check the App is set up.

## How the token is handled

- Each job's first step mints a short-lived installation token with
  `actions/create-github-app-token`. The token expires after about an hour and
  only covers the repos the job asks for, which is this repo. The feature-map
  job also mints a separate read-only token for `ScaleupCopilot/sdlc-skills`
  (one token can't span two owners), used only to check it out. A second token is minted right after the agent step for the
  push and comment steps, because an agent run can take close to an hour.
- The token is passed only to the steps that call `gh` or push and fetch. The
  "Run … agent" steps never have a GitHub token in their environment. Any
  issue or PR context the agent needs is fetched in an earlier step and handed
  over through a file in `$RUNNER_TEMP`.
- Checkouts use `persist-credentials: false`, so the token is not left in
  `.git/config` where the agent could read it. Push and fetch steps pass it in
  explicitly.

## Status comments

Each run keeps one status comment on its issue or PR, headed with the
workflow's name (e.g. **Agent Bug Fix**), created when the run starts and
edited in place: what it picked up, the branch, commits pushed, the
PR it opened, and how it ended (✅ done, ❌ failed with the reason, ⛔ refused
with why, or failed because the run was cancelled or timed out). The footer has
the run time, token use (input, output, cache write, cache read) and cost, and a
link to the workflow run. The raw
`ccusage` JSON is only a temp file the footer is read from; it isn't posted. Content the agent
produces (exploration findings, review replies, the update-branch note) is still
posted as its own comment. The feature-map run only comments when it commits a
map update or fails.

## Shared tools and retries

`agent-tools/` holds the scripts every job uses:

- `gh-retry.sh` is installed as `gh` at the front of `PATH`, so every `gh` call
  retries transient GitHub failures (5xx, timeouts, dropped connections, and a
  call that hangs past 120s) up to four times with backoff, and returns other
  errors immediately.
- A write whose response was lost may still have gone through. `gh pr create`
  ("already exists" on the retry) and `gh issue|pr comment` (an identical bot
  comment is already there) are checked before retrying. Other writes (review
  POSTs, thread replies) can, rarely, post twice; that is preferred over
  failing the run.
- `agent-status.sh` writes the status comment. It finds its comment by a
  hidden per-run marker and only edits a comment that carries it, so a lost
  create response doesn't produce a second status comment. A failed status
  update only logs a warning; it never fails the run.
- `test-agent-tools.sh` tests both against stub `gh` binaries:
  `bash agent-tools/test-agent-tools.sh` (needs `jq` 1.6+).

Each job copies these from the commit whose workflow file is running
(`github.sha`), never from the PR branch, into a root-owned `/opt/agent-tools`,
so the agent step can't rewrite them before later steps run them with the
token. PRs opened before a change to the tools still get the current versions.

## Why a GitHub App

- **Not `GITHUB_TOKEN`:** events created with the built-in token don't trigger
  other workflows. The pipeline depends on that chaining: `agent-implement`
  adds `agent:review` to start `agent-review`, and agent pushes need to start
  CI.
- **Not a personal access token:** GitHub credits every action to the token's
  owner, so the agent's work would look like a person's. A long-lived personal
  token would also be exposed to every step of the job.

## Per-repo settings (`.agents/`)

Each repo that uses the agents can keep a `.agents/` folder. Both files in it are optional:

- `.agents/CODING_STANDARDS.md`: the project's coding standards. When it exists, the
  implement, bug-fix, explore, review, verify and update-branch prompts point the agent at it.
  When it doesn't, the prompts don't mention coding standards.
- `.agents/config.yaml`:

  ```yaml
  setup: npm ci          # installs the project's dependencies; omit to run no project install
  model: claude-opus-4-8 # the Claude model the agents run on
  plugins:               # Claude Code plugins to install (feature-map installs its own skill instead)
    - "@EveryInc/every-marketplace/compound-engineering"
  brain: false           # whether to install and mention the brain tools
  ```

| Key | Default when missing |
|---|---|
| `setup` | No project install. A new consumer may not use npm. |
| `model` | `claude-opus-4-8` |
| `plugins` | `@MoxyWolfLLC/moxywolf-plugins/ponytail`, `@EveryInc/every-marketplace/compound-engineering`, `@anthropics/claude-plugins-official/context7`, `@mattpocock/mattpocock/mattpocock-skills`. An empty list installs none. |
| `brain` | `true` |

An unknown key or a wrong type fails the run, and the status comment names the field (for
example ``unknown key `modle` `` or `` `plugins[1]` must be a non-empty string ``).

**Read from the default branch only.** Both files are read from the default branch's git
objects, never from the PR branch or the working tree. A PR that edits `.agents/` doesn't change
the settings its own run uses. The change takes effect once it is merged.

The agents' base branch is the repo's default branch
(`github.event.repository.default_branch`), not a hard-coded `main`. They count commits and
diff PRs against `origin/<default branch>`.

### How the workflows apply it

`agents/shared/resolve-config.ts` turns `.agents/` into settings. Each agent workflow runs these
steps in order. The reusable workflows (`reusable-agent-workflows`, #4) wire them in.

1. Check out the **base repository**, never a fork's head repository, with `fetch-depth: 0`, so
   `origin/<default branch>` exists. The resolver fails if that ref is missing, rather than
   silently using the defaults.
2. Set up Node and install this repo's own dependencies in the agent-code checkout. This is
   separate from the consumer's `setup` command, which may be empty.
3. Run the resolver from the central pinned ref (the root-owned agent-code copy), never from the
   PR working tree:

   ```sh
   DEFAULT_BRANCH='${{ github.event.repository.default_branch }}' OUTPUT_DIR="$RUNNER_TEMP" \
     npx tsx /opt/<agent-code>/agents/shared/resolve-config.ts
   ```

   Run it with the consumer checkout as the working directory. It writes `agents-config.json`
   (and `agents-coding-standards.md` when the repo has standards) to `OUTPUT_DIR`, and the
   step outputs `base_branch`, `setup`, `plugins` (one per line) and `brain`. Set
   `AGENTS_CONFIG_REF` only to a trusted ref, never to a value a PR controls.
4. Copy those files into a root-owned, read-only `/opt/agents-config`, and set
   `AGENTS_CONFIG_DIR=/opt/agents-config` for later steps. This must happen before any PR code
   runs. Under `pull_request_target`, the setup command runs the PR's own install scripts, which
   could otherwise rewrite the resolved settings.
5. Use the step outputs. Pass each into a `run:` script through `env:`, never by putting
   `${{ steps.<id>.outputs.<name> }}` inline in the script, so shell characters in a setup command
   can't change the script around it:
   - `setup`: run it as the project install step, or skip that step when it is empty. The step
     never holds a GitHub token.
   - `plugins`: install each with `npx claude-plugins install`.
   - `brain`: check out and install the brain tools only when `true`.
   - `base_branch`: the checkout `ref` for issue runs, `gh pr create --base`, the push step's
     `git rev-list --count origin/<base_branch>..HEAD`, and the feature-map gate's diff. The
     `git fetch origin main:main` steps are no longer needed.

Agent scripts read the settings from `AGENTS_CONFIG_DIR` once, before the agent starts. They
never read the runner-writable `OUTPUT_DIR` copy. If `AGENTS_CONFIG_DIR` is set but holds no
`agents-config.json`, the agent fails. If it is unset, as in workflows that don't run the
resolver yet, the agents use the defaults with base branch `BASE_BRANCH`, else `main`, and their
prompts don't mention coding standards.
