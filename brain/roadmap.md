---
slug: roadmap
title: Roadmap
role: milestones
updated: "2026-12-15T10:42:10"
---

# Roadmap

Milestones come from the tickets in `docs/ai-sdlc-migration/` (all dated 2026-12-14). Each has a GitHub issue. **Dates and durations below are placeholders, not commitments. Needs confirmation.**

```mermaid
gantt
  title AI SDLC migration (order from ticket dependencies, dates illustrative)
  dateFormat YYYY-MM-DD
  section Central repo
  central-agents-repo #1 (code + tools + CI moved)  :done, c1, 2026-12-14, 2d
  v1.0.0 tag                                         :done, c2, after c1, 1d
  section Reuse
  reusable-agent-workflows #4 (workflow_call)        :r1, after c2, 7d
  consumer-agents-config #5 (.agents/config.yaml)    :r2, after r1, 5d
  per-repo-prompt-overrides #6                       :r3, after r2, 4d
  consumer-setup-command #7 (npx … setup)            :r4, after r3, 5d
  section First consumer
  migrate-startup-sourcing #8                        :m1, after r4, 3d
```

## Status

- **central-agents-repo** (#1): **done** 2026-12-15. All acceptance criteria verified. Repo is private. Released as `v1.0.0`; `v1.0.1` adds the brain.
- **reusable-agent-workflows** (#4): Ready. Converts the nine `agent-*.yaml` workflows. Suggested first: `agent-review` (it pushes nothing). **Blocker to solve first:** a private repo shares Actions workflows only with repos under the same owner, and the repo's Actions access is `none`. `roughley/startup-sourcing` is under a different owner. Options: move it into `ScaleupCopilot`, make this repo public, or check out the central code with the App token instead of calling it with `uses:`.
- **consumer-agents-config** (#5): Ready.
- **per-repo-prompt-overrides** (#6): Ready.
- **consumer-setup-command** (#7): needs input (whether to set secrets, whether to allow agent subsets).
- **migrate-startup-sourcing** (#8): needs input (what to do with the legacy `.sandcastle/` files).
