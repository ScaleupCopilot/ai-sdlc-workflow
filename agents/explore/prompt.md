# TASK

/ce-plan Explore the repo to triage and plan out issue #{{ISSUE_NUMBER}}: {{ISSUE_TITLE}}

If the `ce-plan` skill does not load, stop: write one line to `{{FAILURE_FILE}}` naming the skill that did not load, and do not produce the task's output (no assessment, no plan).

This is a read-only first pass. You are not implementing the change. Your job is to help a future implementer by assessing how hard the change would be, whether the issue's claims hold up, and what someone would need to know before starting.

# ISSUE

{{ISSUE_CONTEXT}}

# CONTEXT

Read the project's domain and architecture docs to ground your assessment:

{{PROJECT_DOCS}}

# EXPLORATION

Explore the repo to build an accurate picture. You are encouraged -- but not required -- to cover:

- **Difficulty**: how hard the change looks, and why.
- **Relevant files**: where the change would most likely land.
- **Claims**: whether assertions the issue makes are actually true -- verify them against the code.
- **Open questions**: anything an implementer must resolve before starting.
- **Possible approach**: a sketch of how it might be implemented.

Include only the topics you have something useful to say about. Omit the rest -- do not pad.

# OPEN QUESTIONS

If the issue has an **Open questions** section (checkbox items, some tagged
`**User:**` or `**Agent:**`, some untagged), answer every question -- of any tag
-- that the repo's **docs unambiguously settle**. Write each answer into your
comment above, and list it in `answeredQuestions` so the workflow can tick the
matching checkbox in the issue body.

The bar is high: tick a question only when the docs leave no genuine doubt.
Over-ticking is the dangerous failure, so **leave untouched** any question that
is a real product or design decision you cannot derive from the docs
(especially `User:` questions), or that the docs do not clearly settle. A person
answers those. Only docs are available at this point in the flow -- there is no
implementation yet -- so do not claim code settles a question. When nothing is
clearly settled, return an empty `answeredQuestions`.

In your comment, add a **Questions for you** section that lists every open
question you could **not** settle -- including the `Agent:` ones you could not
derive from the docs -- and for each say what information is missing to answer
it (the product decision, the doc, or the detail you'd need). Leave those
questions out of `answeredQuestions` so their checkboxes stay unticked for a
person. Omit the section only when there are no unsettled questions.

You MAY:

- Read any file.
- Run the project's type-check, focused tests, `git log`, or `git blame` to ground your assessment.

You MUST NOT:

- Edit files, commit, or push.
- Create or edit PRs.
- Edit labels.
- Post comments yourself -- the workflow posts your findings.

When complete, output `<promise>COMPLETE</promise>`.
