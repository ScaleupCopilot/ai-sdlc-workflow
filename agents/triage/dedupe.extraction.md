Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.

```json
<output>
{
  "duplicateOf": null,
  "rationale": "Why this is (or is not) a duplicate."
}
</output>
```

- `duplicateOf` (integer issue number, or null): the issue this duplicates, or
  `null` when none is a true duplicate. Give just the number, without `#`.
- `rationale` (string): one or two sentences. Required and posted in the comment
  when `duplicateOf` is set; it may be empty when `duplicateOf` is `null`.
