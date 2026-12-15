---
title: Document the agent-tools test scripts in the README - Plan
type: docs
date: 2026-12-15
origin: issue #12 (dogfood)
execution: docs
---

# Document the agent-tools test scripts in the README - Plan

## Goal

Issue #12 asks that the `agent-tools/` test scripts be documented in the
`README.md`. Today they are only referenced collectively: `README.md:7` ends
"…and their tests", and the `npm test` comment (`README.md:22`) names the glob
`agent-tools/test-*.sh`. No per-script documentation exists anywhere. The
detailed agent-tools prose lives in `docs/SETUP.md` ("## Shared tools and
retries"), which also owns the run command and the `jq` requirement.

## Scope decisions

The exploration raised three scope questions the docs do not settle. Resolved
as follows, keeping the README a thin index and leaving behavioural detail to
SETUP.md so the two do not drift:

1. **Depth** — a thin index: one row per `test-*.sh` mapping it to the
   production scripts it covers, with a one-line purpose lifted from each test
   file's header.
2. **README vs SETUP.md** — the README gets the per-script index; it
   cross-links to `docs/SETUP.md` for the behavioural detail of the production
   scripts rather than restating it.
3. **Existing partial mentions** — left as-is. `README.md:7` and the `npm test`
   comment are correct and the new index does not contradict them.

## The four test scripts (source: each file's header)

| Test script | Covers | Purpose |
|---|---|---|
| `test-agent-tools.sh` | `gh-retry.sh`, `agent-status.sh` | stub `gh` binaries, no network |
| `test-handoff.sh` | `handoff.sh`, `push-bundle.sh` | real git repos + a local bare origin |
| `test-install-central.sh` | `install-central.sh` | fake central checkout + stub npm, no network |
| `test-publish-tools.sh` | `finish-run.sh`, `post-thread-replies.sh` | stub `gh`, no network |

## Approach

Add a short "### Agent-tools tests" subsection under `## Development` in
`README.md` with the table above, the standalone run note (each script is
runnable on its own with `bash agent-tools/<name>.sh`), the collective
`npm run test:agent-tools` command, and a cross-link to
`docs/SETUP.md` ("## Shared tools and retries"). Keep the `jq` 1.6+ note that
`README.md:17` already carries; do not duplicate it.

## Verification

Docs-only. Confirm the referenced scripts/paths exist and the run commands match
`package.json`. No code or test changes.
