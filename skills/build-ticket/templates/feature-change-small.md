# Feature Change Template (Small)

## How to use this template

Use this for an adjustment or enhancement to a feature that already exists. Keep it to one page. If you need more than a page, or it touches a new user flow, use the full Feature Spec Template instead.

| Field | Value |
| --- | --- |
| Status | Ready · Needs input — *\[Ready when no open question needs a user; otherwise the number that do, e.g. "Needs input — 2 user questions"\]* |
| Create date | *\[YYYY-MM-DD: the meeting date, else the day the ticket was written\]* |
| Change name | *\[Short, specific name\]* |
| Related features | *\[Link to the original feature spec or area\]* |
| Complexity | Low · Medium · High — *\[one line on why\]* |
| Blast radius | Low · Medium · High — *\[who or what breaks if this goes wrong: users, services, data\]* |
| Links | *\[Ticket, designs, customer request — as clickable links: repo files as relative links, issues as tracker URLs\]* |

## 1. The change

**Today** — *\[How it works now, in one or two sentences.\]*

**Proposed** — *\[How it will work after the change.\]*

**Why** — *\[The problem or request behind it, with evidence: tickets, customer quotes, data.\]*

**Out of scope** — *\[Related changes we're deliberately not making now.\]*

## 2. Acceptance criteria

- [ ] Given *\[context\]*, when *\[action\]*, then *\[expected result\]*.
- [ ] Existing behavior *\[X\]* still works as before.

**Design** — *\[Link to the updated screen or copy, or "No UI change".\]*

## 3. Impact and release

**Who's affected** — *\[Which users or accounts notice the change, and whether any existing workflow breaks.\]*

**Metrics to watch** — *\[One metric that tells us it worked, or that it hurt something.\]*

**Rollout** — *\[Ship to all · behind a flag · to a cohort first.\]*

**Comms** — *\[Release note, help doc update, heads-up to support or sales, or "None".\]*

**Release checklist**

- [ ] Acceptance criteria met
- [ ] Product sign-off
- [ ] Help docs / release notes updated if needed
