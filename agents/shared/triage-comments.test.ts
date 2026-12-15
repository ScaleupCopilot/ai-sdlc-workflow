// Run: npx tsx --test .sandcastle/agents-workflow/shared/*.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDuplicateComment,
  normalizeLabels,
  TRIAGE_MARKER_LABEL,
} from "./triage-comments";

describe("normalizeLabels", () => {
  it("trims, lower-cases and de-dupes", () => {
    assert.deepEqual(normalizeLabels([" Bug ", "bug", "Feature"]), [
      "bug",
      "feature",
    ]);
  });

  it("drops empties and non-strings", () => {
    assert.deepEqual(
      normalizeLabels(["bug", "", "   ", null as unknown as string, "docs"]),
      ["bug", "docs"],
    );
  });

  it("drops agent:* trigger labels and the triage marker", () => {
    assert.deepEqual(
      normalizeLabels([
        "agent:implement",
        "agent:explore",
        TRIAGE_MARKER_LABEL,
        "bug",
      ]),
      ["bug"],
    );
  });

  it("drops names GitHub would reject (comma, newline, over 50 chars)", () => {
    assert.deepEqual(
      normalizeLabels([
        "bug",
        "needs-design, review",
        "has\nnewline",
        "a".repeat(51),
        "docs",
      ]),
      ["bug", "docs"],
    );
  });

  it("caps the number of labels", () => {
    const many = ["a", "b", "c", "d", "e", "f", "g", "h"];
    assert.equal(normalizeLabels(many).length, 5);
    assert.deepEqual(normalizeLabels(many), ["a", "b", "c", "d", "e"]);
  });

  it("returns an empty array for no usable labels", () => {
    assert.deepEqual(normalizeLabels(["agent:review", ""]), []);
  });
});

describe("buildDuplicateComment", () => {
  it("names the duplicate and includes the rationale", () => {
    const body = buildDuplicateComment(42, "Both ask for CSV export of cohorts.");
    assert.match(body, /#42/);
    assert.match(body, /Both ask for CSV export of cohorts\./);
    // It must read as a suggestion a human decides on, not an auto-close.
    assert.match(body, /possible duplicate/i);
  });

  it("is a non-empty single comment body", () => {
    const body = buildDuplicateComment(7, "Same root cause.");
    assert.ok(body.trim().length > 0);
  });
});
