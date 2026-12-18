# fix: Single-run structured output for harnesses that can't resume (issue #28)

## Summary

Add a single-run structured-output path to `runWithExtraction` so the six structured-output agents (seven extraction prompts — triage has two stages) can run under `harness: opencode`, which cannot resume a session. On a non-resumable harness, the function makes ONE agent run whose prompt is the agent's prompt.md followed by its central extraction instructions, then parses the tagged block out of the run transcript with a repairing JSON parser and validates it against the agent's existing schema. The Claude two-run path is untouched. This replaces today's hard refusal of non-resumable harnesses with a working path.

## Problem Frame

`runWithExtraction` (the produce-then-extract pattern) runs the task, then resumes the same session with extraction.md to get a schema-validated tagged block, using sandcastle's maxRetries to feed validation errors back. Sandcastle's opencode provider has no sessionStorage and captureSessions:false, so it cannot resume. Today `runWithExtraction` refuses such a provider before the produce run (agents/shared/run-with-extraction.ts), so under opencode only implement, bug-fix and feature-map can run; review, verify, plan, implement-pr, update-branch and triage cannot. That blocks the whole harness:opencode track from doing anything structured.

## Key Technical Decisions

- KTD1. Parse the transcript ourselves; do not use sandcastle's `Output.object` on the single-run path. `run()` with an output definition does fence-aware tag extraction and schema validation itself, but rejects the messy payloads AC2 requires us to accept (literal newlines in strings, trailing commas, surrounding prose, missing closing tag). So the single-run path calls `run()` WITHOUT an output definition, reads `result.stdout`, and parses the tagged block with a repairing parser, then validates with the same `output.schema` passed by the call site.
- KTD2. Build the combined prompt as a temp promptFile, not an inline prompt. Sandcastle rejects promptArgs with an inline prompt. The single-run path reads the resolved promptFile content, concatenates the central extractionPrompt after it, writes the result to a temp file, and passes that as promptFile with the original promptArgs forwarded. For the inline-prompt case (used only by the unit test), concatenate into an inline prompt with no promptArgs.
- KTD3. Stop the run on the output block's closing tag. On the single run, set completionSignal to the closing tag built from `output.tag` so the iteration ends right after the block is emitted and the block is reliably captured.
- KTD4. Resume check stays per-capability (session storage present and sessions captured). A future resumable harness automatically takes the two-run Claude-style path with no code change.
- KTD5. The Claude/two-run path does not gain the repairing parser. It keeps sandcastle's native extraction plus resumed maxRetries correction, which is strictly more capable.
- KTD6. On an unparseable payload: save the raw transcript to OUTPUT_DIR (`extraction_raw.txt`), then throw (default = agent fails). The 'review posts its raw text instead of failing' variant is NOT built here (User open-question 1).

## Implementation Units

### U1. Repairing tagged-JSON parser
- Files: agents/shared/agent-json.ts (new); agents/shared/agent-json.test.ts (new).
- `parseTaggedJson(transcript, tag)` returns the parsed value or throws. Locate the block after the LAST opening tag; use up to the matching closing tag, else end of string. Strip a wrapping code fence and prose around the JSON. Repair trailing commas and literal newlines/tabs/CR inside string literals (string-aware single pass), then JSON.parse.

### U2. Single-run path in runWithExtraction
- Files: agents/shared/run-with-extraction.ts (modify); agents/shared/run-with-extraction.test.ts (modify).
- Replace the refusal guard with a branch: when the harness has no session storage or does not capture sessions, take the single-run path; otherwise run today's two-run code verbatim.
- Single-run path: build combined prompt (temp promptFile or inline), run WITHOUT output definition, completionSignal = closing tag; parse with parseTaggedJson; validate via output.schema; on failure write extraction_raw.txt and throw.
- The sandcastle `run` dependency is injected (optional second arg) so tests can assert "exactly one run" and "no output definition passed" without a real sandbox. No call-site changes.

### U3. Docs + brain
- brain/pages/harness-setting-and-agent-factory.md — reverse the "opencode cannot run structured-output agents" constraint via the brain CLI.
- docs/SETUP.md — update the note that structured agents are categorically unrunnable under opencode.

## Scope Boundaries

In scope: single-run extraction path; repairing parser + tests; replacing the refusal guard; doc/brain update.
Out of scope: opencode session resume in sandcastle; changing the Claude path; large-context-as-files; opencode CLI install + secret wiring.

## Verification Contract
- npm run typecheck clean.
- npm run test:agents green, in particular agents/shared/agent-json.test.ts (new) and agents/shared/run-with-extraction.test.ts (updated).
- No changes to any agent .ts call site.

## Open question left for a human
- User open-question 1: unparseable opencode output — fail every agent (built here, default), or let review post its raw text while others fail (small follow-up in agents/review/review.ts). Left unticked.
