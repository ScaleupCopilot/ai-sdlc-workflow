Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.

```json
<output>
{
  "threadReplies": [
    { "commentId": "GraphQL node id from PR_COMMENTS_JSON", "body": "Markdown reply", "resolved": true }
  ],
  "newInlineComments": [
    { "path": "relative/file.ts", "line": 123, "body": "Markdown comment" }
  ],
  "topLevelComments": [
    { "body": "Markdown comment" }
  ]
}
</output>
```

Use empty arrays when there are no replies or comments.

Every unresolved thread you acted on or decided about must have a `threadReplies` entry, so none is left open without an answer:

- Fixed: say what changed, `"resolved": true`.
- Decided not to change (declined, out of scope, accepted risk, already handled, no change needed): say why, `"resolved": true`.
- Asked the reviewer a question, or only partially addressed it: say what is left, `"resolved": false`.
