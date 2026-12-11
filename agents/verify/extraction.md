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
    }
  ]
}
</output>
```

`summary` and `criteria` are required. `criteria` must list at least one entry.
Each entry needs a non-empty `id`, `text`, and `evidence`, and a `status` of
exactly `pass`, `fail`, or `uncertain`.

When the prompt listed the issue's criteria, return exactly one entry per listed
criterion, with its listed id (`AC1`, `AC2`, …) and its text unchanged.

Otherwise, use `AC1`, `AC2`, … for items from a `docs/planning/` ticket's
acceptance-criteria (or `Done when`) section, with each item's first line copied
verbatim as `text`, or `C1`, `C2`, … for inferred criteria restated in one line.
