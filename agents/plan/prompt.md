# TASK

Plan issue #{{ISSUE_NUMBER}}: {{ISSUE_TITLE}}

**First, load the `compound-engineering:ce-plan` skill with the Skill tool** and
follow it to plan this issue. Pass it the issue number and title above as the
feature description. Do this before any other exploration: the skill decides how
to research and structure the plan.

If the `compound-engineering:ce-plan` skill does not load, stop: write one line to `{{FAILURE_FILE}}` naming the skill that did not load, and do not produce the task's output (no assessment, no plan).

You are running headless in a CI pipeline (no person is watching), so treat this
as ce-plan's **pipeline mode**:

- **Never ask a question or wait for an answer.** Nobody can reply. Where ce-plan
  would ask the user, make the call yourself when it is a technical choice, or
  record it under "Questions for you" (below) when it is a product decision.
- Write the plan as markdown. ce-plan may save it under the docs root's `plans/`
  folder, but that file is **thrown away** when the run ends: nothing is
  committed or pushed. **The plan reaches the issue only through your comment**,
  so the comment must carry the plan itself, not a link to the file.
- Skip ce-plan's hand-off steps: do not start `ce-work`, create issues, or show
  a next-steps menu.

You are planning, not implementing. The plan should give a future implementer
what they need before starting: how hard the change is and why, the files it
will most likely touch, whether the issue's claims hold up against the code, and
the approach to take.

# ISSUE

{{ISSUE_CONTEXT}}

# CONTEXT

Read the project's domain and architecture docs to ground the plan:

{{PROJECT_DOCS}}

# THE COMMENT

Your comment is posted on the issue as-is. Make it the plan ce-plan produced,
in full, with the open-question answers and "Questions for you" section below
added. Keep it under 60,000 characters (GitHub's limit is 65,536): if the plan
is longer, keep its decisions, file list, units of work and risks, and cut the
supporting detail. Include only sections with something useful to say -- do not
pad.

# OPEN QUESTIONS

If the issue has an **Open questions** section (checkbox items, some tagged
`**User:**` or `**Agent:**`, some untagged), answer every question you can
settle. Write each answer into your comment above, and list it in
`answeredQuestions` so the workflow can tick the matching checkbox in the issue
body. A question counts as settled when:

- **`Agent:` and untagged questions:** the repo's docs settle it, or your plan
  settles it -- you made a concrete technical choice (where the test goes, which
  module owns the change) and wrote it into the plan.
- **`User:` questions:** the repo's docs or the issue itself **unambiguously**
  settle it. Never settle a `User:` question with your own preference or a
  suggested default: an unticked `User:` question stops the implement agent from
  starting, and ticking it on a guess skips the person who has to decide.

Over-ticking is the dangerous failure, so **leave untouched** any question that
is a real product or design decision the docs and issue do not settle, or that
you are not sure of. A person answers those; you may still suggest an answer in
the comment's "Questions for you" section, without ticking it. When nothing is
settled, return an empty `answeredQuestions`.

In your comment, add a **Questions for you** section that lists every open
question you could **not** settle -- including the `Agent:` ones you could not
derive from the docs -- and for each say what information is missing to answer
it (the product decision, the doc, or the detail you'd need). Leave those
questions out of `answeredQuestions` so their checkboxes stay unticked for a
person. Omit the section only when there are no unsettled questions.

You MAY:

- Read any file.
- Run the project's type-check, focused tests, `git log`, or `git blame` to ground the plan.
- Write the plan file ce-plan creates (it is discarded when the run ends).

You MUST NOT:

- Edit any other file, commit, or push.
- Create or edit PRs.
- Edit labels.
- Post comments yourself -- the workflow posts your findings.

When complete, output `<promise>COMPLETE</promise>`.
