# Add a Node version line to the README (non-main default branch drill)

- **Issue:** #23
- **Type:** docs / dogfood drill
- **Branch:** `agent/issue-23-dogfood-add-a-node-version-line-to-the-readme-non-` (cut from `drill/scratch-default`, a non-`main` default branch)

## Why

This is a dogfooding drill. Its primary purpose is to exercise the full
agent pipeline (triage → implement → PR) when the repository's default branch
is **not** `main` — here the work branches off `drill/scratch-default`. The
code change itself is intentionally small so the drill stays focused on the
branching behaviour.

Triage flagged this as a possible duplicate of #18; both ask for the same
README change. Closing/linking duplicates is a human decision and out of scope
for implementation.

## Acceptance criteria

- The README clearly states the Node version (22+) required to run the agents
  and tests locally.
- No files other than the README change (plus this planning doc, kept for
  history per the repo's `docs/plans/` convention).

## Current state

The README already mentions the Node requirement, but only inside a bundled
sentence under `## Development`:

> Needs Node 22+, plus bash and `jq` 1.6+ for the agent-tools tests.

The Node version is not stated as a dedicated, prominent requirement.

## Plan

1. Give the Node requirement its own explicit line in the `## Development`
   section so the required version (22+) is stated clearly on its own, with the
   bash/`jq` tooling requirement kept as a separate, secondary note.
2. Change nothing else.

There is no test seam for README prose, so red/green does not apply here;
the change is documentation only.
