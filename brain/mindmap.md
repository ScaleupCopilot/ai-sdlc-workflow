---
slug: mindmap
title: Feature mindmap
role: feature mindmap
updated: "2026-12-15T10:12:55"
---

# Feature mindmap

```mermaid
mindmap
  root((ai-sdlc-workflow))
    Issue agents
      triage
        build-ticket format
        dedupe comment-only
      explore
        answer open questions
      implement
        feature
        bug-fix
    PR agents
      implement-pr
        address review threads
      review
      verify
        acceptance criteria
        gap threads
        agent-verified
      update-branch
      feature-map
        path fence
    Shared
      common env and output
      runWithExtraction
      markdown parsers
      comment renderers
    Agent tools
      gh-retry
      agent-status comment
    Platform
      GitHub App identity
      token isolation
      label pipeline
    Migration
      central repo
      reusable workflows
      consumer .agents config
      prompt overrides
      setup command
```
