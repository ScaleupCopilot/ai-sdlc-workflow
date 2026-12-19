# Project board status sync

| Field | Value |
| --- | --- |
| Status | Needs input — 1 user question |
| Create date | 2026-12-19 |
| Change name | Agents move the issue's GitHub Projects Status as they start |
| Related features | Label-driven pipeline ([label-driven-pipeline](../../brain/pages/label-driven-pipeline.md)); triage, implement, bug-fix, review and verify agents |
| Complexity | Medium — one shared helper, Projects v2 GraphQL IDs, called from four workflows |
| Blast radius | Low — board moves are best-effort; a failure must never fail an agent run |
| Links | Conversation, 2026-12-19 |

## 1. The change

**Today:** Agents report progress only through labels (`agent:in-progress`, `agent-triaged`) and status comments. An issue's Status field on a GitHub Projects board never changes unless a person moves it.

**Proposed:** When a consumer configures a project board, the agents set the issue's Status field as they work. Triage sets it to **Todo** (the board's "To do" option) when the triaged body's metadata Status is `Ready`. Implement (and bug-fix, which shares the `agent:implement` trigger) sets it to **In Progress** when its run starts. Review or verify sets it to **In Review** when its run starts. The moves happen in the prepare or publish jobs, which hold the token, never in the agent step.

**Why:** The board stops matching what the agents are actually doing.

**Out of scope:** Moving the issue to Done (GitHub's built-in project workflow handles that on close); implement-pr and update-branch runs; adding issues to the board.

## 2. Acceptance criteria

- [ ] Given a configured board and an issue on it, when triage finishes and the body's metadata Status is `Ready`, then the issue's Status is Todo.
- [ ] Given triage leaves the metadata Status as `Needs input — …`, when triage finishes, then the board Status is unchanged.
- [ ] Given a configured board, when an implement or bug-fix run passes the open-questions gate and starts, then the issue's Status is In Progress. A run the gate refuses does not move it.
- [ ] Given a PR that closes an issue on the board, when a review or verify run starts on that PR, then that issue's Status is In Review.
- [ ] Given no board is configured, the issue is not on the board, or the Status option is missing, when an agent runs, then it behaves exactly as today.
- [ ] Given the Projects API call fails, when an agent runs, then the run still succeeds or fails on its own result.

## Open questions

- [ ] **User:** Which boards must be supported? GitHub App installation tokens can reach org-owned Projects (with the App's Projects permission) but not user-owned ones. Options: (a) org-owned only, using the App identity; (b) also user-owned, which needs a PAT and breaks the [github-app-identity](../../brain/pages/github-app-identity.md) decision.
- [ ] **Agent:** How does a consumer name the board? — default: `project: <owner>/<number>` in `.agents/config.yaml`; absent means the feature is off.
- [ ] **Agent:** How are Status options matched? — default: case-insensitive name match on "Todo"/"To do", "In Progress" and "In Review", with an optional override map in `.agents/config.yaml`.
- [ ] **Agent:** Which issue does a PR run move? — default: every issue the PR closes by closing keyword (`closingIssuesReferences`).
