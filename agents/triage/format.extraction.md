Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.

```json
<output>
{
  "reformatted": false,
  "formattedBody": null,
  "labels": ["bug"],
  "summary": "One short sentence on what you changed and why, or why you left the body as-is."
}
</output>
```

- `reformatted` (boolean, required): `true` only if you are supplying a
  restructured body.
- `formattedBody` (string or null): the complete replacement body when
  `reformatted` is `true`; otherwise `null`.
- `labels` (array of strings, required, may be empty): the topical labels to
  apply. No `agent:*` labels and no triaged marker.
- `summary` (string, required, non-empty): one line for the status comment.
