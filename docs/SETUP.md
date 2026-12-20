# Agent workflows setup

The agents run as reusable workflows: one `.github/workflows/<agent>.yaml` per
agent in this repo, each `on: workflow_call`. A repo that uses them adds small
wrapper workflows that say when to run (the `agent:*` labels and events below)
and call the central workflow at a pinned version. This repo dogfoods its own
wrappers (`.github/workflows/agent-*.yaml`).

The agents are triggered by `agent:*` labels: `agent:plan`, `agent:implement`
(feature or bug fix on an issue, follow-up on a PR), `agent:review`,
`agent:verify`, `agent:update-branch`, plus the feature-map run on every new PR
and the triage run on every new human-authored issue. When the plan agent posts
its spec, it adds the `agent-plan` marker label to the issue (a hyphen, so it
starts nothing; created if missing). They act on GitHub as a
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
(vendored in this repo's `skills/` and installed on the runner from the pinned
agent code in the `agent-skills` plugin, with feature-map's `build-feature-map`) to bring it to the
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
In the issue flows (`agent:implement` → `agent:review`), review only comments;
it never changes the code. When it leaves inline comments, it adds
`agent:implement` to the PR, and the implement-pr agent fixes them, resolves
their threads and requests `agent:verify`. The PR stays a draft through this,
so verification sees the fixed code. When review finds nothing to fix (or the
PR is from a fork, which implement-pr refuses), it marks the PR ready, and that
`ready_for_review` event starts verification. Review does not add `agent:verify`
itself: a PR that is already ready for review when review runs isn't
re-verified unless someone adds the label. The fix-PR-comments flow still
requests `agent:verify` directly. Review no longer judges whether the issue is
satisfied; that is verification's job.

## Adopting the workflows

The quickest way is the `setup` command. From inside the repo, run
`npx 'github:ScaleupCopilot/ai-sdlc-workflow#v1' setup`. It writes the wrappers, creates `.agents/`
and the labels, and checks the App, the variable and the secrets. See
[CONSUMER-SETUP.md](CONSUMER-SETUP.md). The steps below do the same by hand.

To install just the vendored skills into a repo (for interactive Claude Code sessions, not the
agents), run the same command with `--skills-only`: it copies `skills/` into `.claude/skills/` and
does nothing else — no App or token needed. See
[CONSUMER-SETUP.md, "Install the skills on their own"](CONSUMER-SETUP.md#install-the-skills-on-their-own).

1. **Set up the App** for the repo (see "One-time setup" below).
2. **Copy the wrappers** you want from this repo's `.github/workflows/agent-*.yaml`
   into your repo's `.github/workflows/`, and change each `uses:` from
   `./.github/workflows/<agent>.yaml` to
   `ScaleupCopilot/ai-sdlc-workflow/.github/workflows/<agent>.yaml@v1`. Keep each
   wrapper's `name:` (it heads the status comment), its trigger and `if:`, and
   its `concurrency` group: review, implement-pr, update-branch and feature-map share
   `agent-mutate-pr-<n>` so they never push to one PR at the same time.
3. **Feature-map has no wrapper here** (this repo has no feature map). Add one
   like this to run it on every new same-repo PR:

   ```yaml
   name: Build Feature Map Agent
   on:
     pull_request_target:
       types: [opened]
   permissions: {}
   jobs:
     feature-map:
       if: github.event.pull_request.head.repo.full_name == github.repository
       concurrency:
         group: agent-mutate-pr-${{ github.event.pull_request.number }}
         cancel-in-progress: false
       permissions:
         contents: read
       uses: ScaleupCopilot/ai-sdlc-workflow/.github/workflows/feature-map.yaml@v1
       with:
         app-client-id: ${{ vars.AGENT_APP_CLIENT_ID }}
       secrets:
         AGENT_APP_PRIVATE_KEY: ${{ secrets.AGENT_APP_PRIVATE_KEY }}
         CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}
         OPENCODE_API_KEY: ${{ secrets.OPENCODE_API_KEY }}
   ```

4. **Optionally add `.agents/`** (see "Per-repo settings" below). Without it,
   no project install runs before the agents.

Every wrapper passes the same four things, by name:

| Wrapper passes | Kind | Value |
|---|---|---|
| `app-client-id` | input (`with:`) | `${{ vars.AGENT_APP_CLIENT_ID }}` |
| `AGENT_APP_PRIVATE_KEY` | secret | `${{ secrets.AGENT_APP_PRIVATE_KEY }}` |
| `CLAUDE_CODE_OAUTH_TOKEN` | secret | `${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}` |
| `OPENCODE_API_KEY` | secret | `${{ secrets.OPENCODE_API_KEY }}` |

Both agent secrets are optional in the called workflows: a repo sets only the one its
`harness` needs (`CLAUDE_CODE_OAUTH_TOKEN` for `claude`, `OPENCODE_API_KEY` for `opencode`).
The agent job checks for it first, and fails, naming the missing secret, before the settings,
the `setup` command or the agent run. A wrapper may leave out `OPENCODE_API_KEY`.

Pass the secrets by name, not with `secrets: inherit`, which GitHub doesn't
document as working across owners. The client id is an input because a called
workflow can't rely on reading the caller's `vars`.

**Permissions.** Every agent needs only `permissions: contents: read` on its
wrapper job. That covers the built-in token, which is used only to check code
out. Every write (labels, comments, reviews, pushes, PRs) uses the App's own
token, whose rights come from the App's permissions. A wrapper that grants less
than the called workflow asks for fails at startup with no status comment.

| Agent | Called workflow | Wrapper `permissions:` |
|---|---|---|
| plan, implement, bug-fix, triage | `plan.yaml`, `implement.yaml`, `bug-fix.yaml`, `triage.yaml` | `contents: read` |
| review, verify, implement-pr, update-branch | `review.yaml`, `verify.yaml`, `implement-pr.yaml`, `update-branch.yaml` | `contents: read` |
| feature-map | `feature-map.yaml` | `contents: read` |

**Triage only for trusted authors.** Triage's wrapper starts on every issue
opened or edited, but `triage.yaml`'s gate job only lets the run go ahead when
the issue's author has write, maintain or admin access to the repo. It asks the
API with the job's read-only built-in token. So on a public repo, a stranger's
issue never reaches the agent. The gate does not use `author_association`:
GitHub fills that in from *public* org membership only, so an org member whose
membership is private shows up as `CONTRIBUTOR` or `NONE` and would be
skipped. The wrapper needs no `if:` of its own.

**Fork PRs.** Review posts its review on a fork PR but never requests fixes there.
Implement-pr and update-branch refuse a fork PR with a status message. Verify
and feature-map run on a fork PR only when someone adds their label; the
`opened` and `ready_for_review` triggers skip forks. The called workflows
enforce these rules themselves, so a wrapper can't loosen them.

### Pinning a version

- `@v1` follows every `v1.x.y` release: the maintainers move the `v1` tag to
  each new release (see `docs/RELEASING.md`).
- To pin exactly, use the commit SHA with the version in a comment, and let
  Dependabot bump it:

  ```yaml
  uses: ScaleupCopilot/ai-sdlc-workflow/.github/workflows/review.yaml@<sha> # v1.2.0
  ```

  ```yaml
  # .github/dependabot.yml
  version: 2
  updates:
    - package-ecosystem: github-actions
      directory: /
      schedule:
        interval: weekly
  ```

Whatever the pin, the run uses the agent code, prompts, tools and skills from
that exact commit (GitHub resolves it once per run as `job.workflow_sha`). It
never uses code from the consumer's branch or from the PR.

### Updating pinned tools

The agent job installs Claude Code (and opencode) at exact npm versions, and
checks out the `mindmuxai/brain.md` brain tools at a full commit SHA with the
tag in a comment. The required plugins and the default extra plugin are pinned
to full commit SHAs in `REQUIRED_PLUGINS` and `DEFAULT_PLUGINS`
(`agents/shared/agents-config.ts`). A release of this repo changes them; a
consumer's pin never does. To update them:

1. Pick the versions: `npm view @anthropic-ai/claude-code version`,
   `npm view opencode-ai version`, the commit of the brain tag
   (`git ls-remote https://github.com/mindmuxai/brain.md 'refs/tags/v*'`), and
   for a plugin the commit of its marketplace repo
   (`git ls-remote https://github.com/<owner>/<repo> HEAD`).
2. Change the `Install Claude Code` and `Check out brain tools` steps in all
   nine called workflows to the same values. The workflow tests fail if a copy
   differs, if a version isn't exact (`pkg@x.y.z`), or if a third-party
   checkout isn't at a full SHA. For a plugin, change its `ref` in
   `agents/shared/agents-config.ts`, and for the default extra also the line in
   `setup/agents-dir.mjs` (a test checks they match).
3. Run `npm run test:agents`, then run an agent end to end after merging (see
   `docs/VERIFY-WORKFLOWS.md`). Do this whenever the Claude Code version
   changes: the required-skills check reads only the plugin manifest, so only a
   real run shows that Claude Code still loads plugins from `--plugin-dir`.

## How a run is split

Each called workflow runs three jobs, each on a fresh runner:

| Job | Holds | Runs |
|---|---|---|
| `prepare` | the App token | only this repo's code: preflight checks, labels, the status comment, the `.agents/` settings, and fetching issue or PR context |
| `agent` | only the harness's secret (`CLAUDE_CODE_OAUTH_TOKEN` or `OPENCODE_API_KEY`), and only in the step that runs the agent | Claude Code (and opencode), the plugins and brain tools, the consumer's `setup` command, then the agent |
| `publish` | a fresh App token | only this repo's code: checks the agent's output, pushes its commits, posts its results, and reports how the run ended |

A PR's code (its install scripts, and whatever the agent runs) only ever runs
in the agent job. That job has no GitHub token and no App key, so PR code
can't push, comment or read either. Before the agent starts, the agent job
deletes `.sandcastle/.env`, `.claude/`, `opencode.json`, `opencode.jsonc`,
`.opencode/` and `.agents/skills/` from the working tree, and
`~/.config/opencode`, `~/.opencode`, `~/.claude/settings.json`,
`~/.claude/skills`, `~/.claude/plugins` and `~/.agents/skills`, which the setup
command could write. So the repo can't change the agent's own settings or plant
a skill that the agent would load in place of a plugin's. The agent loads
plugins and skills only from the root-owned `/opt/agent-plugins`, and Claude
Code reads no user settings (`--setting-sources project,local`). The repo's
own committed skills still reach the agent, read from the default branch in
the prepare job and installed there as `repo-skills` (see "Repository skills").

**No `sudo` from the setup command on.** The agent job deletes the runner's
passwordless `sudo` grant in `/etc/sudoers.d/`, and fails if `sudo -n true`
still works, *before* the consumer's `setup` command runs. Under
`pull_request_target` that command runs PR code (an npm `postinstall`, say), so
neither it nor the agent can use `sudo` to change the root-owned agent code in
`/opt`, poison the runner's tool caches, or read other processes' memory. A
`setup` command that needs root (`apt-get install`, say) fails; install what
you need without `sudo`, or use a container. No step after the drop uses
`sudo`, and the workflow tests fail if one does. On GitHub-hosted runners the
runner user is still in the
`docker` group, and the Docker socket gives root to anyone who can use it.
That is a known, accepted risk: Docker stays available so agents can run tests
that need it. Code steered by the PR or a prompt could use it to reach root and,
through root, the Actions cache that trusted workflows restore. If your repo
can't accept that, treat the agent job's caches as untrusted.

The agent job's results go to publish as an artifact, which publish treats as
untrusted:

- The agent's commits arrive as a git bundle. Publish pushes them only if they
  build on the commit the agent started from. For feature-map, every changed
  file must be a plain file under `docs/feature-map/`.
- Each file publish reads must have the expected shape. A review can only be a
  `COMMENT` review, never an approval, and triage can't add `agent:*` labels.
- Files that prepare wrote, such as verify's plan, come from prepare's own
  artifact. Its digest is passed as a job output, which the agent job can't
  change.

**The agent's token is exposed to PR code.** PR code in the agent job can read
`CLAUDE_CODE_OAUTH_TOKEN` (or, on opencode, `OPENCODE_API_KEY`). That's accepted: the agent needs the token, and
the agents only run on PRs someone chose to label, or that come from the repo
itself. Use a token you can rotate, and rotate it if a PR you ran an agent on
turns out to be hostile.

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
3. **Install the App** on each repo that runs the agents. The plugins
   and the `mindmuxai/brain.md` brain tools come from public repos fetched
   without a token, and the other skills are vendored in this repo, so none of
   them needs an install. The App must allow
   installs on *Any account* to be installed outside the account that owns it.
4. **Add the repo variable and secrets** under Settings → Secrets and variables
   → Actions on each of those repos. The wrappers pass them to the called
   workflows:

   | Variable | Value |
   |---|---|
   | `AGENT_APP_CLIENT_ID` | The App's **Client ID** from its settings page (not sensitive, so it is a variable, not a secret) |

   | Secret | Value |
   |---|---|
   | `AGENT_APP_PRIVATE_KEY` | The full contents of the `.pem` file |
   | `CLAUDE_CODE_OAUTH_TOKEN` | The Claude Code OAuth token the agent steps run with (`harness: claude`, the default) |
   | `OPENCODE_API_KEY` | The model provider's API key, for `harness: opencode` only (see "Running on opencode") |

   The workflows authenticate `actions/create-github-app-token` with the
   **Client ID** (its recommended input) rather than the legacy App ID.

5. **Public repos: allow `pull_request_target` for the PR wrappers.** Since
   2 December 2026 GitHub blocks `pull_request_target` in public repositories
   unless an Actions policy allows it. The review, verify, implement-pr and
   update-branch wrappers use it, so without a policy their runs end in
   `startup_failure` with no jobs. Under Settings → Actions → Policies, add an
   active policy whose event rule allows `pull_request_target`, scoped by
   workflow path to `agent-review.yaml`, `agent-verify.yaml`,
   `agent-implement-pr.yaml` and `agent-update-branch.yaml`. Or use the API:

   ```sh
   gh api -X POST repos/OWNER/REPO/actions/policies --input - <<'JSON'
   {"name": "Allow pull_request_target for the agent wrappers", "enforcement": "active",
    "conditions": {"workflow_path": {"include": [".github/workflows/agent-review.yaml",
      ".github/workflows/agent-verify.yaml", ".github/workflows/agent-implement-pr.yaml",
      ".github/workflows/agent-update-branch.yaml"], "exclude": []}},
    "rules": [{"type": "restrict_action_events", "parameters": {"allowed_events":
      ["pull_request_target"]}}]}
   JSON
   ```

   Private and internal repos don't need this.

6. **Remove the old secrets.** Once a run has worked under the App, delete
   `GH_TOKEN`, `AGENT_PAT`, and the now-unused `AGENT_APP_ID` secret; no workflow
   references them.

You don't need to configure the bot's user ID. The prepare job looks it up at run time
(`gh api '/users/ai-sdlc-workflow%5Bbot%5D' --jq .id`) and sets the commit email
to `<id>+ai-sdlc-workflow[bot]@users.noreply.github.com`, which links commits to
the bot's avatar. The name comes from the token, so renaming the App needs no
workflow change. You can run the same command to check the App is set up.

## How the token is handled

- The prepare and publish jobs each mint their own short-lived installation
  token with `actions/create-github-app-token`. A token expires after about an
  hour and only covers the repo the run is for. Publish mints a fresh one, so a
  long agent run never leaves it holding an expired token.
- The agent job has no App token, no App key, and no built-in token in any
  step's environment. The issue or PR context the agent needs is fetched in
  prepare and handed over in the prepare artifact.
- Checkouts use `persist-credentials: false`, so no token is left in
  `.git/config`. The publish push passes the App token in an HTTP header.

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

- `install-central.sh` installs this repo, at the run's `job.workflow_sha`,
  into a root-owned, read-only `/opt/agent-tools` and `/opt/agent-code`, with
  the dependencies from `package-lock.json` (lifecycle scripts skipped) and the
  vendored `skills/`. Every agent script runs as
  `agent-tsx agents/<agent>/<script>.ts`, which uses the installed `tsx` and
  `tsconfig.json`, never the working directory's.
- `install-plugins.sh` copies the plugins that `agents/shared/install-plugins.ts`
  fetched and staged into a root-owned, read-only `/opt/agent-plugins`, with
  the manifest the harnesses and the required-skills check read. Like
  `install-central.sh`, it refuses to overwrite an existing folder.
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
  hidden marker made of the run id and the trigger label, so prepare and
  publish edit the same comment. A job on a fresh runner picks up the earlier
  bullets from the comment itself. A lost create response doesn't produce a
  second comment. A failed status update only logs a warning; it never fails
  the run.
- `handoff.sh` packs and checks the files that pass between jobs.
  `push-bundle.sh` checks and pushes the agent's commits. It refuses any
  commit that changes a file under `.github/`, since the App token can write
  workflows; update-branch may only bring in the base branch's own versions.
  `post-thread-replies.sh` posts review-thread replies. `finish-run.sh` works
  out how the run ended and updates the status comment and labels. A run that
  fails before its status comment exists still gets a comment with the run link.
- `test-*.sh` test them against stub `gh` binaries and real git repos:
  `npm run test:agent-tools` (needs `jq` 1.6+).

## Why a GitHub App

- **Not `GITHUB_TOKEN`:** events created with the built-in token don't trigger
  other workflows. The pipeline depends on that chaining: `agent-implement`
  adds `agent:review` to start `agent-review`, and agent pushes need to start
  CI.
- **Not a personal access token:** GitHub credits every action to the token's
  owner, so the agent's work would look like a person's. A long-lived personal
  token would also be exposed to every step of the job.

## Per-repo settings (`.agents/`)

Each repo that uses the agents can keep a `.agents/` folder. Everything in it is optional. It
can also hold prompt overrides (see "Prompt overrides" below).

- `.agents/CODING_STANDARDS.md`: the project's coding standards. When it exists, the
  implement, bug-fix, plan, review, verify and update-branch prompts point the agent at it.
  When it doesn't, the prompts don't mention coding standards.
- `.agents/config.yaml`:

  ```yaml
  setup: npm ci          # installs the project's dependencies; omit to run no project install
  harness: claude        # the agent harness: claude (default) or opencode
  model: claude-opus-4-8 # the model the agents run on
  plugins:               # extra plugins, each <owner>/<repo>:<plugin>[@<ref>]
    - "anthropics/claude-plugins-official:context7"
  brain: false           # whether to install and mention the brain tools
  provider:              # opencode only: a custom OpenAI-compatible provider
    base_url: https://ollama.com/v1
  agents: [review, verify] # which wrappers the setup command installs
  ```

| Key | Default when missing |
|---|---|
| `setup` | No project install. A new consumer may not use npm. |
| `harness` | `claude`. The only other value is `opencode`; any other value fails the run. |
| `model` | `claude-opus-4-8`. With `harness: opencode` there is no default: you must set `model` in `provider/model` form (for example `anthropic/claude-opus-4-8`). A bare name or a missing key fails the run. |
| `plugins` | None: each agent gets only the required plugins its prompts use (see "Plugins" below). `plugins: []` is the same. Context7 docs lookup comes built in as the `find-docs` skill. |
| `brain` | `true` |
| `provider` | None: opencode uses the provider named by `model`'s first segment, which it must know by name (`anthropic`, `openai`, `openrouter`, ...). Set it only with `harness: opencode`; see "Running on opencode". |
| `agents` | Every agent. Only the `setup` command reads it (see [CONSUMER-SETUP.md](CONSUMER-SETUP.md#choosing-agents)); the agents check the names but otherwise ignore it. |

### Plugins

Each `plugins:` entry names a plugin in a public GitHub marketplace repo (one with
`.claude-plugin/marketplace.json`), and optionally a git ref:

```yaml
plugins:
  - anthropics/claude-plugins-official:context7            # the repo's default branch
  - owner/repo:my-plugin@v1.2                              # a branch or tag
  - owner/repo:other-plugin@<40-character commit SHA>      # an exact commit
```

The form is `<owner>/<repo>:<plugin>[@<ref>]`. `<plugin>` is the plugin's name in the
marketplace, which is also the prefix of its skills (`compound-engineering:ce-plan`). Without a
ref, the run fetches the repo's default branch, so a pinned SHA is the safer choice. Two entries
with the same plugin name fail the run, and so do the names `agent-skills` and `repo-skills`,
which the workflow uses itself (below).

**Required plugins and extras.** The agents' prompts depend on three plugins, pinned by this
repo to a commit. Each agent installs only the ones its prompts use: the plugins of its required
skills (below), plus `ponytail` on the agents that write code, whose session hook keeps that
code lean (claude only):

| Plugin | Repo | Installed for |
|---|---|---|
| `compound-engineering` | `EveryInc/compound-engineering-plugin` | plan, implement, implement-pr, review, bug-fix |
| `mattpocock-skills` | `mattpocock/skills` | implement, bug-fix |
| `ponytail` | `MoxyWolfLLC/moxywolf-plugins` | implement, implement-pr, bug-fix (its hook), review (`ponytail-review`) |

verify, update-branch, feature-map and triage fetch none of them, so an outage of one of those
repos stops only the agents that use it.

`plugins:` lists extras, installed for **every** agent. Without the key, or with `plugins: []`,
you get only the required plugins. An entry with the same plugin name as a required plugin
replaces that plugin's repo and ref wherever it is installed, for example to try a newer
`compound-engineering`. A list can't remove a required plugin. To add a plugin for one agent
only, see "Adding plugins and skills for one agent" under "Prompt overrides".

**Old IDs fail.** Before v2.0.0 an entry was a registry ID in the form
`@owner/marketplace/plugin`. Those now fail the prepare step, and for a
former default the status comment gives the exact line to use instead. Running the setup
command at `#v2` migrates the former defaults in an existing `.agents/config.yaml` for you, and
warns about any other old entry. See
[CONSUMER-SETUP.md, "Moving to v2"](CONSUMER-SETUP.md#moving-to-v2).

**Public repos only.** The agent job holds no GitHub token, so it fetches each repo without
credentials. A private repo fails the same way as a missing one ("not found or private").

**Marketplace sources.** In the marketplace manifest, the plugin's `source` must be one of:

- a relative path in the marketplace repo (a bare name is under `metadata.pluginRoot`);
- `{"source": "url", "url": ..., "sha": ..., "path": ...}`, another git repo;
- `{"source": "github", "repo": "owner/repo", "sha": ..., "path": ...}`.

`sha` and `path` are optional. Without `sha` the run fetches that repo's default branch, and
`path` is the plugin's folder inside it. Any other source (npm, git-subdir, an entry with no
`plugin.json`) fails the run and names the plugin. The plugin's `.claude-plugin/plugin.json`
`name` must match the entry's plugin name.

**When and where they are installed.** In the agent job, before `sudo` is dropped and before any
consumer code runs, the "Install plugins and skills" step fetches each plugin into
`$RUNNER_TEMP`, checks it, and copies it root-owned and read-only into `/opt/agent-plugins`, with
a manifest. Its step summary, headed by the agent's prompt ids, lists each plugin's repo, ref,
commit and skill count (and the skills of the generated plugins by name), so you can see exactly
what a run used. If any plugin can't be fetched or resolved, the step fails, naming
the plugin, and nothing is installed.

The same step builds one more plugin, `agent-skills`, from trusted local files: the brain skills
(`brain-page`, `brain-ingest`, `brain-bootstrap`, `brain-setup`) when `brain` is on, and the
vendored `build-ticket`, `build-feature-map` and `find-docs` skills. The prompts name them as
`agent-skills:build-ticket` and so on. Each agent gets only the ones its prompts declare:
`find-docs` for plan, implement, implement-pr, bug-fix and review, `build-feature-map` for
feature-map, `build-ticket` for triage. With `brain` on, every agent also gets `brain-page`,
which holds the `brain` command. An agent with none of these (verify, update-branch, with brain
off) gets no `agent-skills` plugin. `find-docs` is Upstash's Context7 skill, copied from
`upstash/context7` at a pinned commit: it looks up current library docs by running the `ctx7`
CLI (pinned, through `npx`) in Bash, so it works on both harnesses. It needs no API key; runs
use Context7's anonymous rate limits.

Last, when your default branch has skills of its own, the step builds `repo-skills` from them
(see "Repository skills" below).

**How each harness loads them.** Claude Code gets one `--plugin-dir` per installed plugin, so a
plugin's skills, MCP servers, hooks and commands all load. opencode gets each plugin's skill
folders in `skills.paths` and loads **only the skills**. MCP servers, hooks and commands load
only on `claude`. The `anthropics/claude-plugins-official:context7` plugin, for example, is an
MCP server with no skills, so on opencode it does nothing; `find-docs` covers both.

**Required skills.** Each agent needs certain skills from those plugins:

| Prompt id | Required skills |
|---|---|
| `plan` | `compound-engineering:ce-plan` |
| `implement` | `compound-engineering:ce-work`, `mattpocock-skills:pr` |
| `implement-pr` | `compound-engineering:ce-work` |
| `review` | `compound-engineering:ce-code-review`, `ponytail:ponytail-review` |
| `bug-fix` | `compound-engineering:ce-debug`, `mattpocock-skills:pr` |
| `feature-map` | `agent-skills:build-feature-map` |
| `triage-format` | `agent-skills:build-ticket` |
| `verify`, `update-branch`, `triage-dedupe` | none |

The "Check required skills" step, after the install and before the `setup` command, fails the
run when an installed plugin doesn't provide one, naming the skill and its plugin. That can
happen when a `plugins:` entry replaces a required plugin with a version that lacks the skill. On
opencode, where skills have bare names, it also fails when two installed plugins provide the
same required skill name. For a prompt your repo replaces with `.agents/prompts/<id>/prompt.md`,
the central skills are dropped, since your prompt decides which skills it uses; the check then
covers only the skills you declare in that folder's `config.yaml`, and is skipped when there are
none. An `append.md` keeps the central skills, and your declared skills are added to them. Triage
checks both of its prompts, `triage-format` and `triage-dedupe`.

The agent's prompt ends with a "Required skills" block that names the same skills. If one still
won't load when the agent runs, the agent writes `skill-unavailable.txt` and stops. The run
fails with the agent's reason, and nothing is posted. A replaced `prompt.md` gets a block only
for the skills you declare.

### Repository skills

Skills you commit to your repo reach the agents too. Put each in its own folder, with a
`SKILL.md`, under any of:

- `.claude/skills/<name>/` (where `setup --skills-only` and Claude Code put them)
- `.agents/skills/<name>/`
- `.opencode/skills/<name>/`

Every run installs them, root-owned and read-only, as one more plugin, `repo-skills`, next to the
others in `/opt/agent-plugins`, and both harnesses load them: Claude Code as
`repo-skills:<name>`, opencode by bare name. The agent's prompt lists them, with their
descriptions, under "Repository skills" and tells the agent to use one when it fits the task.
That includes a replaced `prompt.md`. A repo with no skills runs exactly as before. There is no
setting to turn this off: to keep a skill away from the agents, move it out of these folders.

Rules:

- **Default branch only.** The skills are read in the prepare job from the default branch's git
  objects, like `.agents/`. A PR that adds or edits a skill runs with the default branch's
  version, or without it. The change applies once it is merged. The workspace `.claude`,
  `.opencode` and `.agents/skills` are still deleted before the agent runs.
- **A valid `SKILL.md`.** It starts with YAML frontmatter holding `name`, equal to the folder
  name, and a non-empty `description`. The name is lowercase letters and digits in
  hyphen-separated words, at most 64 characters (both harnesses' rule). Other files and folders
  in the skill come along; the executable bit is kept.
- **Symlinks stay inside the skill.** A symlink in a skill is copied as the file or folder it
  points at, which must be in that skill's folder. A skill folder can't itself be a symlink. A
  whole skills folder may be a symlink to another of the three (`.claude/skills ->
  ../.agents/skills`); it is read once.
- **Names are unique.** A skill name in two of the folders fails. On opencode, where skill names
  are bare, a repo skill with the name of a required skill (`ce-plan`, say) fails the "Check
  required skills" step; rename your skill.
- **Descriptions are quoted in the prompt.** A `{{` or `}}` in a description is listed as `{ {`
  or `} }`, because sandcastle would read it as a placeholder.
- **Copies of the built-in skills are skipped.** `build-ticket`, `build-feature-map`,
  `find-docs`, and the `brain-*` skills when `brain` is on, come from the workflow's pinned
  copies in `agent-skills`. A repo copy of one (from `setup --skills-only`, say) is skipped,
  unchecked, with a notice in the prepare log, and every agent installs the pinned copy in its
  place, even an agent whose prompts don't use that skill.
- **Mistakes fail every agent.** A missing or invalid `SKILL.md`, a symlink out of its skill, a
  submodule, a duplicate name, or more than 2 MiB of skill files in total fails the prepare step
  of every agent. The status comment names each bad skill. Files directly in a skills folder
  (a `README.md`) are ignored.

### Running on opencode

With `harness: opencode` the agents run on the [opencode](https://opencode.ai) CLI instead of
Claude Code, on any provider opencode supports:

```yaml
harness: opencode
model: anthropic/claude-opus-4-8   # provider/model; required, no default
```

Set the `OPENCODE_API_KEY` repo secret to that provider's API key and pass it in each wrapper
(the setup templates already do). `CLAUDE_CODE_OAUTH_TOKEN` isn't needed.

The `setup` command can choose the harness for you: `setup --harness opencode` writes these
`harness` and `model` keys (with a placeholder model to replace) on a first run, or switches an
already-set-up repo; without the flag a terminal run asks. It then checks and offers
`OPENCODE_API_KEY` instead of `CLAUDE_CODE_OAUTH_TOKEN`. See
[CONSUMER-SETUP.md, "Choosing the harness"](CONSUMER-SETUP.md#choosing-the-harness).

For a provider opencode doesn't know by name, describe an OpenAI-compatible endpoint with
`provider`. Its id is `model`'s first segment, and its key is still `OPENCODE_API_KEY`:

```yaml
harness: opencode
model: ollama-cloud/gpt-oss:120b
provider:
  base_url: https://ollama.com/v1   # required; must be https
  name: Ollama Cloud                # optional display name; defaults to the id
```

What changes in the agent job on opencode:

- It installs a pinned `opencode-ai` next to Claude Code, and installs the same plugins (see
  "Plugins"). opencode loads their skills, but not their MCP servers, hooks or commands, so an
  MCP-only plugin such as `context7` has no effect, and the "Write opencode config" log notes it.
  The built-in `find-docs` skill gives Context7 lookups on opencode too.
- Before `sudo` is dropped, it writes `/etc/opencode/opencode.json`, root-owned
  (`agents/shared/opencode-config.ts`). opencode reads that file last, over any user, env or
  project config. It sets the provider's key to `{env:OPENCODE_API_KEY}` (only the agent step
  holds that secret), declares the custom `provider` when set, turns sharing and auto-update
  off, and lists each installed plugin's skill folders under `/opt/agent-plugins` in
  `skills.paths`, read from the plugin manifest. That includes the `agent-skills` plugin with
  `build-ticket`, `build-feature-map`, `find-docs` and the brain skills.
- opencode names a plugin's skill by its bare name (`ce-work`), not Claude Code's
  `compound-engineering:ce-work`, so the prompts give both, and the "Required skills" block names
  the bare form.
- The structured-output agents (plan, triage, review, verify, implement-pr, update-branch) get
  their output from a single run, the task prompt followed by the extraction instructions. Its
  tagged block is parsed and validated, because opencode can't resume a session the way the
  Claude two-run path does.
- No usage is recorded: `ccusage` reads only Claude Code's session files.

An unknown key or a wrong type fails the run, and the status comment names the field (for
example ``unknown key `modle` `` or `` `plugins[1]` must be a non-empty string ``).

**Read from the default branch only.** Everything in `.agents/` is read from the default
branch's git objects, never from the PR branch or the working tree. A PR that edits `.agents/` doesn't change
the settings its own run uses. The change takes effect once it is merged.

The agents' base branch is the repo's default branch
(`github.event.repository.default_branch`), not a hard-coded `main`. They count commits and
diff PRs against `origin/<default branch>`.

### Prompt overrides (`.agents/prompts/`)

A repo can fit an agent's instructions to its own stack. Each agent's task prompt has an id,
and `.agents/prompts/<id>/` may hold either or both of these files, plus a `config.yaml` that
adds plugins and skills for that agent (see "Adding plugins and skills for one agent" below):

- `append.md`: added after the central prompt, under a `## Project-specific instructions`
  heading. This is the usual choice.
- `prompt.md`: replaces the central prompt. It must keep the agent's required placeholders
  (table below); the run fails naming any that are missing. With both files, `append.md` follows
  the replacement. A replacement owns its skills: the central prompt's required skills are left
  out of the check and the "Required skills" block, which name only the skills its `config.yaml`
  declares (see "Plugins").

| Id | Agent | Required placeholders in a replacement `prompt.md` |
|---|---|---|
| `implement` | implement | `{{ISSUE_CONTEXT_PATH}}`, `{{BRANCH}}`, `{{PR_BODY_FILE}}` |
| `bug-fix` | bug-fix | `{{ISSUE_CONTEXT_PATH}}`, `{{BRANCH}}`, `{{PR_BODY_FILE}}` |
| `plan` | plan | `{{ISSUE_CONTEXT_PATH}}` |
| `review` | review | `{{DIFF_PATH}}`, `{{PR_COMMENTS_PATH}}`, `{{LINKED_ISSUE}}` |
| `implement-pr` | implement-pr | `{{DIFF_PATH}}`, `{{PR_COMMENTS_PATH}}`, `{{LINKED_ISSUE}}` |
| `verify` | verify | `{{DIFF_PATH}}`, `{{CRITERIA}}`, `{{LINKED_ISSUE}}` |
| `update-branch` | update-branch | `{{PR_VIEW}}`, `{{BASE_REF}}` |
| `feature-map` | feature-map | `{{FEATURE_MAP_PREFIX}}`, `{{BRANCH}}` |
| `triage-format` | triage, format-and-label run | `{{ISSUE_BODY_PATH}}`, `{{EXISTING_LABELS}}` |
| `triage-dedupe` | triage, duplicate-check run | `{{ISSUE_BODY_PATH}}`, `{{CANDIDATES}}` |

The `{{DIFF_PATH}}`, `{{PR_COMMENTS_PATH}}`, `{{ISSUE_BODY_PATH}}` and `{{ISSUE_CONTEXT_PATH}}`
placeholders are **file paths** the agent reads, not the inline content — this keeps a large diff
or issue body from overflowing opencode's command-line limit. Their former inline names
(`{{DIFF_TO_MAIN}}`, `{{PR_COMMENTS_JSON}}`, `{{ISSUE_BODY}}`, `{{ISSUE_CONTEXT}}`) still resolve
for one release so existing overrides keep working, with a deprecation warning; rename them to the
`{{…_PATH}}` form before the next release removes them.

A replacement or `append.md` may also use any other placeholder the central prompt uses (see
`agents/<agent>/prompt.md`), plus `{{SOURCE_BRANCH}}` and `{{TARGET_BRANCH}}`. The extraction prompts (`extraction.md`) can't be overridden or
appended to, because they are tied to the agents' output schemas.

Rules:

- **Default branch only.** Like the rest of `.agents/`, overrides are read from the default
  branch's git objects. A PR that adds or edits `.agents/prompts/` runs with the default
  branch's prompts. The change applies once it is merged.
- **Mistakes in the folder fail every agent.** An unknown id (such as `implment/`), any other
  file (such as `review/extraction.md`; a `README.md` in `.agents/prompts/` or in an id's folder
  is allowed and ignored), a nested folder, a symlink, an empty file, a file over 64 KiB or an
  invalid `config.yaml` (below) fails the prepare step of every agent in the repo. The status comment names the
  entry. A replacement missing a required placeholder, or either file using a placeholder the
  agent doesn't supply, fails only that agent, when it starts, before any run. The error names
  the file and lists the allowed placeholders.
- **Every `{{ name }}` is a placeholder.** Sandcastle fills `{{ name }}` in both files, with
  no escape, so an unknown name fails the agent as above. Reword template examples (Vue, Handlebars), for
  example as `{ { message } }`.
- **Shell blocks run, and their output is untrusted.** Like the central prompts, an override
  may use sandcastle shell blocks (`` !`command` ``). They run in the agent step, which has no
  GitHub token but does have `CLAUDE_CODE_OAUTH_TOKEN`. The command text comes from the default
  branch, but it runs in the PR's checkout, so its **output** is PR-controlled. Don't `cat`
  working-tree files or run repo scripts there. To pull a file into the prompt, read it from the
  default branch (use your default branch's name in place of `main`):
  `` !`git show origin/main:docs/agent-guidelines.md` ``.

#### Adding plugins and skills for one agent

`.agents/prompts/<id>/config.yaml` adds plugins and required skills for the agent that runs that
prompt, and no other:

```yaml
# .agents/prompts/plan/config.yaml
plugins:
  - acme/agent-plugins:acme-standards@4f2c1e0d9b8a7c6e5f4d3c2b1a0f9e8d7c6b5a4f
skills:
  - acme-standards:api-design
  - mattpocock-skills:tdd
```

- **`plugins:`** takes entries in the `.agents/config.yaml` form. They are installed only for
  this agent. An entry with the same plugin name as a required plugin or a global extra replaces
  that entry for this agent only.
- **`skills:`** lists skills as `<plugin>:<skill>`. Each is checked before the run, like the
  central required skills, and named in the prompt's "Required skills" block, after the central
  ones (or alone, with a replacement `prompt.md`). A skill's plugin must be installed for this
  agent: a required plugin (one the prompt doesn't otherwise use, such as `mattpocock-skills`
  for plan, is then installed for it), a global extra, an entry in this file's `plugins:`,
  `agent-skills` (a vendored skill, or a brain skill with `brain: true`) or `repo-skills` (one of
  your repo's own skills).
- **Only beside an override.** The folder must also hold a `prompt.md` or an `append.md`.
- **Mistakes fail the prepare step of every agent**, naming the file and the entry: a
  `config.yaml` with no override beside it, an unknown key, an entry not in the form above, a
  repeated entry, or a skill whose plugin isn't installed for that agent. Whether that plugin
  really has the skill is checked when the agent runs, in "Check required skills".
- Triage runs both `triage-format` and `triage-dedupe` in one job, so it installs what either
  folder adds. The two may not add one plugin name from different repos or refs.
- Like the rest of `.agents/`, the file is read from the default branch only.

### How the workflows apply it

`agents/shared/resolve-config.ts` turns `.agents/` into settings. In each run:

1. The prepare job checks out the **base repository** (never a fork's head
   repository) with `fetch-depth: 0`, so `origin/<default branch>` exists, and
   runs the resolver from `/opt/agent-code`. The resolver fails if that ref is
   missing, rather than silently using the defaults. When the settings can't be
   read, the status comment says to fix `.agents/` on the default branch.
   Re-adding the label alone won't help.
2. The resolver writes `agents-config.json` (and `agents-coding-standards.md`
   when the repo has standards) into the prepare artifact, plus one
   `agent-prompt.<id>.<file>.md` per prompt override, and `repo-skills.json` when the
   default branch has skills (see "Repository skills"). Its outputs
   (`base_branch`, `harness`, `setup`, `plugins`, `brain`) become prepare's job outputs.
3. The agent job copies the settings files, prompt overrides and repo skills into a
   root-owned, read-only `/opt/agents-config` and sets `AGENTS_CONFIG_DIR` for
   its steps.
4. It checks that the harness's secret is set, then, in this order:
   "Install Claude Code" (and opencode on `harness: opencode`), "Check out brain
   tools" and "Install brain tools" when `brain` is on, "Install plugins and
   skills" (the required plugins its prompts use, the extras, the prompts' `config.yaml`
   additions, `agent-skills` and `repo-skills`), "Write
   opencode config" on opencode, and "Check required skills". Only then does it
   check out the consumer code, drop `sudo` and run the `setup` command (skipped
   when empty). After the setup command, "Remove repo-supplied agent settings"
   deletes the files listed in "How a run is split", and the agent runs. Values
   reach `run:` scripts only through `env:`, so shell characters in a setup
   command can't change the script around it.
5. `base_branch` is where issue agents branch from and the `--base` of the PRs
   they open. Update-branch merges the PR's own base instead. Feature-map's gate
   diffs against `origin/<default branch>`.

Agent scripts read the settings from `AGENTS_CONFIG_DIR` once, before the agent starts. If
`AGENTS_CONFIG_DIR` is set but holds no `agents-config.json`, the agent fails. If it is unset
(only when running an agent script by hand), the agents use the defaults with base branch
`BASE_BRANCH`, else `main`, and their prompts don't mention coding standards. Each agent builds
its prompt with `resolvePrompt()` (`agents/shared/prompts.ts`), which reads overrides only from
`AGENTS_CONFIG_DIR` and uses the central prompt when it is unset.

## Troubleshooting

- **A trigger label stays on and nothing ran.** GitHub keeps at most one
  pending run per concurrency group. When a third run joins, it cancels the
  pending one before it starts, so that run never removes its label. Remove
  the label and add it again.
- **The run failed at startup with no status comment.** The wrapper's
  `permissions:` must include `contents: read`, and it must pass
  `app-client-id`, `AGENT_APP_PRIVATE_KEY` and the secret its `harness` needs. In a public repo, a PR wrapper also needs
  the `pull_request_target` policy from One-time setup, step 5. A run that fails
  in prepare still gets a comment from publish, unless the App token can't be
  minted at all.
- **"Could not mint a GitHub App token".** The run can't post anything without
  the token, so the reason is only in the run's annotations and job summary.
  Usually the App isn't installed on this repo (an install limited to selected
  repositories must include it), or the client ID and private key belong to a
  different App.
