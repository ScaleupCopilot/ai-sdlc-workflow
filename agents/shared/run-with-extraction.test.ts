// Run: npx tsx --test agents/shared/run-with-extraction.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { run } from "@ai-hero/sandcastle";
import { FAILURE_FILE_NAME, throwIfAgentStopped } from "./common";
import { makeRunWithExtraction } from "./run-with-extraction";

let previous: string | undefined;
let out: string;

beforeEach(() => {
  previous = process.env.OUTPUT_DIR;
  out = fs.mkdtempSync(path.join(os.tmpdir(), "run-with-extraction-"));
  process.env.OUTPUT_DIR = out;
});

afterEach(() => {
  if (previous === undefined) delete process.env.OUTPUT_DIR;
  else process.env.OUTPUT_DIR = previous;
});

/** A stand-in for sandcastle's run: records each call, and the produce call can act like the agent. */
const fakeRun = (onProduce: () => void = () => {}) => {
  const calls: Record<string, unknown>[] = [];
  const runAgent = (async (options: Record<string, unknown>) => {
    calls.push(options);
    if (calls.length === 1) {
      onProduce();
      return { iterations: [{ sessionId: "session-1" }], commits: [] };
    }
    return { iterations: [], commits: [], output: { summary: "extracted" } };
  }) as unknown as typeof run;
  return { calls, runAgent };
};

const options = {
  output: {} as never,
  extractionPrompt: "extract",
  promptFile: "prompt.md",
} as never;

describe("runWithExtraction", () => {
  it("fails before extraction when the agent wrote the failure file", async () => {
    const { calls, runAgent } = fakeRun(() =>
      fs.writeFileSync(path.join(out, FAILURE_FILE_NAME), "The ce-code-review skill did not load.\n"),
    );
    await assert.rejects(makeRunWithExtraction(runAgent)(options), /ce-code-review skill did not load/);
    assert.equal(calls.length, 1, "extraction ran after the agent stopped");
  });

  it("extracts when the agent wrote no failure file", async () => {
    const { calls, runAgent } = fakeRun();
    const result = await makeRunWithExtraction(runAgent)(options);
    assert.equal(calls.length, 2);
    assert.deepEqual(result.output, { summary: "extracted" });
  });
});

describe("throwIfAgentStopped", () => {
  it("throws the reason the agent wrote", () => {
    fs.writeFileSync(path.join(out, FAILURE_FILE_NAME), "The ce-work skill did not load.");
    assert.throws(() => throwIfAgentStopped(), /ce-work skill did not load/);
  });

  it("does nothing when the file is missing or blank", () => {
    assert.doesNotThrow(() => throwIfAgentStopped());
    fs.writeFileSync(path.join(out, FAILURE_FILE_NAME), "  \n");
    assert.doesNotThrow(() => throwIfAgentStopped());
  });
});
