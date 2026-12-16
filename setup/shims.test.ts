// Run: npx tsx --test setup/shims.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { AGENTS, CENTRAL_REPO, agentByName } from "./manifest.mjs";
import { centralRefs, classifyShim, isValidRef, refForVersion, renderShim, rewriteRef } from "./shims.mjs";

const review = agentByName("review")!;

describe("renderShim", () => {
  for (const agent of AGENTS) {
    it(`renders ${agent.shim} calling the central workflow at the ref`, () => {
      const text = renderShim(agent, "v1");
      const doc = parse(text) as { jobs: Record<string, { uses?: string }> };
      const uses = Object.values(doc.jobs).map((job) => job.uses);
      assert.deepEqual(uses, [`${CENTRAL_REPO}/.github/workflows/${agent.workflow}@v1`]);
      assert.doesNotMatch(text, /\{\{REF\}\}/);
    });
  }

  it("refuses a ref that could change the YAML around it", () => {
    assert.throws(() => renderShim(review, "v1\nname: evil"), /not a valid git ref/);
    assert.throws(() => renderShim(review, "v1 # x"), /not a valid git ref/);
  });
});

describe("classifyShim", () => {
  it("knows a freshly rendered shim as managed, with its agent", () => {
    assert.deepEqual(classifyShim(renderShim(review, "v1")), { state: "managed", agent: "review" });
  });

  it("knows a one-character change as edited", () => {
    const text = renderShim(review, "v1").replace("cancel-in-progress: false", "cancel-in-progress: true");
    assert.deepEqual(classifyShim(text), { state: "edited", agent: "review" });
  });

  it("knows a file without the marker as unmanaged", () => {
    const text = renderShim(review, "v1").split("\n").slice(1).join("\n");
    assert.deepEqual(classifyShim(text), { state: "unmanaged" });
    assert.deepEqual(classifyShim(""), { state: "unmanaged" });
  });
});

describe("rewriteRef", () => {
  const edited = `name: Mine
jobs:
  review:
    # pinned for now
    uses: ScaleupCopilot/ai-sdlc-workflow/.github/workflows/review.yaml@v1 # keep
    with:
      app-client-id: x
  other:
    uses: someone/else/.github/workflows/review.yaml@v1
`;

  it("changes only central uses: lines, keeping trailing comments", () => {
    const result = rewriteRef(edited, "v1.1");
    assert.equal(result.found, true);
    assert.equal(result.changed, true);
    assert.equal(
      result.text,
      edited.replace("review.yaml@v1 # keep", "review.yaml@v1.1 # keep"),
    );
  });

  it("changes a SHA pin too", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const text = edited.replace("review.yaml@v1 #", `review.yaml@${sha} #`);
    assert.deepEqual(centralRefs(rewriteRef(text, "v2").text), ["v2"]);
  });

  it("reports unchanged when the ref is already right", () => {
    assert.deepEqual(rewriteRef(edited, "v1"), { text: edited, found: true, changed: false });
  });

  it("reports when there is no central uses: line", () => {
    const local = "jobs:\n  a:\n    uses: ./.github/workflows/review.yaml\n";
    assert.deepEqual(rewriteRef(local, "v1"), { text: local, found: false, changed: false });
  });
});

describe("refForVersion and isValidRef", () => {
  it("gives the major or major.minor tag", () => {
    assert.equal(refForVersion("1.1.0", "major"), "v1");
    assert.equal(refForVersion("1.1.0", "minor"), "v1.1");
    assert.equal(refForVersion("2.0.3-rc.1", "minor"), "v2.0");
    assert.throws(() => refForVersion("1.1", "major"), /not a semver/);
  });

  it("accepts tags, branches and SHAs, and rejects the rest", () => {
    for (const ref of ["v1", "v1.1", "main", "feat/x", "0123456789abcdef0123456789abcdef01234567"]) {
      assert.equal(isValidRef(ref), true, ref);
    }
    for (const ref of ["", "-x", "a..b", "a b", "a:b", "x/", "x.lock", "v1\n"]) {
      assert.equal(isValidRef(ref), false, JSON.stringify(ref));
    }
  });
});
