Emit a single `<output>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<output>` block.

```json
<output>
{
  "comment": "The full markdown comment to post on the issue. Cover the topics you explored (difficulty, relevant files, claims, open questions, possible approach), including only those you have something useful to say about. Write your answers to the open questions you could settle into this comment. Add a 'Questions for you' section listing every open question you could NOT settle (Agent: ones included), each with what information is missing to answer it; omit the section only when there are none.",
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
for an open question the repo's docs **unambiguously** settle — the publish step
ticks the matching checkbox in the issue body. Leave genuinely open questions
(especially product decisions you cannot derive) out, so a person still answers
them. Each entry needs a non-empty `question` (verbatim from the issue, so it can
be matched) and a non-empty `answer`.