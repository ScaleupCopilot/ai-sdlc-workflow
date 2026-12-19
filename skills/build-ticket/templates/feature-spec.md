# Feature Spec Template

## How to use this template

Copy this doc for each feature and replace every *\[bracketed prompt\]*. Aim for one to two pages; if a section doesn't apply, write "N/A" and why, rather than deleting it.

| Field | Value |
| --- | --- |
| Status | Ready · Needs input — *\[Ready when no open question needs a user; otherwise the number that do, e.g. "Needs input — 2 user questions"\]* |
| Create date | *\[YYYY-MM-DD: the meeting date, else the day the ticket was written\]* |
| Feature name | *\[Short, specific name\]* |
| Complexity | Low · Medium · High — *\[one line on why\]* |
| Blast radius | Low · Medium · High — *\[who or what breaks if this goes wrong: users, services, data\]* |
| Links | *\[Epic, designs, customer research — as clickable links: repo files as relative links, issues as tracker URLs\]* |
| Technical approach | *\[Link to the engineering spec\]* |

## 1. Overview

**Summary** — *\[One or two sentences: what we're building and for whom.\]*

**Problem** — *\[The user or business pain, with evidence: customer quotes, support tickets, data.\]*

**Goals**

- *\[Outcome 1\]*
- *\[Outcome 2\]*

**Non-goals**

- *\[What this feature deliberately won't do, to keep scope tight\]*

**Success metrics & monitoring**

| Metric | Baseline | Target | Measured by |
| --- | --- | --- | --- |
| *\[e.g. Activation rate\]* | *\[Current\]* | *\[Goal\]* | *\[Dashboard / event\]* |

## 2. Requirements

**User stories**

- As a *\[user type\]*, I want *\[capability\]* so that *\[benefit\]*.

**Acceptance criteria** (Given / When / Then)

- [ ] Given *\[context\]*, when *\[action\]*, then *\[expected result\]*.
- [ ] Given *\[context\]*, when *\[action\]*, then *\[expected result\]*.

**Non-functional requirements** — *\[Performance, security / privacy, accessibility, scale. Only the ones that matter here.\]*

**Constraints** — *\[Compliance, accessibility, or performance expectations as the user experiences them. Technical detail belongs in the eng spec.\]*

**Out of scope / later** — *\[Ideas parked for a future iteration.\]*

## 3. User experience

**User flow** — *\[Key steps from entry point to outcome. Link designs or prototype.\]*

**Edge cases and states** — *\[Empty, error, loading, permissions, first-time vs. returning users.\]*

**Dependencies and risks** — *\[Teams, partners or launches this relies on; what could stop users adopting it.\]*

**Open questions**

- [ ] **User:** *\[A product or business decision, or a fact only stakeholders know\]*
- [ ] **Agent:** *\[A technical choice the implementer can make\]* — default: *\[proposed answer\]*

## 4. Launch

**Validation / beta** — *\[Who tries it before GA, and what we need to learn from them.\]*

**Rollout** — *\[Feature flag, beta cohort, % ramp, migration steps.\]*

**Go-to-market** — *\[Announcement, help docs, pricing or packaging changes, sales and support enablement.\]*

**Post-launch review** — *\[When we check the success metrics (e.g. 30 days after GA) and what decision follows: iterate, expand, or roll back.\]*

**Launch checklist**

- [ ] Acceptance criteria met
- [ ] Beta feedback reviewed and addressed
- [ ] Docs / release notes updated
- [ ] Support and sales briefed
- [ ] Analytics events verified
