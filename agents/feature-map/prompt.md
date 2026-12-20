# TASK

Update the feature map for PR #{{PR_NUMBER}}.

Run the `build-feature-map` skill in **update mode**. It is installed on this runner. Do not switch to create mode unless the skill requires it because the synced commit is missing from history.

If the `build-feature-map` skill does not load, stop: write one line to `{{FAILURE_FILE}}` naming the skill that did not load, and do not produce the task's output (no feature-map edits, no commits).

You are on branch `{{BRANCH}}`, already created from `{{BASE_BRANCH}}`.

# RULES

- Edit only files under `{{FEATURE_MAP_PREFIX}}`. Do not change product code, tests, plans, other docs, or brain files.
{{BRAIN_NOTE}}
- Do not push. Do not create branches. Do not edit labels. Do not comment on the PR.
- If the product-code changes do not affect any feature-map page, make no commit.

# COMMIT

Make one or more commits on {{BRANCH}} with the commit message `docs: update feature map for PR #{{PR_NUMBER}}`.

Do not push the branch. 
Do not close the issue. 
Do not edit labels. 
Do not create or edit PRs. 
Fix any merge conflicts on the PR.

When complete, output `<promise>COMPLETE</promise>`.
