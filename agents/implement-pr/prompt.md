# TASK

/ce-work Address unresolved review feedback on PR #{{PR_NUMBER}} on branch `{{BRANCH}}`.

If the `ce-work` skill does not load, stop: write one line to `{{FAILURE_FILE}}` naming the skill that did not load, and do not produce the task's output (no code changes, no commits, no replies).

PR title: {{PR_TITLE}}
Linked issue: #{{ISSUE_NUMBER}} {{ISSUE_TITLE}}

This is not a fresh review. Focus on the PR conversation and unresolved feedback.

# LINKED ISSUE

{{LINKED_ISSUE}}

# CURRENT DIFF TO {{BASE_BRANCH}}

```diff
{{DIFF_TO_MAIN}}
```

# PROJECT DOCS

Read the project's docs where they exist:

{{PROJECT_DOCS}}

# PR COMMENTS

```json
{{PR_COMMENTS_JSON}}
```

# TICKET VERIFICATION COMMENTS

The Ticket Verification agent leaves two kinds of comment, recognisable by
hidden markers in their bodies:

- **Gap threads** (`<!-- agent-verify:criterion:… -->`). These are review
  threads, so unresolved ones appear in `review_threads` above. Act on those
  marked `<!-- agent-verify:state:open -->`: each names an acceptance criterion
  of the linked issue that is not met, with **What's missing**, **Where**,
  **Change needed**, and **How to confirm**. Make that change so the criterion
  is met, and add or run the test it names. Then give the thread a
  `threadReplies` entry saying what changed, with `"resolved": true` when your
  commit fully meets the criterion, so the workflow resolves it. Ignore gap
  comments marked `state:met` ("✅ Now met"), `state:orphaned` ("Criterion no
  longer in the issue"), or `state:superseded`; they are closed. Older PRs may
  have gap comments as top-level PR comments instead: act on an open one the
  same way, but they can't be resolved, so don't reply to them.
- **The ledger** (`<!-- agent-verify:ledger… -->`). Newer runs post it on the
  linked issue, but older PRs may still carry one. It is a report, not a to-do
  list. Do not act on it; the open gap comments are the actionable items.

The verify agent re-checks each criterion on its next run: it marks the thread
"Now met", or reopens it if the criterion still isn't met.

# PROCESS

For each actionable comment or unresolved thread:

- Change code when the reviewer is right, then reply saying what changed; the
  thread is resolved.
- When you decide not to change anything (the change is wrong, out of scope,
  an accepted risk, or already handled), reply saying why; the thread is
  resolved too, so it doesn't stay open with nothing left to do.
- Leave a thread open only when you ask the reviewer a question or address it
  partly; reply saying what is left.
- Ignore stale/context-only comments.

Every unresolved review thread you act on or decide about gets a reply.

Run focused tests where relevant.

If you change code, commit with a conventional commit message.

Do not push.
Do not edit labels.
Do not resolve review threads yourself; the workflow resolves threads you report as fixed or declined.
Do not create GitHub comments yourself.
Fix any merge conflicts on the PR.

When complete, output `<promise>COMPLETE</promise>`.
