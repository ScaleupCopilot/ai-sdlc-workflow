// Run: npx tsx --test agents/shared/run-with-extraction.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as sandcastle from "@ai-hero/sandcastle";
import type {
  AgentProvider,
  RunOptions,
  RunResult,
  SandboxProvider,
} from "@ai-hero/sandcastle";
import { runWithExtraction } from "./run-with-extraction";

function fakeProvider(overrides: Partial<AgentProvider>): AgentProvider {
  return {
    name: "fake",
    env: {},
    captureSessions: false,
    buildPrintCommand() {
      throw new Error("buildPrintCommand must not be called");
    },
    parseStreamLine: () => [],
    ...overrides,
  } as AgentProvider;
}

const resumableProvider = () =>
  fakeProvider({
    captureSessions: true,
    sessionStorage: {} as AgentProvider["sessionStorage"],
  });

const sandbox = {} as SandboxProvider;
const output = sandcastle.Output.object({
  tag: "answer",
  schema: {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value: unknown) => ({ value }),
    },
  },
});

/** A recording fake `run`: returns queued results in order and remembers each call's options. */
function recordingRun(results: Partial<RunResult>[]) {
  const calls: RunOptions[] = [];
  let index = 0;
  const run = ((options: RunOptions) => {
    calls.push(options);
    const result = results[Math.min(index, results.length - 1)];
    index += 1;
    return Promise.resolve({
      stdout: "",
      iterations: [],
      ...result,
    } as RunResult);
  }) as typeof sandcastle.run;
  return { run, calls };
}

function extract(
  agent: AgentProvider,
  deps?: { run?: typeof sandcastle.run },
  overrides?: Partial<Parameters<typeof runWithExtraction>[0]>,
) {
  return runWithExtraction(
    {
      agent,
      sandbox,
      prompt: "produce",
      extractionPrompt: "extract",
      output,
      ...overrides,
    },
    deps,
  );
}

describe("runWithExtraction — single-run path (non-resumable harness)", () => {
  it("runs a non-resumable provider instead of refusing it, making exactly one run", async () => {
    const { run, calls } = recordingRun([
      { stdout: `<answer>{"ok": true}</answer>` },
    ]);
    const result = await extract(fakeProvider({}), { run });

    assert.equal(calls.length, 1);
    assert.deepEqual(result.output, { ok: true });
  });

  it("runs a non-resumable provider that has storage but does not capture sessions", async () => {
    const { run, calls } = recordingRun([
      { stdout: `<answer>{"ok": true}</answer>` },
    ]);
    await extract(
      fakeProvider({
        captureSessions: false,
        sessionStorage: {} as AgentProvider["sessionStorage"],
      }),
      { run },
    );
    assert.equal(calls.length, 1);
  });

  it("passes no output definition and a closing-tag completion signal on the single run", async () => {
    const { run, calls } = recordingRun([
      { stdout: `<answer>{"ok": true}</answer>` },
    ]);
    await extract(fakeProvider({}), { run });

    assert.equal((calls[0] as { output?: unknown }).output, undefined);
    assert.equal(calls[0].completionSignal, "</answer>");
  });

  it("throws instead of silently dropping promptArgs on the inline-prompt branch", async () => {
    const { run, calls } = recordingRun([
      { stdout: `<answer>{"ok": true}</answer>` },
    ]);
    await assert.rejects(
      extract(fakeProvider({}), { run }, { promptArgs: { KEY: "value" } }),
      /inline prompt with promptArgs/,
    );
    // It fails before reaching the agent rather than running with unsubstituted {{KEY}}.
    assert.equal(calls.length, 0);
  });

  it("repairs a messy payload (fence, trailing comma, literal newline) before the schema sees it", async () => {
    const { run } = recordingRun([
      {
        stdout:
          "noise\n<answer>\n```json\n{\"summary\": \"a\nb\", \"items\": [1,],}\n```\n</answer>\ndone",
      },
    ]);
    const result = await extract(fakeProvider({}), { run });
    assert.deepEqual(result.output, { summary: "a\nb", items: [1] });
  });

  it("appends the extraction instructions to the resolved promptFile and forwards promptArgs", async () => {
    const promptFile = path.join(
      os.tmpdir(),
      `rwe-prompt-${process.pid}-${Date.now()}.md`,
    );
    fs.writeFileSync(promptFile, "CONSUMER OVERRIDE PROMPT");

    let combinedPromptFile: string | undefined;
    let combinedContent = "";
    const run = ((options: RunOptions) => {
      combinedPromptFile = options.promptFile;
      combinedContent = fs.readFileSync(options.promptFile!, "utf8");
      return Promise.resolve({
        stdout: `<answer>{"ok": true}</answer>`,
        iterations: [],
        promptArgs: options.promptArgs,
      } as unknown as RunResult);
    }) as typeof sandcastle.run;

    const calls: RunOptions[] = [];
    const recordingWrapper = ((options: RunOptions) => {
      calls.push(options);
      return run(options);
    }) as typeof sandcastle.run;

    try {
      await extract(fakeProvider({}), { run: recordingWrapper }, {
        promptFile,
        promptArgs: { KEY: "value" },
        prompt: undefined,
      });
    } finally {
      fs.rmSync(promptFile, { force: true });
    }

    // A promptFile (not an inline prompt) is passed, so sandcastle runs {{KEY}} substitution.
    assert.ok(combinedPromptFile);
    assert.equal(calls[0].prompt, undefined);
    assert.deepEqual(calls[0].promptArgs, { KEY: "value" });
    // The override comes first; the central extraction text is always appended and never dropped.
    assert.match(combinedContent, /^CONSUMER OVERRIDE PROMPT/);
    assert.match(combinedContent, /extract$/);
  });

  describe("unparseable transcript", () => {
    let dir: string;
    let prev: string | undefined;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "rwe-out-"));
      prev = process.env.OUTPUT_DIR;
      process.env.OUTPUT_DIR = dir;
    });
    afterEach(() => {
      if (prev === undefined) delete process.env.OUTPUT_DIR;
      else process.env.OUTPUT_DIR = prev;
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it("saves the raw transcript to the output dir and rejects", async () => {
      const transcript = "the agent rambled and never emitted a tag";
      const { run } = recordingRun([{ stdout: transcript }]);

      await assert.rejects(extract(fakeProvider({}), { run }));
      assert.equal(
        fs.readFileSync(path.join(dir, "extraction_raw.txt"), "utf8"),
        transcript,
      );
    });
  });
});

describe("runWithExtraction — two-run path (resumable harness)", () => {
  it("runs produce then a resumed extraction with the output definition", async () => {
    const { run, calls } = recordingRun([
      { stdout: "produced", iterations: [{ sessionId: "s1" }] as RunResult["iterations"] },
      { stdout: "extracted", output: { ok: true } } as Partial<RunResult>,
    ]);

    const result = await extract(resumableProvider(), { run });

    assert.equal(calls.length, 2);
    assert.equal(calls[0].resumeSession, undefined);
    assert.equal(calls[1].resumeSession, "s1");
    assert.ok((calls[1] as { output?: unknown }).output);
    assert.deepEqual(result.output, { ok: true });
  });

  it("lets the real Claude Code provider past the guard onto the produce run", async () => {
    // The empty sandbox makes the produce run itself fail; what matters is that the
    // failure is not a refusal, so every existing claude consumer still runs.
    const claude = sandcastle.claudeCode("claude-opus-4-8", {
      env: { CLAUDE_CODE_OAUTH_TOKEN: "x" },
    });
    await assert.rejects(
      extract(claude),
      (error: Error) => !/does not support/.test(error.message),
    );
  });

  it("no longer refuses the real opencode provider; it takes the single-run path", async () => {
    // opencode cannot resume, so it reaches a produce run (which the empty sandbox fails)
    // rather than being refused up front.
    await assert.rejects(
      extract(sandcastle.opencode("opencode/x")),
      (error: Error) => !/does not support|harness: claude/.test(error.message),
    );
  });
});

// An agent that cannot load a required skill writes skill-unavailable.txt to OUTPUT_DIR
// and stops. The run fails with its reason before any extraction or parsing.
describe("runWithExtraction — a required skill did not load", () => {
  let dir: string;
  let prev: string | undefined;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rwe-skill-"));
    prev = process.env.OUTPUT_DIR;
    process.env.OUTPUT_DIR = dir;
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.OUTPUT_DIR;
    else process.env.OUTPUT_DIR = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** A fake run that, like a stopped agent, writes skill-unavailable.txt during the produce run. */
  const stoppingRun = (stdout: string, iterations: RunResult["iterations"] = []) => {
    const calls: RunOptions[] = [];
    const run = ((options: RunOptions) => {
      calls.push(options);
      if (calls.length === 1) {
        fs.writeFileSync(path.join(dir, "skill-unavailable.txt"), "compound-engineering:ce-plan: Unknown skill\n");
      }
      return Promise.resolve({ stdout, iterations } as RunResult);
    }) as typeof sandcastle.run;
    return { run, calls };
  };

  it("two-run path: throws naming the skill and never starts the extraction run", async () => {
    const { run, calls } = stoppingRun("stopped", [{ sessionId: "s1" }] as RunResult["iterations"]);
    await assert.rejects(extract(resumableProvider(), { run }), /required skill did not load: compound-engineering:ce-plan: Unknown skill/);
    assert.equal(calls.length, 1);
  });

  it("single-run path: throws naming the skill even when the transcript holds a valid block", async () => {
    const { run } = stoppingRun(`<answer>{"ok": true}</answer>`);
    await assert.rejects(extract(fakeProvider({}), { run }), /required skill did not load: compound-engineering:ce-plan/);
    // The failure is the skill, not a parse failure, so no raw transcript is saved.
    assert.ok(!fs.existsSync(path.join(dir, "extraction_raw.txt")));
  });

  it("runs as before when the agent wrote no skill-unavailable.txt", async () => {
    const { run } = recordingRun([{ stdout: `<answer>{"ok": true}</answer>` }]);
    assert.deepEqual((await extract(fakeProvider({}), { run })).output, { ok: true });
  });

  it("removes a skill-unavailable.txt left by an earlier run before the produce run starts", async () => {
    const stale = path.join(dir, "skill-unavailable.txt");
    for (const provider of [fakeProvider({}), resumableProvider()]) {
      fs.writeFileSync(stale, "stale: from an earlier run\n");
      const { run } = recordingRun([
        { stdout: `<answer>{"ok": true}</answer>`, iterations: [{ sessionId: "s1" }] as RunResult["iterations"] },
        { output: { ok: true } } as Partial<RunResult>,
      ]);
      assert.deepEqual((await extract(provider, { run })).output, { ok: true }, provider.captureSessions ? "two-run" : "single-run");
      assert.ok(!fs.existsSync(stale));
    }
  });
});
