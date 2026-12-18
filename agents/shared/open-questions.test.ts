// Run: npx tsx --test agents/shared/*.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  answeredQuestionKeys,
  parseOpenQuestions,
  questionText,
  tickOpenQuestions,
  unansweredUserQuestions,
} from "./open-questions";

const BUILD_TICKET = `# Export drops archived rows

| Field | Value |
| --- | --- |
| Status | Ready |

## 2. Acceptance criteria

- [ ] Given a cohort with archived rows, when exported, then the CSV includes them.
- [ ] An automated test covers the repro case.

## 3. Open questions

- [ ] **User:** Is excluding archived rows ever intended?
- [x] **Agent:** Where to add the test — default: tests/test_export.py
- [ ] Should the export button show a spinner while running?
`;

const texts = (body: string) => parseOpenQuestions(body).map((q) => q.text);

describe("parseOpenQuestions", () => {
  it("reads only the Open questions section, not acceptance criteria", () => {
    const questions = parseOpenQuestions(BUILD_TICKET);
    assert.deepEqual(
      questions.map((q) => [q.id, q.tag, q.checked]),
      [
        ["Q1", "user", false],
        ["Q2", "agent", true],
        ["Q3", null, false],
      ],
    );
  });

  it("keeps the checkbox text verbatim, including the tag prefix", () => {
    assert.deepEqual(texts(BUILD_TICKET), [
      "**User:** Is excluding archived rows ever intended?",
      "**Agent:** Where to add the test — default: tests/test_export.py",
      "Should the export button show a spinner while running?",
    ]);
  });

  it("detects the tag whether the colon is inside or outside the bold, or plain", () => {
    const body =
      "## Open questions\n- [ ] **User**: a\n- [ ] Agent: b\n- [ ] **Agent:** c\n";
    assert.deepEqual(
      parseOpenQuestions(body).map((q) => q.tag),
      ["user", "agent", "agent"],
    );
  });

  it("matches the heading regardless of case or numbering", () => {
    assert.deepEqual(texts("### 4. open QUESTIONS\n- [ ] one\n* [ ] two\n"), [
      "one",
      "two",
    ]);
  });

  it("stops at the next sibling heading", () => {
    const body = "## Open questions\n- [ ] in\n## Next\n- [ ] out\n";
    assert.deepEqual(texts(body), ["in"]);
  });

  it("reads a bold-label Open questions section", () => {
    const body =
      "**Open questions**\n\n- [ ] **User:** one?\n- [ ] untagged two?\n\n**Design**\n\n- [ ] not a question\n";
    assert.deepEqual(texts(body), ["**User:** one?", "untagged two?"]);
  });

  it("finds a tagged checkbox placed outside any Open questions section", () => {
    const body =
      "## Notes\n\nSome prose.\n\n- [ ] **Agent:** Which module owns this?\n- [ ] untagged, so ignored here\n";
    assert.deepEqual(
      parseOpenQuestions(body).map((q) => [q.text, q.tag]),
      [["**Agent:** Which module owns this?", "agent"]],
    );
  });

  it("ignores checkboxes inside fenced code blocks", () => {
    const body = "## Open questions\n\n```md\n- [ ] not real\n```\n- [ ] real one\n";
    assert.deepEqual(texts(body), ["real one"]);
  });

  it("returns nothing when there is no Open questions section", () => {
    assert.deepEqual(texts("## Acceptance criteria\n\n- [ ] Do a thing\n"), []);
  });

  it("gives duplicate questions distinct keys", () => {
    const keys = parseOpenQuestions(
      "## Open questions\n- [ ] Same one?\n- [ ] same one?\n",
    ).map((q) => q.key);
    assert.deepEqual(keys, ["same one?#0", "same one?#1"]);
  });

  it("keys a tagged question off its text, ignoring the tag", () => {
    const [q] = parseOpenQuestions("## Open questions\n- [ ] **Agent:** Pick X?\n");
    assert.equal(q.key, "pick x?#0");
  });
});

describe("tickOpenQuestions", () => {
  it("ticks only the requested questions and changes no other byte", () => {
    const [q1] = parseOpenQuestions(BUILD_TICKET);
    const { body, ticked } = tickOpenQuestions(BUILD_TICKET, [q1.key]);
    assert.deepEqual(ticked, [q1.key]);
    assert.equal(
      body,
      BUILD_TICKET.replace(
        "- [ ] **User:** Is excluding",
        "- [x] **User:** Is excluding",
      ),
    );
  });

  it("never un-ticks and skips keys that no longer match", () => {
    const [, q2] = parseOpenQuestions(BUILD_TICKET); // already ticked
    const result = tickOpenQuestions(BUILD_TICKET, ["gone#0", q2.key]);
    assert.deepEqual(result.ticked, []);
    assert.equal(result.body, BUILD_TICKET);
  });

  it("preserves CRLF line endings", () => {
    const body = "## Open questions\r\n- [ ] one\r\n- [ ] two\r\n";
    const [one] = parseOpenQuestions(body);
    assert.equal(one.text, "one");
    assert.equal(
      tickOpenQuestions(body, [one.key]).body,
      "## Open questions\r\n- [x] one\r\n- [ ] two\r\n",
    );
  });
});

describe("answeredQuestionKeys", () => {
  it("matches answered questions to unticked keys, ignoring the tag prefix", () => {
    const keys = answeredQuestionKeys(BUILD_TICKET, [
      "Is excluding archived rows ever intended?",
      "Should the export button show a spinner while running?",
    ]);
    assert.deepEqual(keys, [
      "is excluding archived rows ever intended?#0",
      "should the export button show a spinner while running?#0",
    ]);
  });

  it("matches when the agent echoes the tag back verbatim", () => {
    assert.deepEqual(
      answeredQuestionKeys(BUILD_TICKET, [
        "**User:** Is excluding archived rows ever intended?",
      ]),
      ["is excluding archived rows ever intended?#0"],
    );
  });

  it("skips already-ticked questions and ones the agent did not answer", () => {
    const keys = answeredQuestionKeys(BUILD_TICKET, [
      "Where to add the test — default: tests/test_export.py", // already [x]
      "A question nobody asked",
    ]);
    assert.deepEqual(keys, []);
  });
});

describe("unansweredUserQuestions", () => {
  it("returns only unticked User: questions, not Agent: or untagged ones", () => {
    assert.deepEqual(
      unansweredUserQuestions(BUILD_TICKET).map(questionText),
      ["Is excluding archived rows ever intended?"],
    );
  });

  it("is empty once every User: question is ticked", () => {
    const body = BUILD_TICKET.replace("- [ ] **User:**", "- [x] **User:**");
    assert.deepEqual(unansweredUserQuestions(body), []);
  });

  it("finds a User: question placed outside the Open questions section", () => {
    const body = "## Notes\n\n- [ ] User: Which plan tier gets this?\n";
    assert.deepEqual(unansweredUserQuestions(body).map(questionText), [
      "Which plan tier gets this?",
    ]);
  });

  it("is empty for an issue with no questions", () => {
    assert.deepEqual(unansweredUserQuestions("Just a description.\n"), []);
  });
});
