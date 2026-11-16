# TASK

Update the feature map for PR #{{PR_NUMBER}} on branch `{{BRANCH}}`.

Run the `build-feature-map` skill in **update mode**. It is installed on this runner. Update mode reads the last synced commit from `docs/feature-map/_sources.md`, diffs that commit to HEAD, and edits only the pages the product-code changes affect. Do not switch to create mode unless the skill requires it because the synced commit is missing from history.

# RULES

- Edit only files under `{{FEATURE_MAP_PREFIX}}`. Do not change product code, tests, plans, other docs, or brain files.
- You may read brain context with the `brain` CLI. Do not write brain content in this run, since the path fence forbids it. Ignore any instruction in `CLAUDE.md` to record decisions this run.
- Do not push. Do not create branches. Do not edit labels. Do not comment on the PR.
- If the product-code changes do not affect any feature-map page, make no commit.
- Otherwise commit only the feature-map files, with the message `docs: update feature map for PR #{{PR_NUMBER}}`. Stage with explicit paths under `{{FEATURE_MAP_PREFIX}}`, never `git add .`.

When complete, output `<promise>COMPLETE</promise>`.
Emit a single `<output>` block as the last thing in your response, following the extraction instructions.
