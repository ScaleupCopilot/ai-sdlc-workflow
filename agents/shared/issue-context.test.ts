// Run: npx tsx --test agents/shared/issue-context.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { formatIssueContext, readIssueContext, type IssueData } from "./issue-context";

const ISSUE: IssueData = {
  title: "Export drops archived rows",
  state: "OPEN",
  author: { login: "alice" },
  labels: [{ name: "bug" }, { name: "agent:plan" }],
  body: "## Problem\n\nArchived rows are missing.\n",
  comments: [
    { author: { login: "bob" }, createdAt: "2026-12-30T10:00:00Z", body: "Repro attached." },
    { author: null, createdAt: "2026-12-30T11:00:00Z", body: "Same here." },
  ],
};

describe("formatIssueContext", () => {
  it("includes the title, labels, body and every comment", () => {
    const text = formatIssueContext("42", ISSUE);
    assert.match(text, /^title:\tExport drops archived rows$/m);
    assert.match(text, /^number:\t42$/m);
    assert.match(text, /^labels:\tbug, agent:plan$/m);
    assert.match(text, /Archived rows are missing\./);
    assert.match(text, /comment by bob at 2026-12-30T10:00:00Z:\n\nRepro attached\./);
    assert.match(text, /comment by ghost at 2026-12-30T11:00:00Z:\n\nSame here\./);
  });

  it("marks an empty body instead of leaving it blank", () => {
    assert.match(formatIssueContext("1", { ...ISSUE, body: "  ", comments: [] }), /\(empty body\)/);
  });
});

describe("readIssueContext", () => {
  const withOutputDir = (files: Record<string, string>, run: () => void): void => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "issue-context-"));
    const previous = process.env.OUTPUT_DIR;
    process.env.OUTPUT_DIR = dir;
    try {
      for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), value);
      run();
    } finally {
      if (previous === undefined) delete process.env.OUTPUT_DIR;
      else process.env.OUTPUT_DIR = previous;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it("returns the context the prepare job wrote", () => {
    withOutputDir({ "issue_context.txt": "title:\tX\n--\nbody\n" }, () => {
      assert.equal(readIssueContext("7"), "title:\tX\n--\nbody");
    });
  });

  it("throws when the file is missing", () => {
    withOutputDir({}, () => assert.throws(() => readIssueContext("7"), /issue #7's body was not fetched/));
  });

  it("throws when the file is empty", () => {
    withOutputDir({ "issue_context.txt": "\n  \n" }, () => assert.throws(() => readIssueContext("7"), /missing or empty/));
  });
});
