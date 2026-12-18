Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.
Inside a string value, never write the literal characters `</output>`: they close the block early and truncate your output. If you must refer to the closing tag, split it (`</ output>`) or describe it in words.

```json
<output>
{
  "summary": "1-3 paragraphs explaining your review: the main problems you found and which comments matter most, or why it was already clean. You did not change any code.",
  "inlineComments": [
    { "path": "relative/file.ts", "line": 123, "body": "Markdown comment" }
  ],
  "replies": [
    { "commentId": "GraphQL node id from PR_COMMENTS_JSON", "body": "Markdown reply" }
  ]
}
</output>
```

Use empty arrays when there are no inline comments or replies.
