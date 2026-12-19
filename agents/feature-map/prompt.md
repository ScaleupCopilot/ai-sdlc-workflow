# TASK

Update the feature map for PR #{{PR_NUMBER}}.

Load the `agent-skills:build-feature-map` skill (just `build-feature-map` if skills aren't prefixed by plugin) with the Skill tool and run it in **update mode**. Do not switch to create mode unless the skill requires it because the synced commit is missing from history.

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
