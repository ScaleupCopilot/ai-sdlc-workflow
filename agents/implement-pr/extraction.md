Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.
Inside a string value, never write the literal characters `</output>`: they close the block early and truncate your output. If you must refer to the closing tag, split it (`</ output>`) or describe it in words.

```json
<output>
{
  "threadReplies": [
    { "commentId": "GraphQL node id from PR_COMMENTS_JSON", "body": "Markdown reply", "outcome": "fixed", "commit": "a1b2c3d" }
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

- Fixed: say what changed, `"outcome": "fixed"`, and `"commit"`: the SHA (7+ hex characters) of the commit you made for it. The workflow resolves the thread only if that commit is one it pushed, and appends a link to it.
- Decided not to change (declined, out of scope, accepted risk, already handled, no change needed): say why, `"outcome": "declined"`. The thread is resolved. No commit.
- Asked the reviewer a question, or only partially addressed it: say what is left, `"outcome": "open"`. The thread stays open. No commit.
