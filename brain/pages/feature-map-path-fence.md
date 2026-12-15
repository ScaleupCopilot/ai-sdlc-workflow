---
id: feature-map-path-fence
title: The feature-map agent may change only plain files under docs/feature-map/
category: decision
status: active
tags: [agents, security]
created: "2026-12-15T10:13:53"
updated: "2026-12-15T10:13:54"
---

<!-- compiled_truth -->
## Decision
The feature-map agent runs on every new PR and may only **modify, add or delete plain files under `docs/feature-map/`**. After the run, `git diff --raw -z --no-renames` is parsed (`parseRawDiff`), and `fenceViolations` rejects:
- any path outside the prefix,
- symlinks and submodules (modes `120000`, `160000`),
- statuses other than M/A/D (renames are disabled, so a move shows as a delete plus an add).

## Why
It runs automatically on PRs a human didn't ask it to touch. A hard fence, enforced in pure tested code rather than by the prompt, means it can't slip changes into the product code.

## History
It started as an extraction-based agent that posted PR comments. It was simplified to a single prompt, with no extraction output and no PR comments (d2adafd). It now comments only when it commits a map update or fails.


## Timeline

- time: 2026-12-15T10:13:53
  kind: decision
  summary: "Created this page: The feature-map agent may change only plain files under docs/feature-map/"
  source: "agents/shared/feature-map-fence.ts; git log 729a66b"
  affects: [feature-map-path-fence]

- time: 2026-12-15T10:13:54
  kind: decision
  summary: captured from project history at bootstrap
  source: "agents/shared/feature-map-fence.ts; git log 729a66b"
  affects: [feature-map-path-fence]
