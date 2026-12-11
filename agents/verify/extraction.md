Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.

```json
<output>
{
  "summary": "1-2 paragraphs: the overall picture, and whether you inferred the criteria because the ticket had no structured ones.",
  "criteria": [
    {
      "id": "R1",
      "text": "The criterion restated in one line.",
      "status": "pass",
      "evidence": "Why this verdict: the files/functions that satisfy it, a test that exercises it, or what is missing."
    }
  ]
}
</output>
```

`summary` and `criteria` are required. `criteria` must list at least one entry.
Each entry needs a non-empty `id`, `text`, and `evidence`, and a `status` of
exactly `pass`, `fail`, or `uncertain`. Preserve the ticket's original ids
(`R1`, `AE2`, …) when they exist; use `C1`, `C2`, … for inferred criteria.
