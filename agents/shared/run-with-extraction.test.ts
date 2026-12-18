// Run: npx tsx --test agents/shared/run-with-extraction.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as sandcastle from "@ai-hero/sandcastle";
import type { AgentProvider, SandboxProvider } from "@ai-hero/sandcastle";
import { runWithExtraction } from "./run-with-extraction";

const NOT_RESUMABLE =
  /"fake" .*resume the produce session.*does not support.*harness: claude/s;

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

function extract(agent: AgentProvider) {
  return runWithExtraction({
    agent,
    sandbox,
    prompt: "produce",
    extractionPrompt: "extract",
    output,
  });
}

describe("runWithExtraction", () => {
  it("rejects a provider with no session storage before running anything", async () => {
    await assert.rejects(extract(fakeProvider({})), NOT_RESUMABLE);
  });

  it("rejects a provider that does not capture sessions, even with storage", async () => {
    await assert.rejects(
      extract(
        fakeProvider({
          captureSessions: false,
          sessionStorage: {} as AgentProvider["sessionStorage"],
        }),
      ),
      NOT_RESUMABLE,
    );
  });

  it("lets the real Claude Code provider past the guard", async () => {
    // The empty sandbox makes the produce run itself fail; what matters is that the
    // failure is not the guard's, so every existing claude consumer still runs.
    const claude = sandcastle.claudeCode("claude-opus-4-8", {
      env: { CLAUDE_CODE_OAUTH_TOKEN: "x" },
    });
    await assert.rejects(extract(claude), (error: Error) => !/harness: claude/.test(error.message));
  });

  it("rejects the real opencode provider by name", async () => {
    await assert.rejects(
      extract(sandcastle.opencode("opencode/x")),
      /"opencode" .*harness: claude/s,
    );
  });
});
