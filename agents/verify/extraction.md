Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.
Inside a string value, never write the literal characters `</output>`: they close the block early and truncate your output. If you must refer to the closing tag, split it (`</ output>`) or describe it in words.

```json
<output>
{
  "summary": "1-2 sentences for the run log: where the criteria came from (the issue's criteria list, a docs/planning/ ticket file, or inferred because neither had one).",
  "criteria": [
    {
      "id": "AC1",
      "text": "Given a cohort with no leads, when the user opens it, then an empty state is shown.",
      "status": "pass",
      "brief": "EmptyState renders when the cohort has no leads; covered by a component test.",
      "evidence": "EmptyState renders in CohortView when leads is empty; CohortView.test.tsx covers it."
    },
    {
      "id": "AC2",
      "text": "Given a cohort with archived rows, when exported, then the CSV includes them.",
      "status": "fail",
      "brief": "Export filters out archived rows, so the CSV misses them.",
      "evidence": "export_cohort filters archived rows out; no test covers export of archived rows.",
      "fix": {
        "missing": "Exported CSV leaves out archived rows.",
        "where": "api/export.py export_cohort (the WHERE clause on archived_at).",
        "change": "Drop the archived_at IS NULL filter for cohort exports; keep it for the live list.",
        "confirm": "Add test_export_includes_archived_rows in tests/test_export.py: archive one row, export, assert it is in the CSV.",
        "file": "api/export.py"
      }
    }
  ]
}
</output>
```

`summary` and `criteria` are required. `criteria` must list at least one entry.
Each entry needs a non-empty `id`, `text`, `brief`, and `evidence`, and a
`status` of exactly `pass`, `fail`, or `uncertain`.

`brief` is the one-line overview shown in the status comment's checklist: one or
two short sentences, under 150 characters, plain text with no markdown or line
breaks. Say the gist of the verdict (what was found, or what is missing), not the
reasoning.

`evidence` goes in the ledger table: one or two short sentences, under 250
characters. State what delivers the criterion, what is missing, or (for
`uncertain`) the open question, naming the file, function, or test. No preamble,
no restating the criterion, no explaining why you chose the status, no filler
("However", "Note that", "This is…"). `fix` carries the detail for a `fail`.

Every `fail` entry also needs a `fix` object with non-empty `missing`, `where`,
`change`, and `confirm`, plus `file`: one repo-relative path the PR's diff
changes, which the gap's review thread attaches to. It becomes the PR comment the next `agent:implement`
run fixes the code from, so make it specific. Omit `fix` for `pass` and
`uncertain`.

When the prompt listed the issue's criteria, return exactly one entry per listed
criterion, with its listed id (`AC1`, `AC2`, …) and its text unchanged.

Otherwise, use `AC1`, `AC2`, … for items from a `docs/planning/` ticket's
acceptance-criteria (or `Done when`) section, with each item's first line copied
verbatim as `text`, or `C1`, `C2`, … for inferred criteria restated in one line.
