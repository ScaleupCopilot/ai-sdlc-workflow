# TASK

Load the `compound-engineering:ce-work` skill with the Skill tool and use it to implement issue #{{ISSUE_NUMBER}}: {{ISSUE_TITLE}} as described in the issue's content.

When the work is committed, use the `mattpocock-skills:pr` skill to write the PR body and save it to `{{PR_BODY_FILE}}`. Do not create the PR yourself — the workflow opens it with this body.

If the `compound-engineering:ce-work` or `mattpocock-skills:pr` skill does not load, stop: write one line to `{{FAILURE_FILE}}` naming the skill that did not load, and do not produce the task's output (no implementation, no commits, no PR body).

You are on branch `{{BRANCH}}`, already created from `{{BASE_BRANCH}}`.

# ISSUE

{{ISSUE_CONTEXT}}

# CONTEXT

Read the project's domain and architecture docs before changing code:

{{PROJECT_DOCS}}

Explore the repo and relevant tests before editing. Check for any files or work that is currently on the branch, that may contribute to the current task / issue - don't re-perform that same work, use what's available.

Write the plan as described in the issue to the "docs/plans" folder to preserve history of features. Review comment history and make any updates to the plans that are necessary.

# EXECUTION

Where a test seam already exists, or a new one is being proposed, do red-green-refactor:

1. RED: write a failing test
2. GREEN: implement the smallest correct change
3. REPEAT until the issue is done
4. REFACTOR

Do not improvise new test seams, such as extracting out a function so that it can be tested in isolation. This creates spaghetti tests.

Run focused tests where relevant.

# COMMIT

Make one or more commits on `{{BRANCH}}` with conventional commit messages.

Do not push the branch.
Do not close the issue.
Do not edit labels.
Do not create or edit PRs.
Fix any merge conflicts on the PR.

When complete, output `<promise>COMPLETE</promise>`.
