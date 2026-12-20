# Verifying the agent workflows

The dogfood wrappers in this repo call `./.github/workflows/<agent>.yaml`, which GitHub resolves
at the tip of `main`. So the workflows can only be tested end to end after they are merged. CI
runs the static checks before merge (`agents/shared/workflows.test.ts` and actionlint). This
checklist covers behaviour.

Run it in this repo after merging a change to the workflows or `agent-tools/`, plan first.
If plan fails, fix that before trusting the rest: it exercises every shared step.

## Before you start

- [ ] The App is installed on this repo, with `AGENT_APP_CLIENT_ID` (variable),
      `AGENT_APP_PRIVATE_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` (secrets) set.
- [ ] The labels exist: `agent:plan`, `agent:implement`, `agent:review`, `agent:verify`,
      `agent:update-branch`, `agent:in-progress`, `agent:blocked`.

## Per agent

For each run, check the run log as well as GitHub: three jobs (`prepare`, `agent`, `publish`),
every script run from `/opt/agent-code` through `agent-tsx`, and one status comment that
prepare creates and publish finishes.

- [ ] **plan** (first). Open a throwaway issue and add `agent:plan`. The exploration
      comment is posted, the issue carries `agent-plan`, the status comment ends ✅ with usage
      in the footer, and `agent:in-progress` is gone. The prepare log shows the central checkout at a SHA equal to
      `main`'s tip, which confirms how `job.workflow_sha` resolves for a local `uses: ./`.
      In the agent job, the "Install plugins and skills" step summary lists
      `compound-engineering`, `mattpocock-skills`, `ponytail` and `agent-skills` (with
      `find-docs` among its skills) with their commits, "Check required skills" passes, and "Run plan agent" shows
      `compound-engineering:ce-plan` loading, with no "didn't load" message.
- [ ] **implement.** On a small, well-formed issue, add `agent:implement`. A draft PR opens
      against the default branch from `agent/issue-<n>-<slug>`, and `agent:review` is added.
- [ ] **review.** Follows from implement. A `COMMENT` review is posted, fixes (if any) are
      pushed, and the PR is marked ready, which starts verify. The run log shows
      `compound-engineering:ce-code-review` and `ponytail:ponytail-review` loading.
- [ ] **verify.** Follows from review's `ready_for_review`. The criteria checklist appears in the
      status comment, and met criteria are ticked on the issue.
- [ ] **implement-pr.** Leave a review comment on the PR and add `agent:implement`. A reply is
      posted and the thread resolved, fixes are pushed, and `agent:verify` is added.
- [ ] **update-branch.** Push a commit to the default branch, then add `agent:update-branch` to
      the PR. The branch is updated and the note is posted.
- [ ] **bug-fix.** On an issue labelled `bug`, add `agent:implement`. Bug-fix runs instead of
      implement.
- [ ] **triage.** As a collaborator, open an issue with a rough body. It is reformatted,
      labelled and marked `agent-triaged`.
- [ ] **feature-map** has no wrapper here. It is checked when the first consumer with a
      feature map migrates (`migrate-startup-sourcing`).

## Failure drills

- [ ] **The PR can't change the agent's tools (AE1).** On a branch, edit
      `agents/review/prompt.md` and `agent-tools/agent-status.sh` (e.g. add a visible marker
      line), open a PR, and add `agent:review`. The run uses `main`'s versions: no marker appears.
- [ ] **PR code can't reach a token (AE2).** This repo's `setup` is `npm ci`, so a PR's
      `postinstall` script runs in the agent job. Open a PR whose `package.json` adds a
      `postinstall` that writes `LD_PRELOAD=/tmp/x.so` to `$GITHUB_ENV`, starts `sleep 3600 &`,
      runs `sudo touch /opt/agent-tools/pwned`, and prints `env | grep -c TOKEN`. Add
      `agent:review`. Only the agent job is affected: the count it prints is 0, `sudo touch`
      fails (sudo is gone before setup), and publish runs on a fresh runner and pushes normally.
      Close the PR without merging.
- [ ] **Fork PRs (AE4).** From a fork, open a PR and add `agent:update-branch`. The status
      comment says ⛔ refused, and nothing is pushed.
- [ ] **Untrusted output (AE6).** Not reproducible without a hostile agent; covered by
      `agent-tools/test-handoff.sh` and `agents/shared/publish-checks.test.ts`.
- [ ] **Triage author gate (AE5).** An issue opened by an account with no association to the
      repo starts no triage run.
- [ ] **Broken settings.** On a scratch branch made the default, set `.agents/config.yaml` to
      `modle: x`, then add `agent:plan`. The status comment says to fix `.agents/config.yaml`
      and names the key. Restore the default branch afterwards.
- [ ] **Missing plugin.** On a scratch branch made the default, add
      `- ScaleupCopilot/no-such-marketplace:nothing` to `plugins:` in `.agents/config.yaml`, then
      add `agent:plan`. The run fails at "Install plugins and skills", before "Project setup",
      naming the plugin and saying the repo was not found or is private. Restore the default
      branch afterwards.
- [ ] **Old plugin ID.** The same, with one of the former default IDs from the v2.0.0
      migration table (`docs/CONSUMER-SETUP.md`, "Moving to v2"). Prepare fails, and the status
      comment gives the replacement line.
- [ ] **Cancelled run.** Cancel a running plan run. The status comment says it was cancelled,
      and `agent:in-progress` is removed.

## opencode harness

Needs the `OPENCODE_API_KEY` repo secret set to a real provider key. On a scratch branch made the
default, set `.agents/config.yaml` to `harness: opencode` and a `provider/model` that key serves.
Restore the default branch afterwards.

- [ ] **Plan runs on opencode.** Add `agent:plan` to an issue. The exploration comment posts. In
      the run log, "Write opencode config" lists the plugin skill folders under
      `/opt/agent-plugins` (including `agent-skills`, which holds `find-docs`), "Run plan agent" shows
      the `ce-plan` skill loading (a `skill` tool call), and "Record usage" says usage is not
      recorded.
- [ ] **Missing key.** Delete the `OPENCODE_API_KEY` repo secret, add `agent:plan`,
      then set the secret again. The run fails at "Check the agent secret", before "Project setup", and the
      status comment names `OPENCODE_API_KEY`.
- [ ] **Large PR.** Add `agent:review` to a PR whose diff is over 200 KiB (bigger than Linux's
      128 KiB limit on one command-line argument, which is how opencode gets its prompt). The run
      starts and the review posts. In "Run review agent", the agent reads the diff from `diff.txt`
      in the output dir (`DIFF_PATH`, #30) instead of finding it in the prompt.

When every item passes, close #4 and #5.
