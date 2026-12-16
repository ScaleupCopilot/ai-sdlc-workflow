# Verifying the agent workflows

The dogfood wrappers in this repo call `./.github/workflows/<agent>.yaml`, which GitHub resolves
at the tip of `main`. So the workflows can only be tested end to end after they are merged. CI
runs the static checks before merge (`agents/shared/workflows.test.ts` and actionlint). This
checklist covers behaviour.

Run it in this repo after merging a change to the workflows or `agent-tools/`, explore first.
If explore fails, fix that before trusting the rest: it exercises every shared step.

## Before you start

- [ ] The App is installed on this repo, with `AGENT_APP_CLIENT_ID` (variable),
      `AGENT_APP_PRIVATE_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` (secrets) set.
- [ ] The labels exist: `agent:explore`, `agent:implement`, `agent:review`, `agent:verify`,
      `agent:update-branch`, `agent:in-progress`, `agent:blocked`.

## Per agent

For each run, check the run log as well as GitHub: three jobs (`prepare`, `agent`, `publish`),
every script run from `/opt/agent-code` through `agent-tsx`, and one status comment that
prepare creates and publish finishes.

- [ ] **explore** (first). Open a throwaway issue and add `agent:explore`. The exploration
      comment is posted, the status comment ends ✅ with usage in the footer, and
      `agent:in-progress` is gone. The prepare log shows the central checkout at a SHA equal to
      `main`'s tip, which confirms how `job.workflow_sha` resolves for a local `uses: ./`.
- [ ] **implement.** On a small, well-formed issue, add `agent:implement`. A draft PR opens
      against the default branch from `agent/issue-<n>-<slug>`, and `agent:review` is added.
- [ ] **review.** Follows from implement. A `COMMENT` review is posted, fixes (if any) are
      pushed, and the PR is marked ready, which starts verify.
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
      `modle: x`, then add `agent:explore`. The status comment says to fix `.agents/config.yaml`
      and names the key. Restore the default branch afterwards.
- [ ] **Cancelled run.** Cancel a running explore. The status comment says it was cancelled,
      and `agent:in-progress` is removed.

When every item passes, close #4 and #5.
