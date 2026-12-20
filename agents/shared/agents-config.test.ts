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
  REQUIRED_PLUGINS,
  agentsConfigDir,
  formatPluginEntry,
  mergePlugins,
  parsePluginEntry,
  readAgentsConfig,
} from "./agents-config";
import { AGENT_NAMES, parseAgentsConfig } from "./parse-agents-config";

describe("parseAgentsConfig", () => {
  const defaults = {
    setup: null,
    harness: "claude",
    model: DEFAULT_MODEL,
    plugins: [...REQUIRED_PLUGINS, ...DEFAULT_PLUGINS],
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
        "setup: pip install -r requirements.txt\nmodel: claude-sonnet-5-5\nplugins:\n  - owner/repo:extra\nbrain: false\n",
      ),
      {
        setup: "pip install -r requirements.txt",
        harness: "claude",
        model: "claude-sonnet-5-5",
        plugins: [...REQUIRED_PLUGINS, { repo: "owner/repo", plugin: "extra", ref: null }],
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

  it("an empty plugin list drops the default extras but keeps the required plugins", () => {
    assert.deepEqual(parseAgentsConfig("plugins: []\n").plugins, [...REQUIRED_PLUGINS]);
  });

  it("defaults only the keys that are missing", () => {
    assert.deepEqual(parseAgentsConfig("brain: false\n"), { ...defaults, brain: false });
  });

  it("rejects an unknown key and names it", () => {
    assert.throws(() => parseAgentsConfig("modle: x\n"), /unknown key `modle`/);
  });

  it("names the bad entry in a plugin list", () => {
    assert.throws(() => parseAgentsConfig("plugins: [owner/repo:ok, 3]\n"), /`plugins\[1\]`/);
  });

  it("parses a plugin entry with no ref", () => {
    assert.deepEqual(
      parseAgentsConfig("plugins:\n  - EveryInc/compound-engineering-plugin:compound-engineering\n").plugins[0],
      { repo: "EveryInc/compound-engineering-plugin", plugin: "compound-engineering", ref: null },
    );
  });

  it("parses a plugin entry with a tag or a full SHA ref", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const { plugins } = parseAgentsConfig(`plugins:\n  - owner/repo:one@v1.2\n  - owner/repo:two@${sha}\n`);
    assert.deepEqual(plugins.slice(REQUIRED_PLUGINS.length), [
      { repo: "owner/repo", plugin: "one", ref: "v1.2" },
      { repo: "owner/repo", plugin: "two", ref: sha },
    ]);
  });

  it("rejects each former default ID and prints its exact replacement line", () => {
    const replacements: Record<string, string> = {
      "@EveryInc/every-marketplace/compound-engineering": "EveryInc/compound-engineering-plugin:compound-engineering",
      "@mattpocock/mattpocock/mattpocock-skills": "mattpocock/skills:mattpocock-skills",
      "@MoxyWolfLLC/moxywolf-plugins/ponytail": "MoxyWolfLLC/moxywolf-plugins:ponytail",
      "@anthropics/claude-plugins-official/context7": "anthropics/claude-plugins-official:context7",
    };
    for (const [old, replacement] of Object.entries(replacements)) {
      assert.throws(
        () => parseAgentsConfig(`plugins:\n  - owner/repo:fine\n  - "${old}"\n`),
        (error: Error) => error.message.includes("`plugins[1]`") && error.message.includes(`- ${replacement}`),
        old,
      );
    }
  });

  it("rejects an unknown old ID with the new-format hint", () => {
    assert.throws(
      () => parseAgentsConfig('plugins: ["@someone/market/thing"]\n'),
      /`plugins\[0\]`.*old.*`<owner>\/<repo>:<plugin>\[@<ref>\]`/s,
    );
  });

  it("rejects malformed plugin entries, naming the entry and the new format", () => {
    for (const bad of ["owner/repo", "owner/repo:", ":plugin", "a/b/c:d", "owner/repo:p@", "owner/repo:p@a b"]) {
      assert.throws(
        () => parseAgentsConfig(`plugins:\n  - owner/repo:fine\n  - "${bad}"\n`),
        /`plugins\[1\]`.*`<owner>\/<repo>:<plugin>\[@<ref>\]`/s,
        bad,
      );
    }
  });

  it("rejects two entries with the same plugin name", () => {
    assert.throws(
      () => parseAgentsConfig("plugins:\n  - a/one:ponytail\n  - b/two:ponytail@main\n"),
      /`plugins\[1\]`.*`ponytail`.*more than once/s,
    );
  });

  it("rejects the reserved plugin name repo-skills, which the install step generates from the repo's skills", () => {
    assert.throws(
      () => parseAgentsConfig("plugins:\n  - o/m:repo-skills\n"),
      /`plugins\[0\]`.*`repo-skills` is reserved/s,
    );
  });

  it("rejects the reserved plugin name agent-skills, which the install step generates", () => {
    assert.throws(
      () => parseAgentsConfig("plugins:\n  - a/one:ponytail\n  - o/m:agent-skills@v1\n"),
      /`plugins\[1\]`.*`agent-skills` is reserved/s,
    );
  });

  it("lets a consumer entry replace a required plugin's repo and ref, in place", () => {
    const { plugins } = parseAgentsConfig("plugins:\n  - fork/ce:compound-engineering@my-branch\n");
    const index = REQUIRED_PLUGINS.findIndex((entry) => entry.plugin === "compound-engineering");
    assert.deepEqual(plugins[index], { repo: "fork/ce", plugin: "compound-engineering", ref: "my-branch" });
    assert.equal(plugins.length, REQUIRED_PLUGINS.length);
    assert.equal(plugins.filter((entry) => entry.plugin === "compound-engineering").length, 1);
  });

  it("names each mistyped field", () => {
    assert.throws(() => parseAgentsConfig('brain: "no"\n'), /`brain` must be true or false/);
    assert.throws(() => parseAgentsConfig('model: ""\n'), /`model` must be a non-empty string/);
    assert.throws(() => parseAgentsConfig("setup: 5\n"), /`setup` must be a non-empty string/);
    assert.throws(() => parseAgentsConfig("plugins: owner/repo:p\n"), /`plugins` must be a list/);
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

describe("plugin entries", () => {
  it("required and default plugins pin full SHAs", () => {
    for (const entry of [...REQUIRED_PLUGINS, ...DEFAULT_PLUGINS]) {
      assert.match(entry.ref ?? "", /^[0-9a-f]{40}$/, entry.plugin);
    }
  });

  it("the required set is compound-engineering, mattpocock-skills and ponytail; there are no default extras", () => {
    assert.deepEqual(REQUIRED_PLUGINS.map((entry) => entry.plugin).sort(), [
      "compound-engineering",
      "mattpocock-skills",
      "ponytail",
    ]);
    assert.deepEqual(DEFAULT_PLUGINS, []);
  });

  it("formats an entry back to the string it was parsed from", () => {
    for (const text of ["owner/repo:p", "owner/repo:p@v1.2", "Owner-1/re.po_x:p-q@feature/x"]) {
      const entry = parsePluginEntry(text);
      assert.ok(entry, text);
      assert.equal(formatPluginEntry(entry), text);
    }
    assert.equal(parsePluginEntry("@a/b/c"), null);
  });

  it("merges the required set with extras", () => {
    const extra = { repo: "o/r", plugin: "x", ref: null };
    assert.deepEqual(mergePlugins([]), [...REQUIRED_PLUGINS]);
    assert.deepEqual(mergePlugins([extra]), [...REQUIRED_PLUGINS, extra]);
  });
});

describe("readAgentsConfig", () => {
  const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "agents-config-"));

  it("falls back to defaults and BASE_BRANCH when the workflow runs no resolver", () => {
    assert.deepEqual(readAgentsConfig(undefined, { BASE_BRANCH: "trunk" }), {
      setup: null,
      harness: "claude",
      model: DEFAULT_MODEL,
      plugins: [...REQUIRED_PLUGINS, ...DEFAULT_PLUGINS],
      brain: true,
      provider: null,
      baseBranch: "trunk",
      codingStandardsFile: null,
      prompts: {},
      repoSkillCopies: [],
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
      plugins: [{ repo: "o/r", plugin: "p", ref: "v1" }, { repo: "o/r", plugin: "q", ref: null }],
      brain: false,
      provider: null,
      baseBranch: "develop",
      codingStandardsFile: CODING_STANDARDS_COPY,
    };
    fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), JSON.stringify(resolved));
    assert.deepEqual(readAgentsConfig(dir, { BASE_BRANCH: "ignored" }), {
      ...resolved,
      codingStandardsFile: path.join(dir, CODING_STANDARDS_COPY),
      prompts: {},
      repoSkillCopies: [],
    });
  });

  it("reads the per-prompt additions", () => {
    const dir = tempDir();
    const prompts = {
      plan: { plugins: [{ repo: "o/r", plugin: "p", ref: "v1" }], skills: [{ plugin: "p", skill: "s" }] },
    };
    fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), JSON.stringify({
      setup: null, harness: "claude", model: DEFAULT_MODEL, plugins: [], brain: true, provider: null,
      baseBranch: "main", codingStandardsFile: null, prompts,
    }));
    assert.deepEqual(readAgentsConfig(dir, {}).prompts, prompts);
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
    plugins: [{ repo: "o/r", plugin: "p", ref: null }, 3],
    brain: "yes",
    provider: { name: "X", baseUrl: 3 },
    baseBranch: null,
    prompts: { plan: { plugins: [], skills: ["p:s"] } },
    repoSkillCopies: ["find-docs", "find-docs"],
  };
  for (const [field, bad] of Object.entries(wrongTypes)) {
    it(`names \`${field}\` when it has the wrong type`, () => {
      const dir = tempDir();
      fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), JSON.stringify({ ...valid, [field]: bad }));
      assert.throws(() => readAgentsConfig(dir, {}), new RegExp(`\`${field}\` has the wrong type`));
    });
  }

  const badPlugins: unknown[] = [
    ["owner/repo:p"],
    [{ repo: "o/r", plugin: "p" }],
    [{ repo: "o/r/x", plugin: "p", ref: null }],
    [{ repo: "o/r", plugin: "p", ref: "" }],
    [{ repo: "o/r", plugin: "p", ref: null, extra: 1 }],
    [{ repo: "o/r", plugin: "p", ref: null }, { repo: "o/s", plugin: "p", ref: null }],
  ];
  for (const plugins of badPlugins) {
    it(`rejects resolved plugins ${JSON.stringify(plugins)}`, () => {
      const dir = tempDir();
      fs.writeFileSync(path.join(dir, AGENTS_CONFIG_FILE), JSON.stringify({ ...valid, plugins }));
      assert.throws(() => readAgentsConfig(dir, {}), /`plugins` has the wrong type/);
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
