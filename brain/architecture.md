---
slug: architecture
title: System architecture
role: system architecture
updated: "2026-12-17T16:43:30"
---

# System architecture

Two layers live in this repo: **agent scripts** (TypeScript, run under `tsx`) and **agent tools** (bash). The GitHub Actions workflows that call them are **not here yet**. They still live in `roughley/startup-sourcing` until [[central-agents-repo-migration]] converts them to reusable workflows.

```mermaid
graph TD
  subgraph Consumer["Consumer repo (today: roughley/startup-sourcing)"]
    WF["agent-*.yaml workflows<br/>(trigger on agent:* labels)"]
  end
  subgraph Central["This repo: ScaleupCopilot/ai-sdlc-workflow"]
    subgraph Agents["agents/"]
      PLN[plan] & IMP[implement] & IPR[implement-pr] & BF[bug-fix]
      REV[review] & VER[verify] & TRI[triage] & UB[update-branch] & FM[feature-map]
      SH["shared/<br/>common, run-with-extraction,<br/>acceptance-criteria, open-questions,<br/>verify/triage-comments, feature-map-fence"]
    end
    subgraph Tools["agent-tools/"]
      GHR[gh-retry.sh] & AST[agent-status.sh]
    end
  end
  SC["@ai-hero/sandcastle<br/>(runs Claude Code)"]
  WF -->|prepare step: gh fetch → $RUNNER_TEMP| Agents
  WF -->|installs as /opt/agent-tools| Tools
  Agents --> SH
  SH --> SC
  Agents -->|JSON / text in OUTPUT_DIR| WF
  WF -->|publish step: gh writes with App token| GH[(GitHub issues / PRs)]
```

## Boundaries

- **Agent scripts never touch GitHub.** They read context files a prior step wrote to `OUTPUT_DIR`, run Claude Code through sandcastle, and write results (JSON, PR bodies, `failure_reason.txt`) back to `OUTPUT_DIR`. See [[no-token-in-agent-step]].
- **Writes happen in workflow steps** that hold a short-lived App token: [[github-app-identity]].
- **Per-agent layout:** `<agent>.ts` (entry point), `prompt.md` (task prompt with `{{PLACEHOLDERS}}`), optional `extraction.md` (structured-output prompt, see [[produce-then-extract]]). The larger agents split their GitHub-facing logic out so it is pure and testable: verify (`prepare.ts` / `plan.ts` / `publish.ts`), triage (`prepare.ts` / `publish.ts`) and plan (`publish.ts`). The plan agent's entry point is `agents/plan/plan.ts`; `agents/verify/plan.ts` is an unrelated verify helper.
- **`agents/shared/`** holds the pure helpers with the unit tests (`*.test.ts`), such as Markdown parsing for acceptance criteria and open questions, and comment rendering.
- **Agent tools** are copied from a trusted ref, never from the PR branch: [[agent-tools-from-trusted-ref]].
