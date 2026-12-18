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
    harness: "claude",
    model: DEFAULT_MODEL,
    plugins: [...DEFAULT_PLUGINS],
    brain: true,
    provider: null,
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
        harness: "claude",
        model: "claude-sonnet-5-5",
        plugins: ["a/b/c"],
        brain: false,
        provider: null,
      },
    );
  });

  it("defaults harness to claude and keeps the bare Claude model", () => {
    assert.equal(parseAgentsConfig(null).harness, "claude");
    assert.equal(parseAgentsConfig("model: claude-sonnet-5-5\n").harness, "claude");
  });

  it("accepts harness opencode with a provider/model model", () => {
    assert.deepEqual(parseAgentsConfig("harness: opencode\nmodel: anthropic/claude-opus-4-8\n"), {
      ...defaults,
      harness: "opencode",
      model: "anthropic/claude-opus-4-8",
    });
  });

  it("accepts a custom provider for opencode, naming it after the model's provider by default", () => {
    const text = "harness: opencode\nmodel: ollama-cloud/gpt-oss:120b\nprovider:\n  base_url: https://ollama.com/v1\n";
    assert.deepEqual(parseAgentsConfig(text).provider, { name: "ollama-cloud", baseUrl: "https://ollama.com/v1" });
    assert.deepEqual(parseAgentsConfig(`${text}  name: Ollama Cloud\n`).provider, {
      name: "Ollama Cloud",
      baseUrl: "https://ollama.com/v1",
    });
  });

  it("rejects a custom provider unless the harness is opencode", () => {
    assert.throws(
      () => parseAgentsConfig("provider:\n  base_url: https://ollama.com/v1\n"),
      /`provider` only applies when `harness` is opencode/,
    );
  });

  it("rejects a custom provider that is not a mapping, lacks base_url, or has unknown keys", () => {
    const base = "harness: opencode\nmodel: ollama-cloud/gpt-oss:120b\n";
    assert.throws(() => parseAgentsConfig(`${base}provider: ollama\n`), /`provider` must be a mapping/);
    assert.throws(() => parseAgentsConfig(`${base}provider:\n  name: Ollama\n`), /`provider.base_url` must be a non-empty string/);
    assert.throws(
      () => parseAgentsConfig(`${base}provider:\n  base_url: https://ollama.com/v1\n  api_key: x\n`),
      /unknown key `provider.api_key` \(allowed: name, base_url\)/,
    );
  });

  it("rejects a custom provider base_url that is not an https URL", () => {
    const base = "harness: opencode\nmodel: ollama-cloud/gpt-oss:120b\nprovider:\n  base_url: ";
    assert.throws(() => parseAgentsConfig(`${base}http://ollama.com/v1\n`), /`provider.base_url` must be an https:\/\/ URL/);
    assert.throws(() => parseAgentsConfig(`${base}not a url\n`), /`provider.base_url` must be an https:\/\/ URL/);
  });

  it("rejects harness opencode when model is a bare name, naming model", () => {
    assert.throws(
      () => parseAgentsConfig("harness: opencode\nmodel: claude-opus-4-8\n"),
      /`model` must be in `provider\/model` form/,
    );
  });

  it("rejects harness opencode when the model key is absent, naming model", () => {
    assert.throws(
      () => parseAgentsConfig("harness: opencode\n"),
      /`harness: opencode` requires an explicit `model`/,
    );
  });

  it("rejects an unknown harness and lists the allowed values", () => {
    assert.throws(
      () => parseAgentsConfig("harness: codex\n"),
      /`harness` must be one of: claude, opencode/,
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
    assert.throws(() => parseAgentsConfig("agents: [revew]\n"), /`agents\[0\]`.*`revew`.*plan/s);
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
      harness: "claude",
      model: DEFAULT_MODEL,
      plugins: [...DEFAULT_PLUGINS],
      brain: true,
      provider: null,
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
      harness: "claude",
      model: "claude-sonnet-5-5",
      plugins: [],
      brain: false,
      provider: null,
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
        harness: "claude",
        model: DEFAULT_MODEL,
        plugins: [],
        brain: true,
        provider: null,
        baseBranch: "main",
        codingStandardsFile: "../../etc/passwd",
      }),
    );
    assert.throws(() => readAgentsConfig(dir, {}), /codingStandardsFile/);
  });

  const valid = {
    setup: null,
    harness: "claude",
    model: DEFAULT_MODEL,
    plugins: [],
    brain: true,
    provider: null,
    baseBranch: "main",
    codingStandardsFile: null,
  };
  const wrongTypes: Record<string, unknown> = {
    setup: 3,
    harness: "codex",
    model: "",
    plugins: ["ok", 3],
    brain: "yes",
    provider: { name: "X", baseUrl: 3 },
    baseBranch: null,
  };
  for (const [field, bad] of Object.entries(wrongTypes)) {
    it(`names \`${field}\` when it has the wrong type`, () => {
      const dir = tempDir();
      fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), JSON.stringify({ ...valid, [field]: bad }));
      assert.throws(() => readAgentsConfig(dir, {}), new RegExp(`\`${field}\` has the wrong type`));
    });
  }

  it("accepts a resolved opencode config with a provider/model model", () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, AGENTS_CONFIG_FILE),
      JSON.stringify({ ...valid, harness: "opencode", model: "anthropic/claude-opus-4-8" }),
    );
    assert.equal(readAgentsConfig(dir, {}).harness, "opencode");
  });

  it("reads a resolved custom provider", () => {
    const dir = tempDir();
    const provider = { name: "Ollama Cloud", baseUrl: "https://ollama.com/v1" };
    fs.writeFileSync(
      path.join(dir, AGENTS_CONFIG_FILE),
      JSON.stringify({ ...valid, harness: "opencode", model: "ollama-cloud/gpt-oss:120b", provider }),
    );
    assert.deepEqual(readAgentsConfig(dir, {}).provider, provider);
  });

  it("rejects a resolved file with no provider key", () => {
    const dir = tempDir();
    const { provider: _, ...rest } = valid;
    fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), JSON.stringify(rest));
    assert.throws(() => readAgentsConfig(dir, {}), /`provider` has the wrong type/);
  });

  it("rejects a resolved opencode config whose model is a bare name", () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, AGENTS_CONFIG_FILE),
      JSON.stringify({ ...valid, harness: "opencode", model: "claude-opus-4-8" }),
    );
    assert.throws(() => readAgentsConfig(dir, {}), /`model` must be in `provider\/model` form/);
  });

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
