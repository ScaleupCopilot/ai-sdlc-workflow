Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.
Inside a string value, never write the literal characters `</output>`: they close the block early and truncate your output. If you must refer to the closing tag, split it (`</ output>`) or describe it in words.

```json
<output>
{
  "comment": "The full markdown comment to post on the issue: the plan you produced with the ce-plan skill, in full (not a link to the plan file, which is discarded), under 60,000 characters. Write your answers to the open questions you could settle into this comment. Add a 'Questions for you' section listing every open question you could NOT settle (Agent: ones included), each with what information is missing to answer it; omit the section only when there are none.",
  "answeredQuestions": [
    {
      "question": "The checkbox text of an open question you settled, copied verbatim from the issue's Open questions section.",
      "answer": "How the repo's docs settle it. This is also written into the comment above."
    }
  ]
}
</output>
```

`comment` is required and must be non-empty markdown.

`answeredQuestions` is required but may be an empty array. Include an entry only
for an open question you settled — the publish step ticks the matching checkbox
in the issue body. An `Agent:` or untagged question is settled by the docs or by
a concrete choice your plan made; a `User:` question only when the docs or the
issue **unambiguously** settle it, never by your own preference. Leave genuinely
open questions (especially product decisions you cannot derive) out, so a person
still answers them: an unticked `User:` question blocks the implement agent. Each entry needs a non-empty `question` (verbatim from the issue, so it can
be matched) and a non-empty `answer`.