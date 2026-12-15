# TASK

/ce-debug Explore the repo to triage and fix the defect outlined in issue #{{ISSUE_NUMBER}}: {{ISSUE_TITLE}}

You are on branch `{{BRANCH}}`, already created from `main`.

# ISSUE

{{ISSUE_CONTEXT}}

# CONTEXT

Read the project's domain and architecture docs before changing code:

- `CONTEXT.md`
- `docs/adr/` if relevant
- `.sandcastle/CODING_STANDARDS.md`

# EXECUTION

For any problems found write write a test using red-green-refactor:

1. RED: write a failing test
2. GREEN: implement the smallest correct change
3. REPEAT until the issue is done
4. REFACTOR

Do not improvise new test seams, such as extracting out a function so that it can be tested in isolation. This creates spaghetti tests.

Run focused tests where relevant.

# COMMIT

Make one or more commits on `{{BRANCH}}` with conventional commit messages.

When the work is committed, use the `mattpocock-skills:pr` skill to write the PR body and save it to `{{PR_BODY_FILE}}`. Do not create the PR yourself — the workflow opens it with this body.

Do not push the branch.
Do not close the issue.
Do not edit labels.
Do not create or edit PRs.
Fix any merge conflicts on the PR.

When complete, output `<promise>COMPLETE</promise>`.
