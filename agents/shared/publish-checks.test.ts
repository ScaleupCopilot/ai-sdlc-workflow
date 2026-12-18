// Run: npx tsx --test agents/shared/publish-checks.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { checkOutputs, fenceCheck } from "./publish-checks";

const outputs = (files: Record<string, string>): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "publish-checks-"));
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
};

const review = {
  commit_id: "abc",
  event: "COMMENT",
  body: "Looks fine.",
  comments: [{ path: "src/a.ts", line: 3, side: "RIGHT", body: "nit" }],
};

describe("checkOutputs", () => {
  it("accepts a valid review payload and replies", () => {
    const dir = outputs({
      "review_payload.json": JSON.stringify(review),
      "replies.json": JSON.stringify([{ commentId: "C_1", body: "Done", resolved: true }]),
    });
    assert.deepEqual(checkOutputs("review", dir), []);
  });

  it("rejects a review that approves or requests changes", () => {
    for (const event of ["APPROVE", "REQUEST_CHANGES"]) {
      const dir = outputs({ "review_payload.json": JSON.stringify({ ...review, event }) });
      assert.match(checkOutputs("review", dir).join("\n"), /event must be COMMENT/);
    }
  });

  it("rejects unexpected keys in the review payload", () => {
    const dir = outputs({ "review_payload.json": JSON.stringify({ ...review, merge: true }) });
    assert.match(checkOutputs("review", dir).join("\n"), /unexpected key `merge`/);
  });

  it("rejects an inline comment with a bad line", () => {
    const bad = { ...review, comments: [{ path: "a", line: 0, side: "RIGHT", body: "x" }] };
    const dir = outputs({ "review_payload.json": JSON.stringify(bad) });
    assert.match(checkOutputs("review", dir).join("\n"), /comments\[0\]\.line/);
  });

  it("rejects reply ids that are not plain node ids", () => {
    for (const commentId of ["@/etc/passwd", "a/b"]) {
      const dir = outputs({ "replies.json": JSON.stringify([{ commentId, body: "x" }]) });
      assert.match(checkOutputs("review", dir).join("\n"), /commentId is not a valid node id/);
    }
    const dir = outputs({ "replies.json": JSON.stringify([{ commentId: "C_1", body: "x", threadId: "@/etc/passwd" }]) });
    assert.match(checkOutputs("review", dir).join("\n"), /threadId is not a valid node id/);
  });

  it("rejects JSON that does not parse", () => {
    const dir = outputs({ "replies.json": "{ nope" });
    assert.match(checkOutputs("review", dir).join("\n"), /replies\.json is not valid JSON/);
  });

  it("checks implement-pr thread replies carry an outcome and a commit SHA", () => {
    const ok = { commentId: "C_1", body: "Fixed.", outcome: "fixed", commit: "a1b2c3d", threadId: "T_1" };
    assert.deepEqual(checkOutputs("implement-pr", outputs({ "implement_thread_replies.json": JSON.stringify([ok]) })), []);
    const bad = [{ ...ok, outcome: "done" }, { ...ok, commit: "$(whoami)" }];
    const problems = checkOutputs("implement-pr", outputs({ "implement_thread_replies.json": JSON.stringify(bad) })).join("\n");
    assert.match(problems, /outcome must be fixed or declined or open/);
    assert.match(problems, /commit must be a commit SHA/);
  });

  it("rejects a flag file with an unexpected value", () => {
    const dir = outputs({ "has_commits.txt": "maybe" });
    assert.match(checkOutputs("implement-pr", dir).join("\n"), /has_commits\.txt must be one of/);
  });

  it("rejects triage labels in the agent namespace", () => {
    const result = {
      reformatted: false,
      formattedBody: null,
      labels: ["bug", "agent:implement"],
      formatSummary: "ok",
      duplicateOf: null,
      dedupeRationale: "",
    };
    const dir = outputs({ "triage_result.json": JSON.stringify(result) });
    assert.match(checkOutputs("triage", dir).join("\n"), /labels\[1\] `agent:implement`/);
    const ok = outputs({ "triage_result.json": JSON.stringify({ ...result, labels: ["bug"] }) });
    assert.deepEqual(checkOutputs("triage", ok), []);
  });

  it("requires triage duplicateOf to be present, as null or an issue number", () => {
    const result = { reformatted: false, labels: ["bug"], formatSummary: "ok", dedupeRationale: "" };
    const missing = outputs({ "triage_result.json": JSON.stringify(result) });
    assert.match(checkOutputs("triage", missing).join("\n"), /duplicateOf is missing/);
    const none = outputs({ "triage_result.json": JSON.stringify({ ...result, duplicateOf: null }) });
    assert.deepEqual(checkOutputs("triage", none), []);
    const dup = outputs({ "triage_result.json": JSON.stringify({ ...result, duplicateOf: 12 }) });
    assert.deepEqual(checkOutputs("triage", dup), []);
  });

  it("rejects an oversized comment", () => {
    const dir = outputs({ "comment.md": "x".repeat(70_000) });
    assert.match(checkOutputs("plan", dir).join("\n"), /comment\.md is over/);
  });

  it("ignores files an agent does not publish", () => {
    const dir = outputs({ "pr_view.txt": "{ not json" });
    assert.deepEqual(checkOutputs("review", dir), []);
  });

  it("drops a usage file with non-numeric totals instead of failing", () => {
    const dir = outputs({ "usage.json": JSON.stringify({ totals: { totalTokens: "1 [link](x)" } }) });
    assert.deepEqual(checkOutputs("plan", dir), []);
    assert.equal(fs.existsSync(path.join(dir, "usage.json")), false);
    const good = outputs({ "usage.json": JSON.stringify({ totals: { totalTokens: 5, totalCost: 0.1 } }) });
    checkOutputs("plan", good);
    assert.equal(fs.existsSync(path.join(good, "usage.json")), true);
  });

  it("throws for an unknown agent", () => {
    assert.throws(() => checkOutputs("nope", outputs({})), /unknown agent/);
  });
});

describe("fenceCheck", () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@e", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@e" },
    }).trim();

  const repoWith = (files: Record<string, string>) => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), "fence-"));
    git(repo, "init", "-q", "-b", "main");
    fs.writeFileSync(path.join(repo, "README.md"), "x\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "base");
    const base = git(repo, "rev-parse", "HEAD");
    for (const [file, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      fs.writeFileSync(path.join(repo, file), content);
    }
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "agent");
    return { repo, base, head: git(repo, "rev-parse", "HEAD") };
  };

  it("passes changes under docs/feature-map/", () => {
    const { repo, base, head } = repoWith({ "docs/feature-map/home.md": "# Home\n" });
    assert.deepEqual(fenceCheck(repo, base, head), []);
  });

  it("reports changes outside docs/feature-map/", () => {
    const { repo, base, head } = repoWith({ ".github/workflows/x.yaml": "on: push\n" });
    assert.match(fenceCheck(repo, base, head).join("\n"), /\.github\/workflows\/x\.yaml is outside/);
  });
});
