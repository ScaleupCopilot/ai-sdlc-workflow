// Run: npx tsx --test agents/shared/agents-config.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import {
  AGENTS_CONFIG_FILE,
  CODING_STANDARDS_COPY,
  DEFAULT_MODEL,
  DEFAULT_PLUGINS,
  agentsConfigDir,
  readAgentsConfig,
} from "./agents-config";
import { AGENT_NAMES, parseAgentsConfig } from "./parse-agents-config";

describe("parseAgentsConfig", () => {
  const defaults = {
    setup: null,
    model: DEFAULT_MODEL,
    plugins: [...DEFAULT_PLUGINS],
    brain: true,
  };

  it("gives every default when the file is missing", () => {
    assert.deepEqual(parseAgentsConfig(null), defaults);
  });

  it("gives every default for an empty or comment-only file", () => {
    assert.deepEqual(parseAgentsConfig(""), defaults);
    assert.deepEqual(parseAgentsConfig("# nothing set yet\n"), defaults);
  });

  it("passes every key through", () => {
    assert.deepEqual(
      parseAgentsConfig(
        "setup: pip install -r requirements.txt\nmodel: claude-sonnet-5-5\nplugins:\n  - a/b/c\nbrain: false\n",
      ),
      {
        setup: "pip install -r requirements.txt",
        model: "claude-sonnet-5-5",
        plugins: ["a/b/c"],
        brain: false,
      },
    );
  });

  it("keeps an empty plugin list instead of using the defaults", () => {
    assert.deepEqual(parseAgentsConfig("plugins: []\n").plugins, []);
  });

  it("defaults only the keys that are missing", () => {
    assert.deepEqual(parseAgentsConfig("brain: false\n"), { ...defaults, brain: false });
  });

  it("rejects an unknown key and names it", () => {
    assert.throws(() => parseAgentsConfig("modle: x\n"), /unknown key `modle`/);
  });

  it("names the bad entry in a plugin list", () => {
    assert.throws(() => parseAgentsConfig("plugins: [ok, 3]\n"), /`plugins\[1\]`/);
  });

  it("names each mistyped field", () => {
    assert.throws(() => parseAgentsConfig('brain: "no"\n'), /`brain` must be true or false/);
    assert.throws(() => parseAgentsConfig('model: ""\n'), /`model` must be a non-empty string/);
    assert.throws(() => parseAgentsConfig("setup: 5\n"), /`setup` must be a non-empty string/);
    assert.throws(() => parseAgentsConfig("plugins: a/b/c\n"), /`plugins` must be a list/);
  });

  it("accepts an agents list and leaves the resolved settings unchanged", () => {
    assert.deepEqual(parseAgentsConfig("agents: [review, verify]\n"), defaults);
    assert.deepEqual(parseAgentsConfig("agents: []\n"), defaults);
    assert.deepEqual(parseAgentsConfig(`agents: [${AGENT_NAMES.join(", ")}]\n`), defaults);
  });

  it("rejects a bad agents list, naming the entry and the allowed names", () => {
    assert.throws(() => parseAgentsConfig("agents: [revew]\n"), /`agents\[0\]`.*`revew`.*explore/s);
    assert.throws(() => parseAgentsConfig("agents: review\n"), /`agents` must be a list/);
    assert.throws(() => parseAgentsConfig("agents: [review, review]\n"), /`agents\[1\]`.*more than once/);
    assert.throws(() => parseAgentsConfig("agents: [3]\n"), /`agents\[0\]`/);
  });

  it("rejects a top level that is not a mapping", () => {
    assert.throws(() => parseAgentsConfig("- a\n- b\n"), /must be a mapping/);
    assert.throws(() => parseAgentsConfig("just text\n"), /must be a mapping/);
  });

  it("names the file when the YAML is malformed", () => {
    assert.throws(() => parseAgentsConfig("model: [unclosed\n"), /\.agents\/config\.yaml/);
  });

  it("starts every error with the file name", () => {
    assert.throws(() => parseAgentsConfig("modle: x\n"), /^Error: `\.agents\/config\.yaml`/);
  });
});

describe("readAgentsConfig", () => {
  const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "agents-config-"));

  it("falls back to defaults and BASE_BRANCH when the workflow runs no resolver", () => {
    assert.deepEqual(readAgentsConfig(undefined, { BASE_BRANCH: "trunk" }), {
      setup: null,
      model: DEFAULT_MODEL,
      plugins: [...DEFAULT_PLUGINS],
      brain: true,
      baseBranch: "trunk",
      codingStandardsFile: null,
    });
  });

  it("falls back to main when neither a config dir nor BASE_BRANCH is set", () => {
    assert.equal(readAgentsConfig(undefined, {}).baseBranch, "main");
  });

  it("fails, rather than using the defaults, when the config dir has no resolved file", () => {
    const dir = tempDir();
    assert.throws(() => readAgentsConfig(dir, {}), /AGENTS_CONFIG_DIR is set but .*agents-config\.json/);
  });

  it("reads the resolved file and places the standards copy in the same directory", () => {
    const dir = tempDir();
    const resolved = {
      setup: "make deps",
      model: "claude-sonnet-5-5",
      plugins: [],
      brain: false,
      baseBranch: "develop",
      codingStandardsFile: CODING_STANDARDS_COPY,
    };
    fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), JSON.stringify(resolved));
    assert.deepEqual(readAgentsConfig(dir, { BASE_BRANCH: "ignored" }), {
      ...resolved,
      codingStandardsFile: path.join(dir, CODING_STANDARDS_COPY),
    });
  });

  it("rejects a standards file name other than the resolver's copy", () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, AGENTS_CONFIG_FILE),
      JSON.stringify({
        setup: null,
        model: DEFAULT_MODEL,
        plugins: [],
        brain: true,
        baseBranch: "main",
        codingStandardsFile: "../../etc/passwd",
      }),
    );
    assert.throws(() => readAgentsConfig(dir, {}), /codingStandardsFile/);
  });

  const valid = {
    setup: null,
    model: DEFAULT_MODEL,
    plugins: [],
    brain: true,
    baseBranch: "main",
    codingStandardsFile: null,
  };
  const wrongTypes: Record<string, unknown> = {
    setup: 3,
    model: "",
    plugins: ["ok", 3],
    brain: "yes",
    baseBranch: null,
  };
  for (const [field, bad] of Object.entries(wrongTypes)) {
    it(`names \`${field}\` when it has the wrong type`, () => {
      const dir = tempDir();
      fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), JSON.stringify({ ...valid, [field]: bad }));
      assert.throws(() => readAgentsConfig(dir, {}), new RegExp(`\`${field}\` has the wrong type`));
    });
  }

  it("rejects a resolved file that is not JSON or not an object", () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), "{ not json");
    assert.throws(() => readAgentsConfig(dir, {}), /not valid JSON/);
    fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), "[]");
    assert.throws(() => readAgentsConfig(dir, {}), /must hold a JSON object/);
  });
});

describe("agentsConfigDir", () => {
  it("is AGENTS_CONFIG_DIR, and never the PR-writable OUTPUT_DIR", () => {
    assert.equal(agentsConfigDir({ AGENTS_CONFIG_DIR: "/opt/agents-config", OUTPUT_DIR: "/tmp/x" }), "/opt/agents-config");
    assert.equal(agentsConfigDir({ OUTPUT_DIR: "/tmp/x" }), undefined);
    assert.equal(agentsConfigDir({ AGENTS_CONFIG_DIR: "" }), undefined);
  });
});
