// Run: npx tsx --test agents/shared/agent-factory.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type TestContext, afterEach, beforeEach, describe, it } from "node:test";
import { agent, shellQuote } from "./common";
import { PLUGIN_MANIFEST_FILE, PLUGIN_MANIFEST_VERSION } from "./plugin-manifest";

const SECRETS = ["CLAUDE_CODE_OAUTH_TOKEN", "OPENCODE_API_KEY", "AGENT_PLUGINS_DIR"] as const;

/** A plugins folder whose manifest lists plugins at these dirs, in order. */
const pluginsDir = (dirs: readonly string[]): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-plugins-"));
  const plugins = dirs.map((dir, index) => ({
    name: `plugin-${index}`,
    dir,
    skillDirs: [],
    skills: [],
    repo: null,
    ref: null,
    commit: null,
  }));
  fs.writeFileSync(path.join(root, PLUGIN_MANIFEST_FILE), JSON.stringify({ version: PLUGIN_MANIFEST_VERSION, plugins }));
  return root;
};

const CLAUDE = { harness: "claude", model: "claude-sonnet-5-5" } as const;
const OPENCODE = { harness: "opencode", model: "anthropic/claude-sonnet-5-5" } as const;
const PRINT_ARGS = { prompt: "hi", dangerouslySkipPermissions: true } as const;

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
    const provider = agent(CLAUDE, pluginsDir([]));
    assert.equal(provider.name, "claude-code");
    assert.deepEqual(provider.env, { CLAUDE_CODE_OAUTH_TOKEN: "claude-token" });
    assert.match(provider.buildPrintCommand(PRINT_ARGS).command, /--model 'claude-sonnet-5-5'/);
  });

  it("loads each manifest plugin with --plugin-dir, in order, and only project and local settings", () => {
    // User settings are not a source: the consumer's setup command can write ~/.claude, so its
    // settings, skills and plugins must not load. The plugins come from the root-owned manifest.
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    const provider = agent(CLAUDE, pluginsDir(["/opt/agent-plugins/a", "/opt/agent-plugins/b"]));
    const printCommand = provider.buildPrintCommand(PRINT_ARGS);
    // Pin the shape: the flags sit immediately after `claude`, before `--print`, and the
    // wrapper leaves stdin untouched — so it cannot clobber `--print` or drop the prompt.
    assert.match(
      printCommand.command,
      /^claude --setting-sources project,local --plugin-dir '\/opt\/agent-plugins\/a' --plugin-dir '\/opt\/agent-plugins\/b' --print\b/,
    );
    assert.doesNotMatch(printCommand.command, /\buser\b/);
    assert.equal(printCommand.stdin, "hi");
  });

  it("adds no --plugin-dir for an empty manifest", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    const command = agent(CLAUDE, pluginsDir([])).buildPrintCommand(PRINT_ARGS).command;
    assert.match(command, /^claude --setting-sources project,local --print\b/);
  });

  it("shell-quotes a plugin dir with a space, a quote or shell syntax", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    const odd = "/opt/agent plugins/it's $(x) `y` $&";
    const command = agent(CLAUDE, pluginsDir([odd])).buildPrintCommand(PRINT_ARGS).command;
    assert.equal(shellQuote(odd), `'/opt/agent plugins/it'\\''s $(x) \`y\` $&'`);
    assert.ok(command.startsWith(`claude --setting-sources project,local --plugin-dir ${shellQuote(odd)} --print `), command);
  });

  it("reads the manifest from AGENT_PLUGINS_DIR by default", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    process.env.AGENT_PLUGINS_DIR = pluginsDir(["/p/one"]);
    const command = agent(CLAUDE).buildPrintCommand(PRINT_ARGS).command;
    assert.match(command, /^claude --setting-sources project,local --plugin-dir '\/p\/one' --print\b/);
  });

  it("throws when the plugin manifest is missing, before building any command", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "agent-plugins-"));
    assert.throws(() => agent(CLAUDE, empty), /plugin manifest .*manifest\.json is missing or unreadable/);
    process.env.AGENT_PLUGINS_DIR = empty;
    assert.throws(() => agent(CLAUDE), /is missing or unreadable/);
  });

  it("throws when the plugin manifest is malformed", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    const dir = pluginsDir([]);
    fs.writeFileSync(path.join(dir, PLUGIN_MANIFEST_FILE), "{not json");
    assert.throws(() => agent(CLAUDE, dir), /is not valid JSON/);
    fs.writeFileSync(path.join(dir, PLUGIN_MANIFEST_FILE), JSON.stringify({ version: 1, plugins: [{ name: "x", dir: "relative" }] }));
    assert.throws(() => agent(CLAUDE, dir), /dir must be an absolute path/);
  });

  it("fails loudly when sandcastle's command no longer starts with \"claude \"", (t) => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    const provider = agent(CLAUDE, pluginsDir(["/p/one"]));
    // Sandcastle's ESM provider can't be stubbed, so make the prefix replace a no-op: the same
    // outcome as a command that no longer starts with "claude ". The mock is undone after the test.
    t.mock.method(String.prototype, "replace", function (this: string) {
      return String(this);
    });
    assert.throws(() => provider.buildPrintCommand(PRINT_ARGS), /expected claude print command to start with "claude "/);
  });

  it("gives opencode on OPENCODE_API_KEY for harness opencode", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    process.env.OPENCODE_API_KEY = "opencode-key";
    const provider = agent(OPENCODE, pluginsDir(["/opt/agent-plugins/a"]));
    assert.equal(provider.name, "opencode");
    assert.deepEqual(provider.env, { OPENCODE_API_KEY: "opencode-key" });
    assert.match(provider.buildPrintCommand(PRINT_ARGS).command, /--model 'anthropic\/claude-sonnet-5-5'/);
  });

  it("gives opencode no Claude flags and needs no manifest", () => {
    process.env.OPENCODE_API_KEY = "opencode-key";
    process.env.AGENT_PLUGINS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "agent-plugins-"));
    for (const provider of [agent(OPENCODE), agent(OPENCODE, pluginsDir(["/opt/agent-plugins/a"]))]) {
      const command = provider.buildPrintCommand(PRINT_ARGS).command;
      assert.doesNotMatch(command, /--setting-sources/);
      assert.doesNotMatch(command, /--plugin-dir/);
    }
  });

  it("exits when CLAUDE_CODE_OAUTH_TOKEN is missing for harness claude", (t) => {
    process.env.OPENCODE_API_KEY = "opencode-key";
    mockExit(t);
    t.mock.method(console, "error", () => {});
    assert.throws(
      () => agent(CLAUDE, pluginsDir([])),
      /process\.exit\(1\)/,
    );
  });

  it("exits when OPENCODE_API_KEY is missing for harness opencode", (t) => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "claude-token";
    mockExit(t);
    t.mock.method(console, "error", () => {});
    assert.throws(
      () => agent(OPENCODE),
      /process\.exit\(1\)/,
    );
  });
});
