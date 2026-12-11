// Run: npx tsx --test .sandcastle/agents-workflow/shared/*.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAcceptanceCriteria } from "./acceptance-criteria";
import {
  criterionHash,
  findGapComments,
  findLedgerComment,
  isVerified,
  LEDGER_MARKER,
  openGapsByHash,
  renderMetGap,
  renderOpenGap,
  renderOrphanedGap,
  selectCriteria,
} from "./verify-comments";

const BOT = "ai-sdlc-workflow[bot]";
const BODY = "## Acceptance criteria\n- [ ] One\n- [x] Two\n- [x] Three\n";
const [one, two, three] = parseAcceptanceCriteria(BODY);

const gap = (id: number, criterion: typeof one, login = BOT) => ({
  id,
  login,
  body: renderOpenGap(criterion, "Nothing implements it.", "abc1234"),
});

describe("findGapComments", () => {
  it("reads App-authored gap comments and their state", () => {
    const comments = [
      gap(1, one),
      { id: 2, login: BOT, body: "unrelated" },
      { id: 3, login: BOT, body: LEDGER_MARKER },
    ];
    const gaps = findGapComments(comments, BOT);
    assert.deepEqual(
      gaps.map((g) => [g.id, g.hash, g.state]),
      [[1, criterionHash(one.key), "open"]],
    );
  });

  it("ignores markers in comments by anyone else", () => {
    assert.deepEqual(findGapComments([gap(1, one, "someone")], BOT), []);
  });

  it("reads the met and orphaned states", () => {
    const [open] = findGapComments([gap(1, one)], BOT);
    const met = findGapComments([{ id: 1, login: BOT, body: renderMetGap(open, "def5678") }], BOT);
    const orphaned = findGapComments([{ id: 1, login: BOT, body: renderOrphanedGap(open) }], BOT);
    assert.equal(met[0].state, "met");
    assert.equal(orphaned[0].state, "orphaned");
    assert.match(met[0].body, /> One/);
    assert.match(orphaned[0].body, /> One/);
  });
});

describe("findLedgerComment", () => {
  it("finds only the App's ledger", () => {
    const comments = [
      { id: 1, login: "someone", body: LEDGER_MARKER },
      { id: 2, login: BOT, body: `${LEDGER_MARKER}\nledger` },
    ];
    assert.equal(findLedgerComment(comments, BOT)?.id, 2);
  });
});

describe("selectCriteria", () => {
  it("picks unticked boxes and ticked ones with an open gap", () => {
    const open = openGapsByHash(findGapComments([gap(1, two)], BOT));
    assert.deepEqual(
      selectCriteria([one, two, three], open).map((c) => c.id),
      ["AC1", "AC2"],
    );
  });

  it("skips ticked boxes whose gap is closed", () => {
    const [g] = findGapComments([gap(1, two)], BOT);
    const closed = findGapComments([{ id: 1, login: BOT, body: renderMetGap(g, "x") }], BOT);
    assert.deepEqual(
      selectCriteria([one, two, three], openGapsByHash(closed)).map((c) => c.id),
      ["AC1"],
    );
  });
});

describe("isVerified", () => {
  const ticked = parseAcceptanceCriteria("## Done when\n- [x] A\n- [x] B\n");

  it("is true when every box is ticked and no gap is open", () => {
    assert.equal(isVerified(ticked, new Map()), true);
  });

  it("is false with an unticked box, an open gap, or no criteria", () => {
    assert.equal(isVerified([one, two], new Map()), false);
    assert.equal(isVerified(ticked, openGapsByHash(findGapComments([gap(1, one)], BOT))), false);
    assert.equal(isVerified([], new Map()), false);
  });
});
