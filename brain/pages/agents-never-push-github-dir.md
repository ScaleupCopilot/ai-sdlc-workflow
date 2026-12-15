---
id: agents-never-push-github-dir
title: "No agent may push changes under .github/; update-branch may only bring in the base's versions"
category: decision
status: active
tags: [security, workflows, publish]
created: "2026-12-15T17:32:26"
updated: "2026-12-15T17:32:26"
---

<!-- compiled_truth -->
## Decision
`push-bundle.sh` refuses any agent bundle that changes a path under `.github/`, whichever agent produced it. The one exception is update-branch: the publish job reads the base branch tip itself (`origin/<base>`, never from agent output) and passes it as `BASE_SHA`. Each `.github/` path the merge changed must then be byte-identical to its version in `BASE_SHA`.

## Why
- The GitHub App has Workflows: write, and pushes made with an App token trigger workflows. An agent steered by prompt injection could plant a workflow, a local action or a CODEOWNERS change that runs with the repo's secrets.
- Before this, only feature-map had a path fence ([[feature-map-path-fence]]), and the plan's mitigation for "a bundle touching workflows" was not actually enforced.
- `.github/` as a whole rather than just `.github/workflows/`, because local actions and CODEOWNERS carry the same risk and the check costs no more.

## Consequences
- An implement or bug-fix ticket that legitimately needs CI config, issue templates or similar under `.github/` is refused; a human makes those changes.
- update-branch fails closed when the PR itself edits a `.github/` file that the base also changed, or when the base moves its `.github/` files between the agent's merge and the publish.
- `workflows.test.ts` enforces that every publish job runs `handoff.sh verify`, then `publish-checks.ts outputs <agent>`, before any push-bundle step, and that update-branch's push sets `BASE_SHA`.

Related: [[no-token-in-agent-step]], [[github-app-identity]], [[feature-map-path-fence]].


## Timeline

- time: 2026-12-15T17:32:26
  kind: decision
  summary: "Created this page: No agent may push changes under .github/; update-branch may only bring in the base's versions"
  source: "issue #4 code review"
  affects: [agents-never-push-github-dir]

- time: 2026-12-15T17:32:26
  kind: decision
  summary: Initial decision body
  source: "issue #4 code review"
  affects: [agents-never-push-github-dir]
