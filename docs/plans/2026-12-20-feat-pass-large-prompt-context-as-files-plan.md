# Plan: Pass large prompt context as files (#30)

Ticket: `docs/planning/2026-12-16-large-context-as-files.md`

## Problem

Several task prompts inline a potentially large value via `{{KEY}}` substitution. On the
**opencode** harness, sandcastle runs `opencode run … <prompt>` with the whole substituted prompt
as a **single command-line argument** (`node_modules/@ai-hero/sandcastle/dist/index.js`). Linux
caps one argv string at `MAX_ARG_STRLEN` (128 KiB), so a large diff or issue body makes `exec`
fail **before the agent starts**. (claude/codex/pi/cursor pass the prompt on stdin, so only
opencode hits the limit — but the fix is applied to both harnesses so prompts don't fork.)

**Fix:** write each large value to a file in `OUTPUT_DIR` and substitute the file **path** into the
prompt instead of the content. The prompt stops growing with PR/issue size; the agent reads the
file. This follows the existing `{{PR_BODY_FILE}}` precedent.

## Placeholder renames

| Old (inline) | New (file path) | Prompts |
|---|---|---|
| `{{DIFF_TO_MAIN}}` | `{{DIFF_PATH}}` | review, verify, implement-pr |
| `{{PR_COMMENTS_JSON}}` | `{{PR_COMMENTS_PATH}}` | review, implement-pr |
| `{{ISSUE_BODY}}` | `{{ISSUE_BODY_PATH}}` | triage-format, triage-dedupe |
| `{{ISSUE_CONTEXT}}` | `{{ISSUE_CONTEXT_PATH}}` | implement, bug-fix, plan |

Names match the ticket's defaults and LSI-Demo's `DIFF_PATH` / `PR_COMMENTS_PATH` convention. The
ticket's eighth prompt "explore" is this repo's `plan` agent (renamed).

## Backward compatibility (AC3)

Each old name keeps working for **one release**, handled centrally in `prompts.ts`:

- A `RENAMED_PLACEHOLDERS` map (old → new).
- The `required` check treats a required new name as satisfied when the prompt contains the new
  name **or** its deprecated old name.
- The unknown-placeholder (`allowed`) check admits the deprecated old names.
- A one-line `::warning::` names the replacement when an override uses an old name.
- Agent scripts pass **both** the new `*_PATH` value (file path) and the old content value, so an
  old-name override still substitutes with the inline content its author wrote it for (rewriting a
  path into their inline slot would silently break meaning). The unused old key only warns in the
  default no-override case; it is not inserted into the prompt, so argv stays small.

After one release the map and the dual-passed content args are removed; an old name is then just an
unknown placeholder and `resolvePrompt` fails naming the replacement (the other branch of AC3).

## Claude equivalence (AC4)

Prompts reword the diff/JSON/body sections from fenced inline content to a clear imperative with the
path on its own line ("read it: `{{…_PATH}}`"). claude does one extra `Read`; output stays
equivalent. The triage **dedupe** run still sees the reformatted body: its `ISSUE_BODY_PATH` points
at a separate file holding `format.output.formattedBody ?? issue.body`.

## Files touched

- `agents/shared/common.ts` — `writeText` now returns the absolute path it wrote (for a prompt arg).
- `agents/shared/prompts.ts` — rename map + alias-aware `required`/`allowed` + deprecation warning.
- Prompt bodies: `review`, `verify`, `implement-pr`, `implement`, `bug-fix`, `plan`,
  `triage/format`, `triage/dedupe`.
- Agent scripts: `review.ts`, `verify.ts`, `implement-pr.ts`, `implement.ts`, `bug-fix.ts`,
  `plan.ts`, `triage.ts` (two call sites).
- `agents/*/extraction.md` — drop the stale `PR_COMMENTS_JSON` name.
- `docs/SETUP.md` — consumer override table + deprecation note.
- Tests: `agents/shared/prompts.test.ts` (alias behaviour + warning); the
  `prompt-args.test.ts` guardrail continues to pin placeholder↔promptArgs parity.

## Confidence

High. The failure mechanism is confirmed in sandcastle's source, the fix is mechanical and follows
the in-repo `PR_BODY_FILE` pattern, and the placeholder contract is locked down by guardrail tests.
