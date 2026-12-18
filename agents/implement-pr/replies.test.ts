// Run: npx tsx --test agents/implement-pr/replies.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { implementPrOutputSchema } from "../shared/review-output";
import { finalizeReplies } from "./replies";

const A = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const B = "b1b2c3d4e5f60718293a4b5c6d7e8f9012345678";

const fixed = (commit?: string) => ({
  commentId: "C_1",
  body: "Renamed the helper.",
  resolved: true,
  threadId: "T_1",
  outcome: "fixed" as const,
  commit,
});

describe("finalizeReplies", () => {
  it("resolves a fix whose commit was pushed and links the full SHA", () => {
    const [reply] = finalizeReplies([fixed("a1b2c3d")], [A, B]);
    assert.equal(reply.resolved, true);
    assert.equal(reply.body, `Renamed the helper.\n\nFixed in ${A}.`);
    assert.equal(reply.threadId, "T_1");
  });

  it("leaves a fix open when the run pushed nothing", () => {
    const [reply] = finalizeReplies([fixed("a1b2c3d")], []);
    assert.equal(reply.resolved, false);
    assert.match(reply.body, /Left open: this run pushed no commits/);
  });

  it("leaves a fix open when its commit is not one the run pushed", () => {
    const [reply] = finalizeReplies([fixed("deadbeef")], [A]);
    assert.equal(reply.resolved, false);
    assert.match(reply.body, /commit `deadbeef` is not one this run pushed/);
  });

  it("leaves a fix open when the reply names no commit", () => {
    const [reply] = finalizeReplies([fixed(undefined)], [A]);
    assert.equal(reply.resolved, false);
    assert.match(reply.body, /names no commit/);
  });

  it("leaves a fix open when its short SHA matches more than one pushed commit", () => {
    const twin = A.slice(0, 7) + "f".repeat(33);
    const [reply] = finalizeReplies([fixed(A.slice(0, 7))], [A, twin]);
    assert.equal(reply.resolved, false);
  });

  it("resolves declined replies and keeps open ones open, bodies unchanged", () => {
    const replies = finalizeReplies(
      [
        { commentId: "C_2", body: "Out of scope.", resolved: true, outcome: "declined" },
        { commentId: "C_3", body: "Which name do you prefer?", resolved: true, outcome: "open" },
      ],
      [A],
    );
    assert.deepEqual(
      replies.map((r) => [r.body, r.resolved]),
      [
        ["Out of scope.", true],
        ["Which name do you prefer?", false],
      ],
    );
  });
});

describe("implementPrOutputSchema thread replies", () => {
  const parse = (reply: unknown) =>
    implementPrOutputSchema["~standard"].validate({ threadReplies: [reply] }) as {
      value?: { threadReplies: { resolved: boolean; commit?: string }[] };
      issues?: { message: string }[];
    };

  it("requires a commit SHA on a fixed reply", () => {
    assert.match(parse({ commentId: "C_1", body: "x", outcome: "fixed" }).issues?.[0].message ?? "", /commit/);
    assert.match(
      parse({ commentId: "C_1", body: "x", outcome: "fixed", commit: "HEAD" }).issues?.[0].message ?? "",
      /commit SHA/,
    );
    assert.equal(parse({ commentId: "C_1", body: "x", outcome: "fixed", commit: "a1b2c3d" }).value?.threadReplies[0].commit, "a1b2c3d");
  });

  it("requires an outcome and derives resolved from it", () => {
    assert.match(parse({ commentId: "C_1", body: "x", resolved: true }).issues?.[0].message ?? "", /outcome/);
    assert.equal(parse({ commentId: "C_1", body: "x", resolved: true, outcome: "open" }).value?.threadReplies[0].resolved, false);
  });
});
