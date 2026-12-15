---
slug: roadmap
title: Roadmap
role: milestones
updated: "2026-12-15T10:13:09"
---

# Roadmap

Milestones come from the tickets in `docs/ai-sdlc-migration/` (all dated 2026-12-14). **Dates and durations below are placeholders, not commitments. Needs confirmation.**

```mermaid
gantt
  title AI SDLC migration (order from ticket dependencies, dates illustrative)
  dateFormat YYYY-MM-DD
  section Central repo
  central-agents-repo (code + tools + CI moved)   :done, c1, 2026-12-14, 2d
  v1.0.0 tag                                       :c2, after c1, 1d
  section Reuse
  reusable-agent-workflows (workflow_call)         :r1, after c2, 7d
  consumer-agents-config (.agents/config.yaml)     :r2, after r1, 5d
  per-repo-prompt-overrides                        :r3, after r2, 4d
  consumer-setup-command (npx … setup)             :r4, after r3, 5d
  section First consumer
  migrate-startup-sourcing                         :m1, after r4, 3d
```

## Status

- **central-agents-repo**: mostly done. Code and tools imported with history, `package.json`, CI and README are in. Still open: public/private decision, `v1.0.0` tag.
- **reusable-agent-workflows**: Ready. Converts the nine `agent-*.yaml` workflows. Suggested first: `agent-review` (it pushes nothing).
- **consumer-agents-config**: Ready.
- **per-repo-prompt-overrides**: Ready.
- **consumer-setup-command**: needs input (whether to set secrets, whether to allow agent subsets).
- **migrate-startup-sourcing**: needs input (what to do with the legacy `.sandcastle/` files).
