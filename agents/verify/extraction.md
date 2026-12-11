Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.

```json
<output>
{
  "summary": "1-2 paragraphs: the overall picture, and where the criteria came from (the issue's acceptance-criteria section, a docs/planning/ ticket file, or inferred because neither had one).",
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

Ids: `AC1`, `AC2`, … for items from an acceptance-criteria (or `Done when`)
section, numbered in the order they appear; `C1`, `C2`, … for inferred criteria.

For an `AC` criterion, `text` is the item's first line copied verbatim, without
the leading `- [ ] ` or `- [x] ` marker. Do not reword it: the workflow matches
this text against the issue. For a `C` criterion, `text` restates it in one line.
