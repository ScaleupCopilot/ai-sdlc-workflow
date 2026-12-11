// Run: npx tsx --test .sandcastle/agents-workflow/shared/*.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseAcceptanceCriteria,
  tickAcceptanceCriteria,
} from "./acceptance-criteria";

const BUG = `# Export drops archived rows

| Field | Value |
| --- | --- |
| Status | Ready |

## 1. The defect

**Steps to reproduce**

1. Open a cohort
2. Export

## 2. Acceptance criteria

- [ ] Given a cohort with archived rows, when exported, then the CSV includes them.
- [x] Existing behavior export of active rows still works as before.
- [ ] An automated test covers the repro case.

## 3. Open questions

- [ ] **User:** Is excluding archived rows ever intended?
- [ ] **Agent:** Where to add the test — default: tests/test_export.py
`;

const SMALL_FEATURE = `## 2. Acceptance criteria

- [ ] Given a lead, when the user hovers, then actions appear.
  - nested detail that belongs to the item above
  - [ ] nested checkbox, also part of the item above

**Design** — No UI change.

## 3. Impact and release

**Release checklist**

- [ ] Acceptance criteria met
- [ ] Product sign-off
`;

const FEATURE_SPEC = `## 2. Requirements

**User stories**

- As an operator, I want X so that Y.

**Acceptance criteria** (Given / When / Then)

- [ ] Given A, when B, then C.
- [ ] Given D, when E, then F.

**Non-functional requirements** — Fast.

## 4. Launch

**Launch checklist**

- [ ] Support and sales briefed
`;

const SPIKE = `## 2. Done when

- [ ] A worked mapping of rule X exists.
- [ ] A recommendation is written.

## 3. Output
`;

const texts = (body: string) => parseAcceptanceCriteria(body).map((c) => c.text);

describe("parseAcceptanceCriteria", () => {
  it("reads only the bug template's acceptance-criteria section", () => {
    const criteria = parseAcceptanceCriteria(BUG);
    assert.deepEqual(
      criteria.map((c) => [c.id, c.checked]),
      [
        ["AC1", false],
        ["AC2", true],
        ["AC3", false],
      ],
    );
    assert.equal(
      criteria[0].text,
      "Given a cohort with archived rows, when exported, then the CSV includes them.",
    );
  });

  it("stops at a bold label and ignores nested items and release checklists", () => {
    assert.deepEqual(texts(SMALL_FEATURE), [
      "Given a lead, when the user hovers, then actions appear.",
    ]);
  });

  it("reads the feature spec's bold Acceptance criteria label", () => {
    assert.deepEqual(texts(FEATURE_SPEC), [
      "Given A, when B, then C.",
      "Given D, when E, then F.",
    ]);
  });

  it("reads a spike's Done when section", () => {
    assert.deepEqual(texts(SPIKE), [
      "A worked mapping of rule X exists.",
      "A recommendation is written.",
    ]);
  });

  it("returns nothing when there is no criteria section", () => {
    assert.deepEqual(texts("## Required changes\n\n- [ ] Do a thing\n"), []);
  });

  it("ignores checkboxes inside fenced code blocks", () => {
    const body = "## Acceptance criteria\n\n```md\n- [ ] not real\n```\n- [ ] real one\n";
    assert.deepEqual(texts(body), ["real one"]);
  });

  it("matches the heading by name regardless of case or numbering", () => {
    assert.deepEqual(texts("### acceptance CRITERIA\n- [ ] one\n* [ ] two\n"), ["one", "two"]);
  });

  it("keeps a deeper sub-heading inside the section", () => {
    const body = "## Acceptance criteria\n### Part A\n- [ ] one\n## Next\n- [ ] out\n";
    assert.deepEqual(texts(body), ["one"]);
  });

  it("gives duplicate items distinct keys", () => {
    const keys = parseAcceptanceCriteria("## Done when\n- [ ] Same\n- [ ] same\n").map(
      (c) => c.key,
    );
    assert.deepEqual(keys, ["same#0", "same#1"]);
  });
});

describe("tickAcceptanceCriteria", () => {
  it("ticks only the requested items and changes no other byte", () => {
    const [ac1, , ac3] = parseAcceptanceCriteria(BUG);
    const { body, ticked } = tickAcceptanceCriteria(BUG, [ac1.key]);
    assert.deepEqual(ticked, [ac1.key]);
    assert.equal(
      body,
      BUG.replace(
        "- [ ] Given a cohort with archived rows",
        "- [x] Given a cohort with archived rows",
      ),
    );
    assert.equal(parseAcceptanceCriteria(body).find((c) => c.key === ac3.key)?.checked, false);
  });

  it("never ticks open questions with the same text", () => {
    const body = "## Acceptance criteria\n- [ ] Ship it\n## Open questions\n- [ ] Ship it\n";
    const [criterion] = parseAcceptanceCriteria(body);
    assert.equal(
      tickAcceptanceCriteria(body, [criterion.key]).body,
      "## Acceptance criteria\n- [x] Ship it\n## Open questions\n- [ ] Ship it\n",
    );
  });

  it("skips keys that no longer match and items already ticked", () => {
    const [, ac2] = parseAcceptanceCriteria(BUG);
    const result = tickAcceptanceCriteria(BUG, ["gone#0", ac2.key]);
    assert.deepEqual(result.ticked, []);
    assert.equal(result.body, BUG);
  });

  it("preserves CRLF line endings", () => {
    const body = "## Acceptance criteria\r\n- [ ] one\r\n- [ ] two\r\n";
    const [one] = parseAcceptanceCriteria(body);
    assert.equal(one.text, "one");
    assert.equal(
      tickAcceptanceCriteria(body, [one.key]).body,
      "## Acceptance criteria\r\n- [x] one\r\n- [ ] two\r\n",
    );
  });
});
