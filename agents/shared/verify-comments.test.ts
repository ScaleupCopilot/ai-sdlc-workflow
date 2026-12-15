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
  mergeLedgerRows,
  parseLedgerRows,
  pickGapFile,
  renderLedger,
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

describe("ledger rows", () => {
  const crit = (id: string, text: string, checked = false) => ({ id, text, key: `${text}#0`, checked });

  it("keeps every criterion and replaces only the rows checked this run", () => {
    const first = mergeLedgerRows(
      [crit("AC1", "one"), crit("AC2", "two"), crit("AC3", "three")],
      new Map([
        ["one#0", { status: "pass" as const, evidence: "Done in a.ts." }],
        ["two#0", { status: "fail" as const, evidence: "Missing in b.ts." }],
        ["three#0", { status: "uncertain" as const, evidence: "Needs a decision." }],
      ]),
      [],
      "aaaaaaa",
    );
    const body = renderLedger({ prNumber: "7", intro: ["intro"], rows: first, footer: [] });
    const saved = parseLedgerRows(body);
    assert.equal(saved.length, 3);

    // Second run: AC1 is ticked and skipped; only AC2 is re-checked.
    const second = mergeLedgerRows(
      [crit("AC1", "one", true), crit("AC2", "two"), crit("AC3", "three")],
      new Map([["two#0", { status: "pass" as const, evidence: "Fixed in b.ts." }]]),
      saved,
      "bbbbbbb",
    );
    assert.deepEqual(
      second.map((r) => [r.id, r.status, r.sha]),
      [
        ["AC1", "pass", "aaaaaaa"],
        ["AC2", "pass", "bbbbbbb"],
        ["AC3", "uncertain", "aaaaaaa"],
      ],
    );
    const table = renderLedger({ prNumber: "7", intro: [], rows: second, footer: [] });
    assert.equal(table.split("\n").filter((l) => /^\| AC\d/.test(l)).length, 3);
    assert.match(table, /\*\*Overall:\*\* 2 passed · 0 failed · 1 uncertain\./);
  });

  it("gives a reworded criterion a fresh row and drops the old one", () => {
    const saved = [{ key: "old#0", id: "AC1", text: "old", status: "fail" as const, evidence: "x", sha: "aaaaaaa" }];
    const rows = mergeLedgerRows([crit("AC1", "new")], new Map(), saved, "bbbbbbb");
    assert.deepEqual(rows.map((r) => [r.text, r.status]), [["new", "pending"]]);
  });

  it("fills criteria with no earlier row from their checkbox", () => {
    const rows = mergeLedgerRows([crit("AC1", "one", true), crit("AC2", "two")], new Map(), [], "bbbbbbb");
    assert.deepEqual(rows.map((r) => r.status), ["pass", "pending"]);
  });

  it("reads no rows from a comment without them or with a broken marker", () => {
    assert.deepEqual(parseLedgerRows("## old ledger"), []);
    assert.deepEqual(parseLedgerRows("<!-- agent-verify:rows:!!! -->"), []);
  });

  it("keeps the saved rows safe when evidence contains a comment terminator", () => {
    const rows = [{ key: "k", id: "AC1", text: "t", status: "pass" as const, evidence: "a --> b | c", sha: "a" }];
    const body = renderLedger({ prNumber: "7", intro: [], rows, footer: [] });
    assert.equal(parseLedgerRows(body)[0].evidence, "a --> b | c");
  });
});

describe("gap threads", () => {
  it("keeps the thread id and resolved state of a gap in a review thread", () => {
    const body = renderOpenGap({ id: "AC1", text: "one", hash: criterionHash("one#0") }, FIX, "abc1234", "5");
    const [gap] = findGapComments([{ id: 9, login: BOT, body, threadId: "T_1", resolved: true }], BOT);
    assert.equal(gap.threadId, "T_1");
    assert.equal(gap.resolved, true);
    assert.equal(gap.state, "open");
  });

  it("treats a top-level gap comment as legacy (no thread)", () => {
    const body = renderOpenGap({ id: "AC1", text: "one", hash: criterionHash("one#0") }, FIX, "abc1234", "5");
    const [gap] = findGapComments([{ id: 9, login: BOT, body }], BOT);
    assert.equal(gap.threadId, undefined);
  });

  it("tells the fix agent to resolve the thread", () => {
    const body = renderOpenGap({ id: "AC1", text: "one", hash: criterionHash("one#0") }, FIX, "abc1234", "5");
    assert.match(body, /resolve this thread/);
  });

  it("attaches to the agent's file when the diff has it, else the first changed file", () => {
    const changed = ["web/src/a.tsx", "web/src/b.tsx"];
    assert.equal(pickGapFile("web/src/b.tsx", changed), "web/src/b.tsx");
    assert.equal(pickGapFile("./web/src/b.tsx", changed), "web/src/b.tsx");
    assert.equal(pickGapFile("api/missing.py", changed), "web/src/a.tsx");
    assert.equal(pickGapFile(undefined, changed), "web/src/a.tsx");
    assert.equal(pickGapFile("web/src/a.tsx", []), undefined);
  });
});
