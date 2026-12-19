# Bug Template

## How to use this template

Use this for a defect: something that exists doesn't behave as intended, documented or previously worked. If the fix needs new or changed behaviour that nobody has agreed on yet, it's a feature request, so use a feature template instead.

| Field | Value |
| --- | --- |
| Status | Ready · Needs input — *\[Ready when no open question needs a user; otherwise the number that do, e.g. "Needs input — 2 user questions"\]* |
| Create date | *\[YYYY-MM-DD: the meeting date, else the day the ticket was written\]* |
| Bug name | *\[Short, specific name: the symptom, not the suspected cause\]* |
| Severity | Low · Medium · High · Critical — *\[one line: data loss, blocked workflow, wrong result, cosmetic\]* |
| Affected area | *\[Feature, screen or service where it shows up\]* |
| Blast radius | Low · Medium · High — *\[who is hit and how often: all users, one account type, an edge case\]* |
| Links | *\[Source, tracker issue, logs, error reports, screenshots — as clickable links: repo files as relative links, issues as tracker URLs\]* |

## 1. The defect

**Steps to reproduce**

1. *\[Starting state: user type, account, data\]*
2. *\[Action\]*
3. *\[Action\]*

**Expected** — *\[What should happen, and what says so: spec, docs, previous behaviour.\]*

**Actual** — *\[What happens instead, including any error message.\]*

**Environment** — *\[Where it happens: browser, device, app version, environment, account. "All" if unrestricted.\]*

**Frequency** — *\[Always · intermittent · once.\]*

**Workaround** — *\[How affected users get past it today, if anything.\]*

**Regression** — *\[When it started or which release introduced it, if known.\]*

**Out of scope** — *\[Related problems this fix deliberately won't address.\]*

## 2. Acceptance criteria

- [ ] Given *\[the starting state from the repro steps\]*, when *\[the action\]*, then *\[the expected result\]*.
- [ ] Existing behavior *\[X\]* still works as before.
- [ ] An automated test covers the repro case.

## 3. Open questions

- [ ] **User:** *\[A fact only a person knows, e.g. which behaviour is intended\]*
- [ ] **Agent:** *\[A technical choice the implementer can make\]* — default: *\[proposed answer\]*
