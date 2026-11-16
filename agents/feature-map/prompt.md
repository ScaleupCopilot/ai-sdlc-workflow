# TASK

Update the feature map for PR #{{PR_NUMBER}}.

Run the `build-feature-map` skill in **update mode**. It is installed on this runner. Do not switch to create mode unless the skill requires it because the synced commit is missing from history.

You are on branch `{{BRANCH}}`, already created from `main`.

# RULES

- Edit only files under `{{FEATURE_MAP_PREFIX}}`. Do not change product code, tests, plans, other docs, or brain files.
- You may read brain context with the `brain` CLI. Do not write brain content in this run, since the path fence forbids it. 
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
