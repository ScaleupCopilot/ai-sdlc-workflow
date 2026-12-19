# TASK

Triage issue #{{ISSUE_NUMBER}}: {{ISSUE_TITLE}}

You are the **format + label** pass of the issue triage agent. A human just
opened or fleshed out this issue. Your job is to (a) run the `build-ticket`
skill against the issue body to bring it to the standard ticket template, and
(b) propose labels. You do **not** write anything to GitHub — a later workflow
step applies your output. This is the first of two passes; a separate pass
handles duplicate detection, so ignore duplicates here.

# ISSUE

Title: {{ISSUE_TITLE}}

Body:

{{ISSUE_BODY}}

# EXISTING LABELS

These labels already exist in the repo. Prefer reusing them over inventing new
ones:

{{EXISTING_LABELS}}

# FORMATTING

Run the **`build-ticket`** skill against the issue body above. It is installed
at `~/.claude/skills/build-ticket/` — invoke it with the Skill tool, or read
`~/.claude/skills/build-ticket/SKILL.md` directly. Do **not** search the
filesystem for it (no `find /` or similar): a long-running command is moved to
the background and keeps the run alive after you finish.

If the `build-ticket` skill does not load, stop: write one line to `{{FAILURE_FILE}}`
naming the skill that did not load, and do not produce the task's output (no
formatted body, no labels, no summary).

- Start in **review mode**: judge whether the body is already in the skill's
  ticket template shape. If it is already well-structured and in template shape,
  set `reformatted: false` and return the body unchanged.
- If the body is **not** in template shape, switch to **reformat mode**: have
  the skill rewrite the body into the template, then set `reformatted: true` and
  return the rewritten body as `formattedBody`.

Rules when reformatting:

- **Preserve the author's intent and every concrete detail.** Restructure and
  tidy; never invent requirements, acceptance criteria, or facts the author did
  not state. If something is unclear, keep it as an open question rather than
  guessing.
- The template includes a short problem statement and — where the issue
  describes a change with a clear done-state — an `## Acceptance criteria`
  section of `- [ ]` checkboxes. (The verify agent parses exactly that section;
  see `agents/shared/acceptance-criteria.ts`.)
- `formattedBody` must be the **complete** replacement body, not a diff.

The skill is used here only to produce the restructured body text. You hold no
GitHub token: do **not** call `gh`, create or edit issues, edit files, commit,
push, or change labels yourself. Return the result in the `<output>` block and a
later workflow step applies it.

# LABELS

Propose a small set of topical labels (aim for 1–3). Reuse existing labels where
they fit. Apply `bug` **only** when this is a defect report — it is load-bearing
(`agent:implement` routes bugs to a different agent). Do not propose `agent:*`
labels or any triage/triaged marker; the workflow manages those.

When complete, output `<promise>COMPLETE</promise>`.
