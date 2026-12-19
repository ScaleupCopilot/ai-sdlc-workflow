# Structured output on harnesses that can't resume

2026-12-16

| Field | Value |
| --- | --- |
| Status | Needs input — 1 user question |
| Change name | Single-run structured output path in `runWithExtraction` for opencode |
| Related features | `produce-then-extract` decision; `harness-setting-and-agent-factory` (harness key the check reads) |
| Complexity | Medium — a repairing parser, a fallback path, and output rules in seven prompts |
| Blast radius | High — review, verify, explore, implement-pr, update-branch and triage (two stages) all depend on parsed output |
| Links | Conversation, 2026-12-16 (`opencode-harness-source.md`); reference: LSI-Demo `.sandcastle/agent-workflows/shared/agent-json.ts` and `review/review.ts` |

## 1. The change

**Today** — `runWithExtraction` does a produce run, then resumes the same session with `extraction.md`, retrying through sandcastle's `maxRetries`. sandcastle can't resume an opencode session, so the second run and every retry throw.

**Proposed** — When the harness can't resume, `runWithExtraction` makes one run whose prompt is `prompt.md` followed by the extraction instructions, then parses the tagged block from the transcript with a repairing parser and validates it against the same schema. No resumed retries happen on this path. Claude keeps today's two-run path unchanged.

**Why** — Six of the nine agents (seven extraction prompts, since triage has two stages) fail on opencode before producing any result.

**Out of scope** — Adding opencode session resume to sandcastle upstream; changing the Claude path; passing diffs and issue bodies as files (`large-context-as-files`); opencode workflow install and secrets (`opencode-workflow-runtime`).

## 2. Acceptance criteria

- [ ] Given `harness: opencode`, when any of the six agents runs (triage: each of its two stages), then it makes exactly one agent run and its output passes the agent's existing schema.
- [x] Given a payload with literal newlines inside strings, a code fence, a trailing comma, prose around the JSON, or a missing closing tag, when it is parsed, then it is repaired and accepted (unit tests for each case).
- [x] Given no parseable payload, then the raw transcript is saved to the output dir and the agent follows the per-agent failure rule (open question 1).
- [x] Given `harness: claude`, then the produce and resumed-extraction runs happen exactly as today.
- [x] Given a consumer `prompt.md` override, then the single-run path still appends the central extraction instructions, which consumers can't override.

## Open questions

- [x] **User:** When opencode output can't be parsed, should every agent fail the run, or should review post its raw text as LSI-Demo does while verify, triage, update-branch, implement-pr and explore fail? — **Resolved:** every agent fails the run; review raw-text posting deferred to a later ticket
- [x] **Agent:** Is the resume check per harness name or per capability? — default: per capability (the provider has session storage), so a future resumable harness takes the two-run path. — **Resolved:** per capability (`sessionStorage` and `captureSessions`)
- [x] **Agent:** Should the Claude path also run the repairing parser before validation? — default: no, keep this ticket to the opencode path. — **Resolved:** no; Claude keeps sandcastle's extraction with resumed retries
