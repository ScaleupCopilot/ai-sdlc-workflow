# Review mode

You are reviewing a ticket that another agent wrote. Make it correct, implementable and concise, and edit the file in place. If you wrote this ticket, stop and tell the caller to use a fresh agent.

**Inputs from the caller:** the ticket path, the source path (transcript or notes, or `none`), the product docs path (or `none`) and the related tickets (slugs from the same source, or `none`). The templates are in `templates/` next to this file.

Slugs from the related list are valid references, not invented content. Keep them where they mark scope boundaries.

Read the ticket, then search the source for every passage on this theme. The builder may have missed a later mention that changes the picture.

## Checks

**Correct**
- Every statement traces to the source — either said directly or a clear inference from what was said (e.g. Affan explains some refills are one-time orders → a criterion that one-time orders show no "Cancel subscription" action). Keep such inferences when they change what gets built. Remove only what has no basis; turn a needed guess into an open question.
- Where the group changed its mind, the ticket reflects the final position.
- **Reformat** (the caller marks the source as an original ticket): check both directions. Every concrete requirement in the original appears as a criterion, an Out of scope line or an open question. Nothing was added that the original doesn't support. Restore any requirement that was dropped. Turn any gap the builder filled with a guess into an open question.

**Implementable**
- Acceptance criteria are testable Given/When/Then and together cover everything agreed for this theme, including "existing behavior still works" for changes.
- Each open question's answer would change what gets built or how it's verified. Delete questions about prioritisation, owners, scheduling, comms, process, or anything a developer can learn from the code. Add any implementation-blocking question the builder missed.
- Each open question is tagged correctly. `User:` only when it needs a person (product or business decision, policy, a fact only stakeholders know). `Agent:` when the planner or implementer can decide it, and it carries a sensible default. Retag where the builder got it wrong, either way.
- **Status** matches the questions: `Ready` when none are tagged `User:`, otherwise `Needs input — N user question(s)`. Fix it if not.
- Right type: bug = something that exists doesn't behave as intended, documented or as it used to; feature = new or changed behaviour. If the source can't tell whether today's behaviour is intended, the ticket uses the bug template with a `User:` question asking which it is. Switch the template if the builder got it wrong, and say so.
- **Bug tickets:** every repro step, the environment and any error message come from the source, and Expected is backed by a spec, the docs or previous behaviour. Remove invented steps and replace them with a `User:` question. The likely cause appears only as an `Agent:` question, not in the body. Acceptance criteria include the repro case giving the expected result, existing behaviour, and an automated test for the repro case.
- Right template: bug = defect, as above; small = adjustment to something existing, no new flow; full spec = new capability or flow; spike = investigation that produces findings, not shipped code.
- It describes one problem, and doesn't duplicate scope that belongs to a related ticket.
- For a spike, "Done when" items are concrete findings someone can check, not "investigate X".

**Concise** — readable and reviewable in under 2 minutes: roughly 300 words of body text, ~6 acceptance criteria, ~5 open questions at most. If it can't get there without losing agreed scope, return `restructure` and propose the split. The finished ticket has this shape:
- Header: the title, then the template's metadata table with **every row present** and filled (short values; **Create date** as the brief's date in YYYY-MM-DD; Complexity and Blast radius as Low/Medium/High + a few words; "TBD" where the source gives nothing). No separate date line under the title. **Links** holds the source path and any recording or other links. No Source section, quotes, timestamps, or speaker attributions anywhere.
- Links are clickable markdown links: repo files as paths relative to the ticket's folder (check they resolve), files in other repos and issues or tracker tickets as full URLs. Anything with no stable location (scratchpad file, conversation) stays plain text. Remove any URL that isn't backed by a visible remote or the source.
- Below the table, only template sections and fields with real content. Cut empty, "N/A", "None", speculative-metric, and boilerplate-checklist items.
- Today / Proposed / Why: one or two plain sentences each, stating what is or must be — no rationale.
- Open questions: one line each, as `- [ ] **User:** …` or `- [ ] **Agent:** … — default: …` items, user questions first, or the section is absent.

## Return

Reply with:
- **Verdict:** `ready` (Status is `Ready`: no user questions; agent questions don't block), `needs-input` (at least one `User:` question), or `restructure` (should be merged with or split from another theme — say which; don't do it yourself).
- **Changes made:** bullet list, one line each.
- **Open questions:** count after your review, as user / agent.
