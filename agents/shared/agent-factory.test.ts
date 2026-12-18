// Run: npx tsx --test agents/shared/agent-factory.test.ts
import assert from "node:assert/strict";
import { type TestContext, afterEach, beforeEach, describe, it } from "node:test";
import { agent } from "./common";

const SECRETS = ["CLAUDE_CODE_OAUTH_TOKEN", "OPENCODE_API_KEY"] as const;

describe("agent", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const name of SECRETS) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
  });

  afterEach(() => {
    for (const name of SECRETS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  /** `required()` exits the process on a missing secret; make that a throw the test can see. */
  const mockExit = (t: TestContext) =>
    t.mock.method(process, "exit", (code?: string | number | null) => {
      throw new Error(`process.exit(${code})`);
    });

  it("gives Claude Code on CLAUDE_CODE_OAUTH_TOKEN for harness claude", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    process.env.OPENCODE_API_KEY = "opencode-key";
    const provider = agent({ harness: "claude", model: "claude-sonnet-5-5" });
    assert.equal(provider.name, "claude-code");
    assert.deepEqual(provider.env, { CLAUDE_CODE_OAUTH_TOKEN: "claude-token" });
    assert.match(
      provider.buildPrintCommand({ prompt: "hi", dangerouslySkipPermissions: true }).command,
      /--model 'claude-sonnet-5-5'/,
    );
  });

  it("gives opencode on OPENCODE_API_KEY for harness opencode", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    process.env.OPENCODE_API_KEY = "opencode-key";
    const provider = agent({ harness: "opencode", model: "anthropic/claude-sonnet-5-5" });
    assert.equal(provider.name, "opencode");
    assert.deepEqual(provider.env, { OPENCODE_API_KEY: "opencode-key" });
    assert.match(
      provider.buildPrintCommand({ prompt: "hi", dangerouslySkipPermissions: true }).command,
      /--model 'anthropic\/claude-sonnet-5-5'/,
    );
  });

  it("exits when CLAUDE_CODE_OAUTH_TOKEN is missing for harness claude", (t) => {
    process.env.OPENCODE_API_KEY = "opencode-key";
    mockExit(t);
    t.mock.method(console, "error", () => {});
    assert.throws(
      () => agent({ harness: "claude", model: "claude-sonnet-5-5" }),
      /process\.exit\(1\)/,
    );
  });

  it("exits when OPENCODE_API_KEY is missing for harness opencode", (t) => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    mockExit(t);
    t.mock.method(console, "error", () => {});
    assert.throws(
      () => agent({ harness: "opencode", model: "anthropic/claude-sonnet-5-5" }),
      /process\.exit\(1\)/,
    );
  });
});
