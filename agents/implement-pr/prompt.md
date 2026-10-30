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
