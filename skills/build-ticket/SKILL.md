---
name: build-ticket
description: Use when writing, reviewing or reformatting a single feature, bug/defect or spike ticket in docs/planning/ — classifying bug vs feature and using the bug template for defects — from a ticket brief (a problem statement plus where it was discussed in a meeting transcript, call notes, chat thread, or the conversation itself), or from an existing poorly written ticket (a file, or pasted text from Jira, Linear, GitHub or similar). Invoked by transcript-to-tickets for each extracted ticket, or directly when the user says "write a ticket for X", "file a bug for X", "log this defect", "turn this into a ticket", "review this ticket", or "clean up / reformat / rewrite this ticket".
---

# Build Ticket

Write one right-sized ticket in `docs/planning/` for one problem, review one that another agent wrote, or rebuild a badly written ticket in the standard shape. Ticket knowledge lives here: templates, shape, length budget, open-question rules and review checks. Callers such as `transcript-to-tickets` decide *what* to ticket. This skill decides *how* the ticket is written.

**Core principle:** a ticket describes *what needs to be built*, not the literal words spoken. The source holds the justification and the ticket holds the work. A reviewer should be able to judge any ticket in under 2 minutes.

## Modes

| Mode | When | What you do |
|---|---|---|
| **Build** | You were given a ticket brief, or the user asked for a ticket | Write the ticket file (below) |
| **Review** | You were given a ticket path to review | Follow [review.md](review.md) and edit the file in place |
| **Reformat** | You were given an existing ticket that doesn't follow the templates (vague, rambling, solution-first, or pasted from another tracker) | Treat the original as the source and rebuild it with build mode ([Reformat mode](#reformat-mode)) |

Review mode polishes a ticket that is already in template shape. If the ticket isn't in template shape, use Reformat.

Never review a ticket you built. A builder that reviews its own ticket approves it without real scrutiny.

## The ticket brief

A brief is the input to build mode. Callers pass these fields. When the user invokes this skill directly, gather them from the conversation yourself and ask only for what you can't work out.

| Field | What it holds |
|---|---|
| `slug` | 2–5 word kebab-case name, e.g. `bulk-export-companies` |
| `problem` | One or two sentences: what's wrong or missing, and for whom |
| `type` | `bug`, `feature` or `unknown`: the caller's first read. Optional; you make the final call in build step 2 |
| `source_path` | Path to the full source (transcript, notes) or `none`. If the source is only pasted text, write it to the scratchpad first |
| `excerpts` | Line ranges or quoted passages for **every** place this was discussed |
| `signals` | Decisions, disagreements, changes of mind, unresolved points, gaps in the source |
| `links` | Recording URL or other links for the Links row, or `none` |
| `product_docs` | Path to `docs/feature-map/` if it describes this product, else `none` |
| `related` | Other tickets from the same source: slug and one-line problem each, or `none`. Use these to avoid overlap and to point to them by slug |
| `date` | YYYY-MM-DD: the meeting date, else today. Goes in the Create date row |
| `output_path` | Where to write. Default `docs/planning/<date>-<slug>.md`; append `-2`, `-3` if taken |

## Build mode

1. **Read the source.** Read the excerpts first, then enough around each one (and skim the rest) to understand the context. In circular conversations the meaning is often a few minutes earlier. The brief's `problem` is a starting point, so correct it if the source says otherwise. If `product_docs` is set, read the related pages so "Today" and the acceptance criteria match how the product actually works.
2. **Classify, then pick a template.** First decide whether this is a bug or a feature. Treat "defect" and "bug" as the same thing. The brief's `type` is a starting point, so correct it if the source says otherwise.
   - **Bug:** something that exists doesn't behave as intended, as documented, or as it used to. Signals: "broken", "error", "crashes", "wrong", "stopped working", "used to", a repro path, an error message.
   - **Feature:** the request is for behaviour that doesn't exist yet or changes behaviour that works as designed. Signals: "add", "should also", "it would be nice", "can we".
   - **Unclear:** the source can't tell whether today's behaviour is intended (e.g. "export leaves out archived rows"). Use the bug template and add a `User:` question: "Is <behaviour> a bug or intended? If intended, this becomes a feature change." Don't guess.

   A bug whose fix needs a new flow or a product decision about what should happen is still a bug ticket. Put the decision in an open question rather than switching to a feature spec.

   | Template | When |
   |---|---|
   | [templates/bug.md](templates/bug.md) | A bug or defect, as classified above |
   | [templates/feature-change-small.md](templates/feature-change-small.md) | Adjusts or extends something that exists, fits on one page, adds no new user flow |
   | [templates/feature-spec.md](templates/feature-spec.md) | New capability, a new or changed user flow, multiple user types, or real launch/rollout work |
   | [templates/spike.md](templates/spike.md) | Time-boxed investigation whose output is findings and a recommendation, not shipped code |

   If you can't choose between the two feature templates, pick the small one and add an open question saying it may need promoting.

   **Bug tickets:**
   - **Repro steps, Expected and Actual** come from the source only. Never invent a step, environment or error message to make the repro complete. If the source has no reliable repro, keep what it does say and add a `User:` question asking for the missing steps or environment.
   - **Expected** must come from something: a spec, the docs, product docs, or "it used to work". If nothing says what should happen, that is a `User:` question.
   - **The likely cause** isn't part of the ticket body. If the source suggests one, add it as an `Agent:` question with the suggestion as the default ("Root cause — default: investigate <suggested area> first").
   - **Acceptance criteria:** the repro case now gives the expected result, existing behaviour still works, and an automated test covers the repro case.
3. **Fill the metadata table completely.** Keep every row of the template's top table and give each a short value. Set **Status** last, after the open questions are written (step 6). **Create date** is `date` (YYYY-MM-DD). Complexity and Blast radius are your judgment (Low/Medium/High plus a few words). **Links** holds `source_path` and `links`, and is the only place the ticket cites its source. Write "TBD" for any row the source says nothing about.

   **Make every link in the Links row clickable** with markdown link syntax:
   - **A file in this repo:** a link relative to the ticket's own folder, e.g. `[meeting notes](../meetings/2026-12-16-sync.md)`. Check the file exists at that path.
   - **A file in another repo:** the full URL to that file on its host, e.g. `[agent-json.ts](https://github.com/<owner>/<repo>/blob/main/<path>)`. Build it only from a remote URL you can see (`git remote get-url origin` in that repo, or a URL in the source). If you can't find the remote, write the path as plain text.
   - **An issue, PR or tracker ticket:** the full tracker URL, e.g. `[#33](https://github.com/<owner>/<repo>/issues/33)` or `[PROJ-123](https://<org>.atlassian.net/browse/PROJ-123)`. For a bare `#33` in a GitHub repo, build the URL from this repo's `origin` remote. For another tracker, link only when the source gives the URL or its base.
   - **Anything with no stable location** (a scratchpad file, "the conversation", a call with no recording): plain text, no link. Never invent a URL.
4. **Body: include only sections with real content.** Follow the template's order, but include a section, field or row only when the source gives you something concrete for it. Omit the rest entirely: no "N/A", no "None", no placeholder metrics, no generic checklists. Always delete "How to use this template". The date goes only in the Create date row; don't add a date line under the title.
5. **Shape:**
   - **Related tickets:** when scope touches a ticket in `related`, say so by slug (e.g. in Out of scope or Related features) instead of covering it twice.
   - **Today / Proposed** (features) and **Expected / Actual** (bugs): one or two plain sentences each. **Steps to reproduce:** numbered, one action per step.
   - **Why:** one sentence naming the problem, with no evidence narrative.
   - **Acceptance criteria:** testable Given/When/Then. Most of the detail belongs here. For a change, include "existing behaviour still works".
   - Other kept fields: a short phrase or sentence each.
   - **Open questions:** see below.

   Every sentence states either what is true today or what must be built. Leave quotes, timestamps, speaker names and the reasons behind decisions in the source.

   **Length budget:** about 300 words of body text (not counting the metadata table), at most about 6 acceptance criteria and at most about 5 open questions. If the ticket won't fit, the brief probably covers two tickets. Say so in your return rather than cramming them together.
6. **Open questions.** Include a question only if its answer changes what gets built or how it is verified. When writing a criterion would mean guessing a fact, ask the question instead. Leave out questions about prioritisation, owners, scheduling, comms, process, and "how does it work today" (a developer can read the code). Format them as `- [ ] **<tag>:** <one line; list the options if there are obvious ones>` under `## Open questions`, or omit the section.

   Tag each question by who can answer it:
   - **`User:`** needs a person: a product or business decision, a policy or compliance call, a fact only stakeholders know (customer commitments, pricing, legal wording), or a choice between options the source left open on purpose.
   - **`Agent:`** the planning or implementing AI can decide it: a technical choice with a sensible default, something settled by existing code conventions or the product docs, or a detail where any reasonable answer satisfies the acceptance criteria. Add the default you'd pick: `- [ ] **Agent:** <question> — default: <answer>`.

   When unsure, tag it `User:`. Order user questions first.
7. **Set Status** in the metadata table:
   - `Ready` when no question is tagged `User:`. Agent questions never block; the planner takes the defaults unless it finds a reason not to.
   - `Needs input — N user question(s)` otherwise.
8. **Write** the file to `output_path`, creating `docs/planning/` if needed.

### After building

- **Running as a sub-agent:** return the output path, the template chosen, the type (bug / feature, and whether you changed the brief's `type`), the Status, the number of open questions (user / agent), and anything the brief got wrong (it's really two tickets, it overlaps another theme, the problem statement is off). Don't review. The caller dispatches a fresh reviewer.
- **Running in the main session:** dispatch one fresh sub-agent on Sonnet (`model: "sonnet"`) with this prompt: *"Use the build-ticket skill in review mode. Ticket: `<output_path>`. Source: `<source_path>`. Product docs: `<product_docs>`. Related: `<related>`."* Then report the file path, the template, the type (bug / feature), the Status, the open-question count (user / agent) and the reviewer's verdict. Don't paste the ticket into chat.

## Reformat mode

The input is an existing ticket: a file path, or text pasted from Jira, Linear, GitHub or similar. The original ticket becomes the **source**, and you rebuild it with build mode. Every build rule applies, so the result reads the same as a ticket built from a transcript.

1. **Keep the original.** Copy it to the scratchpad as `<slug>-original.md` before changing anything, whether it was pasted or is a file. That copy is `source_path`. It is what the reviewer checks against.
2. **Derive the brief** from the original:
   - `slug`: from the existing filename if it is in `docs/planning/`, else 2–5 words from the title.
   - `problem`: what is wrong or missing, and for whom. Many weak tickets state only a solution ("add a button to X"). Work out the problem behind it. If you can't, write the problem as best you can and add a `User:` question to confirm it.
   - `excerpts`: the whole original ticket. `signals`: contradictions, TODOs, vague words ("fast", "better", "etc."), unanswered comments, and decisions made in a comment thread (the latest one wins).
   - `links`: every real link in the original (tracker issue, designs, docs, recordings). These go in the Links row.
   - `related`: tickets in `docs/planning/` that cover overlapping scope, plus any the original names.
   - `date`: the original's created date if it has one, else today.
   - `output_path`: if the original is a tracked file in `docs/planning/`, overwrite it in place (git keeps the old version). Otherwise write `docs/planning/<date>-<slug>.md` and leave the original untouched. Do something else only if the user asks.
3. **Run build mode steps 1–8** using that brief, plus these rules:
   - **Account for every requirement.** Each concrete requirement in the original ends up as an acceptance criterion, an Out of scope line, or an open question. Drop only padding, history, status chatter and duplicates.
   - **Add no scope.** If the original is vague, ask an open question instead of filling the gap with a plausible guess.
   - **Use the tracker's issue type as `type`.** Bug or Defect → `bug`; Story, Feature, Task or Improvement → `feature`. Still check it against the content in build step 2: trackers are often mislabelled. If you switch the type, say so in **What changed**.
   - **Map tracker fields where they fit.** Use the original's severity or priority-as-severity for a bug's Severity, its estimate or points for Complexity, its parent or epic for Related features, and its URL for Links. Drop assignee, priority, sprint and labels: they are scheduling, not the work.
   - **More than one problem:** if the original bundles several problems, or won't fit the length budget, don't write anything. Report the proposed split (a slug and a one-line problem for each) and wait for the user to choose.
4. **Hand off** as in [After building](#after-building), with `Source: <scratchpad copy of the original> (reformat: original ticket; check that no requirement was dropped or invented)` in the reviewer prompt. Also report a short **What changed** list: requirements turned into open questions, anything dropped and why, and whether the template or scope changed.

## Common mistakes

- **Feature disguised as a bug, or the reverse.** "The report doesn't show X" is a bug only if X was meant to be there. If nobody can say, ask.
- **Inventing a repro.** A bug ticket with made-up steps sends the developer down the wrong path. Ask for missing steps instead.
- **Transcribing instead of interpreting.** "John said the button should be blue" is not a problem statement. Work out what John was trying to fix.
- **Inventing answers.** If a criterion needs a fact nobody stated, ask it as an open question.
- **Padding.** Filling every template field, citing quotes, or explaining decisions.
- **Off-target questions.** Prioritisation, owners, scheduling, comms, and "how it works today".
- **Blocking on questions the agent can answer.** A library choice, a file location or an error-message wording is `Agent:` with a default, not a reason to mark the ticket `Needs input`.
- **Reading only the excerpt.** Read the surrounding source too.
- **Reformatting by polishing.** Rewording a bad ticket line by line keeps its bad structure. Rebuild it from the template, using the original only as the source.
- **Reformat drift.** Quietly dropping a requirement the original stated, or filling a vague spot with your own guess.
