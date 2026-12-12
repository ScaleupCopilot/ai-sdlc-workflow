// Run: npx tsx --test .sandcastle/agents-workflow/shared/*.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAcceptanceCriteria } from "./acceptance-criteria";
import {
  criterionHash,
  fallbackHash,
  findGapComments,
  findLedgerComment,
  isVerified,
  ledgerMarker,
  openFallbackGaps,
  openGapsByHash,
  renderChecklist,
  oneLine,
  CHECKLIST_OVERVIEW_MAX,
  renderMetGap,
  renderOpenGap,
  renderOrphanedGap,
  renderSupersededGap,
  selectCriteria,
} from "./verify-comments";

const FIX = {
  missing: "Nothing implements it.",
  where: "api/export.py `export_cohort`",
  change: "Include archived rows in the query.",
  confirm: "Add a test in tests/test_export.py that exports a cohort with an archived row.",
};

const BOT = "ai-sdlc-workflow[bot]";
const BODY = "## Acceptance criteria\n- [ ] One\n- [x] Two\n- [x] Three\n";
const [one, two, three] = parseAcceptanceCriteria(BODY);

const gap = (id: number, criterion: typeof one, login = BOT) => ({
  id,
  login,
  body: renderOpenGap(
    { id: criterion.id, text: criterion.text, hash: criterionHash(criterion.key) },
    FIX,
    "abc1234",
    "5",
  ),
});

describe("findGapComments", () => {
  it("reads App-authored gap comments and their state", () => {
    const comments = [
      gap(1, one),
      { id: 2, login: BOT, body: "unrelated" },
      { id: 3, login: BOT, body: ledgerMarker("7") },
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

describe("renderOpenGap", () => {
  it("carries everything the fix agent needs", () => {
    const body = gap(1, one).body;
    for (const part of ["> One", FIX.missing, FIX.where, FIX.change, FIX.confirm, "#5"]) {
      assert.ok(body.includes(part), `missing ${part}`);
    }
  });
});

describe("fallback gaps", () => {
  const fallbackGap = (id: number) => ({
    id,
    login: BOT,
    body: renderOpenGap(
      { id: "C1", text: "Inferred", hash: fallbackHash("C1", "Inferred"), fallback: true },
      FIX,
      "abc1234",
      "5",
    ),
  });

  it("are kept out of the checkbox gaps and listed separately", () => {
    const gaps = findGapComments([fallbackGap(1), gap(2, one)], BOT);
    assert.deepEqual([...openGapsByHash(gaps).values()].map((g) => g.id), [2]);
    assert.deepEqual(openFallbackGaps(gaps).map((g) => g.id), [1]);
  });

  it("are closed once superseded", () => {
    const [open] = findGapComments([fallbackGap(1)], BOT);
    const superseded = findGapComments(
      [{ id: 1, login: BOT, body: renderSupersededGap(open) }],
      BOT,
    );
    assert.equal(superseded[0].state, "superseded");
    assert.deepEqual(openFallbackGaps(superseded), []);
  });
});

describe("renderChecklist", () => {
  it("lists every criterion with its mark and overview", () => {
    const text = renderChecklist("**Criteria**", [
      { id: "AC1", overview: "One", mark: "pending" },
      { id: "AC2", overview: "Export drops archived rows.", mark: "fail" },
    ]);
    assert.match(text, /^- ⏳ \*\*AC1\*\* One$/m);
    assert.match(text, /^- ❌ \*\*AC2\*\* Export drops archived rows\.$/m);
  });

  it("keeps each criterion on one short line", () => {
    const long = `The diff does _not_ pre-select\n\na campaign. ${"word ".repeat(80)}`;
    const text = renderChecklist("**Criteria**", [{ id: "AC1", overview: long, mark: "uncertain" }]);
    const line = text.split("\n").find((l) => l.includes("AC1")) ?? "";
    assert.ok(!line.includes("_"));
    assert.ok(line.endsWith("…"));
    assert.ok(oneLine(long).length <= CHECKLIST_OVERVIEW_MAX);
    assert.equal(text.split("\n").filter((l) => l.startsWith("- ")).length, 1);
  });
});

describe("findLedgerComment", () => {
  it("finds only the App's ledger for this PR", () => {
    const comments = [
      { id: 1, login: "someone", body: ledgerMarker("7") },
      { id: 2, login: BOT, body: `${ledgerMarker("8")}\nother PR` },
      { id: 3, login: BOT, body: `${ledgerMarker("7")}\nledger` },
    ];
    assert.equal(findLedgerComment(comments, BOT, "7")?.id, 3);
    assert.equal(findLedgerComment(comments, BOT, "9"), undefined);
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
