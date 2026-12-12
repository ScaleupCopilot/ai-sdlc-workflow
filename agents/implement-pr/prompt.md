# TASK

/ce-work Address unresolved review feedback on PR #{{PR_NUMBER}} on branch `{{BRANCH}}`.

PR title: {{PR_TITLE}}
Linked issue: #{{ISSUE_NUMBER}} {{ISSUE_TITLE}}

This is not a fresh review. Focus on the PR conversation and unresolved feedback.

# LINKED ISSUE

{{LINKED_ISSUE}}

# CURRENT DIFF TO MAIN

```diff
{{DIFF_TO_MAIN}}
```

# PR COMMENTS

```json
{{PR_COMMENTS_JSON}}
```

# TICKET VERIFICATION COMMENTS

The Ticket Verification agent leaves two kinds of comment, recognisable by
hidden markers in their bodies:

- **Gap comments** (`<!-- agent-verify:criterion:… -->`). Act only on those
  marked `<!-- agent-verify:state:open -->`: each names an acceptance criterion
  of the linked issue that is not met, with **What's missing**, **Where**,
  **Change needed**, and **How to confirm**. Make that change so the criterion
  is met, and add or run the test it names. Ignore gap comments marked
  `state:met` ("✅ Now met"), `state:orphaned` ("Criterion no longer in the
  issue"), or `state:superseded`; they are closed.
- **The ledger** (`<!-- agent-verify:ledger… -->`). Newer runs post it on the
  linked issue, but older PRs may still carry one. It is a report, not a to-do
  list. Do not act on it; the open gap comments are the actionable items.

Do not reply to gap comments. The verify agent re-checks them on its next run
and updates them itself.

# PROCESS

For each actionable comment or unresolved thread:

- Change code when the reviewer is right.
- Reply when a reply adds useful context.
- Decline clearly when the requested change is wrong or out of scope.
- Ignore stale/context-only comments.

Run focused tests where relevant.

If you change code, commit with a conventional commit message.

Do not push.
Do not edit labels.
Do not resolve review threads yourself; the workflow resolves threads you report as fixed.
Do not create GitHub comments yourself.
Fix any merge conflicts on the PR.

When complete, output `<promise>COMPLETE</promise>`.
