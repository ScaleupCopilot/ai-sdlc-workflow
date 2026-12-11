Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.

```json
<output>
{
  "summary": "1-2 paragraphs: the overall picture, and where the criteria came from (the issue's criteria list, a docs/planning/ ticket file, or inferred because neither had one).",
  "criteria": [
    {
      "id": "AC1",
      "text": "Given a cohort with no leads, when the user opens it, then an empty state is shown.",
      "status": "pass",
      "evidence": "Why this verdict: the files/functions that satisfy it, a test that exercises it, or what is missing."
    },
    {
      "id": "AC2",
      "text": "Given a cohort with archived rows, when exported, then the CSV includes them.",
      "status": "fail",
      "evidence": "export_cohort filters archived rows out; no test covers export of archived rows.",
      "fix": {
        "missing": "Exported CSV leaves out archived rows.",
        "where": "api/export.py export_cohort (the WHERE clause on archived_at).",
        "change": "Drop the archived_at IS NULL filter for cohort exports; keep it for the live list.",
        "confirm": "Add test_export_includes_archived_rows in tests/test_export.py: archive one row, export, assert it is in the CSV."
      }
    }
  ]
}
</output>
```

`summary` and `criteria` are required. `criteria` must list at least one entry.
Each entry needs a non-empty `id`, `text`, and `evidence`, and a `status` of
exactly `pass`, `fail`, or `uncertain`.

Every `fail` entry also needs a `fix` object with non-empty `missing`, `where`,
`change`, and `confirm`. It becomes the PR comment the next `agent:implement`
run fixes the code from, so make it specific. Omit `fix` for `pass` and
`uncertain`.

When the prompt listed the issue's criteria, return exactly one entry per listed
criterion, with its listed id (`AC1`, `AC2`, …) and its text unchanged.

Otherwise, use `AC1`, `AC2`, … for items from a `docs/planning/` ticket's
acceptance-criteria (or `Done when`) section, with each item's first line copied
verbatim as `text`, or `C1`, `C2`, … for inferred criteria restated in one line.
