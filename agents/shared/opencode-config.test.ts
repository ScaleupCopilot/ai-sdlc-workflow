// Run: npx tsx --test agents/shared/opencode-config.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { AGENTS_CONFIG_FILE } from "./agents-config";
import { OPENCODE_API_KEY_REF, openCodeConfig, pluginSkillDirs } from "./opencode-config";

const tempDir = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
};

describe("openCodeConfig", () => {
  it("keys a provider opencode knows on the OPENCODE_API_KEY secret, from the model's provider segment", () => {
    const config = openCodeConfig({ model: "anthropic/claude-opus-4-8", provider: null }, []);
    assert.deepEqual(config.provider, { anthropic: { options: { apiKey: OPENCODE_API_KEY_REF } } });
    assert.equal(OPENCODE_API_KEY_REF, "{env:OPENCODE_API_KEY}");
  });

  it("turns sharing and auto-update off, with opencode 1.19's key names", () => {
    const config = openCodeConfig({ model: "openai/gpt-5", provider: null }, []);
    assert.equal(config.share, "disabled");
    assert.equal(config.autoupdate, false);
    for (const newer of ["providers", "update"]) assert.equal(newer in config, false, newer);
  });

  it("declares a custom OpenAI-compatible provider with its base URL and the model", () => {
    const config = openCodeConfig(
      { model: "ollama-cloud/gpt-oss:120b", provider: { name: "Ollama Cloud", baseUrl: "https://ollama.com/v1" } },
      [],
    );
    assert.deepEqual(config.provider, {
      "ollama-cloud": {
        npm: "@ai-sdk/openai-compatible",
        name: "Ollama Cloud",
        options: { baseURL: "https://ollama.com/v1", apiKey: OPENCODE_API_KEY_REF },
        models: { "gpt-oss:120b": { name: "gpt-oss:120b" } },
      },
    });
  });

  it("keeps a model id with further slashes whole", () => {
    const config = openCodeConfig({ model: "openrouter/anthropic/claude-opus-4-8", provider: null }, []);
    assert.deepEqual(Object.keys(config.provider as object), ["openrouter"]);
  });

  it("lists the plugin skill folders verbatim, and adds no skills key when there are none", () => {
    assert.deepEqual(openCodeConfig({ model: "a/b", provider: null }, ["/x/skills", "/y/skills"]).skills, {
      paths: ["/x/skills", "/y/skills"],
    });
    assert.equal("skills" in openCodeConfig({ model: "a/b", provider: null }, []), false);
  });

  it("refuses a model without a provider segment", () => {
    assert.throws(() => openCodeConfig({ model: "claude-opus-4-8", provider: null }, []), /`provider\/model` form/);
    assert.throws(() => openCodeConfig({ model: "anthropic/", provider: null }, []), /`provider\/model` form/);
  });
});

describe("pluginSkillDirs", () => {
  /** A ~/.claude as claude-plugins leaves it, with the given marketplaces and enabled plugins. */
  const claudeHome = (marketplaces: Record<string, { manifest: unknown; files?: string[] }>, enabled: Record<string, unknown>) => {
    const dir = tempDir("claude-home-");
    write(path.join(dir, "settings.json"), { enabledPlugins: enabled });
    for (const [name, { manifest, files = [] }] of Object.entries(marketplaces)) {
      const root = path.join(dir, "plugins", "marketplaces", name);
      write(path.join(root, ".claude-plugin", "marketplace.json"), manifest);
      for (const file of files) write(path.join(root, file), file.endsWith(".json") ? "{}" : "x");
    }
    return dir;
  };
  const quiet = () => {};

  it("finds the skills folder of each enabled plugin, whether at the marketplace root or a subfolder", () => {
    const home = claudeHome(
      {
        every: { manifest: { plugins: [{ name: "compound-engineering", source: "./" }] }, files: ["skills/ce-work/SKILL.md"] },
        moxy: {
          manifest: { plugins: [{ name: "ponytail", source: "./plugins/ponytail" }, { name: "other", source: "./plugins/other" }] },
          files: ["plugins/ponytail/skills/ponytail-review/SKILL.md", "plugins/other/skills/x/SKILL.md"],
        },
      },
      { "compound-engineering@every": true, "ponytail@moxy": true },
    );
    const base = path.join(home, "plugins", "marketplaces");
    assert.deepEqual(pluginSkillDirs(home, quiet), [
      path.join(base, "every", "skills"),
      path.join(base, "moxy", "plugins", "ponytail", "skills"),
    ]);
  });

  it("uses the skills a plugin.json declares instead of its whole skills folder", () => {
    const home = claudeHome(
      {
        matt: {
          manifest: { plugins: [{ name: "mattpocock-skills", source: "./" }] },
          files: ["skills/engineering/pr/SKILL.md", "skills/in-progress/ea/SKILL.md"],
        },
      },
      { "mattpocock-skills@matt": true },
    );
    const root = path.join(home, "plugins", "marketplaces", "matt");
    write(path.join(root, ".claude-plugin", "plugin.json"), { skills: ["./skills/engineering/pr", "./skills/missing"] });
    assert.deepEqual(pluginSkillDirs(home, quiet), [path.join(root, "skills", "engineering", "pr")]);
  });

  it("reads the marketplace location from known_marketplaces.json and honours a directory source", () => {
    const home = claudeHome({}, { "local@mine": true });
    const elsewhere = tempDir("marketplace-");
    write(path.join(elsewhere, ".claude-plugin", "marketplace.json"), {
      plugins: [{ name: "local", source: { source: "directory", path: path.join(elsewhere, "p") } }],
    });
    write(path.join(elsewhere, "p", "skills", "s", "SKILL.md"), "x");
    write(path.join(home, "plugins", "known_marketplaces.json"), { mine: { installLocation: elsewhere } });
    assert.deepEqual(pluginSkillDirs(home, quiet), [path.join(elsewhere, "p", "skills")]);
  });

  it("skips disabled plugins, plugins without skills, and sources not on disk, reporting the last", () => {
    const warnings: string[] = [];
    const home = claudeHome(
      {
        official: {
          manifest: {
            plugins: [
              { name: "context7", source: "./external_plugins/context7" },
              { name: "remote", source: { source: "git-subdir", url: "https://example.com/x.git", path: "p" } },
              { name: "off", source: "./plugins/off" },
            ],
          },
          files: ["external_plugins/context7/.mcp.json", "plugins/off/skills/s/SKILL.md"],
        },
      },
      { "context7@official": true, "remote@official": true, "off@official": false, "ghost@nowhere": true },
    );
    assert.deepEqual(pluginSkillDirs(home, (message) => warnings.push(message)), []);
    assert.match(warnings.join("\n"), /"remote@official": its source is not on disk/);
    assert.match(warnings.join("\n"), /"ghost@nowhere": not in the nowhere marketplace manifest/);
  });

  it("resolves a bare source under metadata.pluginRoot and a string skills path from the marketplace entry", () => {
    const home = claudeHome(
      {
        rooted: {
          manifest: {
            metadata: { pluginRoot: "./plugins" },
            plugins: [{ name: "bare", source: "bare" }, { name: "listed", source: "./listed", skills: "./only" }],
          },
          files: ["plugins/bare/skills/a/SKILL.md", "listed/only/b/SKILL.md", "listed/skills/c/SKILL.md"],
        },
      },
      { "bare@rooted": true, "listed@rooted": true },
    );
    const root = path.join(home, "plugins", "marketplaces", "rooted");
    assert.deepEqual(pluginSkillDirs(home, quiet), [
      path.join(root, "plugins", "bare", "skills"),
      path.join(root, "listed", "only"),
    ]);
  });

  it("reports a key that is not <plugin>@<marketplace>, and lists a shared folder once", () => {
    const warnings: string[] = [];
    const home = claudeHome(
      {
        dup: {
          manifest: { plugins: [{ name: "one", source: "./" }, { name: "two", source: "./" }] },
          files: ["skills/s/SKILL.md"],
        },
      },
      { "one@dup": true, "two@dup": true, "no-marketplace": true, "@dup": true },
    );
    assert.deepEqual(pluginSkillDirs(home, (message) => warnings.push(message)), [
      path.join(home, "plugins", "marketplaces", "dup", "skills"),
    ]);
    assert.match(warnings.join("\n"), /"no-marketplace": not <plugin>@<marketplace>/);
    assert.match(warnings.join("\n"), /"@dup": not <plugin>@<marketplace>/);
  });

  it("returns nothing when no plugins were installed", () => {
    assert.deepEqual(pluginSkillDirs(tempDir("claude-home-"), quiet), []);
  });
});

describe("opencode-config CLI", () => {
  const cli = path.join(import.meta.dirname, "opencode-config.ts");
  const tsx = path.join(import.meta.dirname, "../../node_modules/.bin/tsx");
  const configDir = (settings: unknown) => {
    const dir = tempDir("agents-config-");
    write(path.join(dir, AGENTS_CONFIG_FILE), settings);
    return dir;
  };
  const resolved = {
    setup: null,
    harness: "opencode",
    model: "anthropic/claude-opus-4-8",
    plugins: [],
    brain: false,
    provider: null,
    baseBranch: "main",
    codingStandardsFile: null,
  };

  it("writes the config from the root-owned settings", () => {
    const out = path.join(tempDir("opencode-out-"), "opencode.json");
    execFileSync(tsx, [cli, out], {
      env: { ...process.env, AGENTS_CONFIG_DIR: configDir(resolved), HOME: tempDir("home-") },
      stdio: "pipe",
    });
    const config = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(config.provider, { anthropic: { options: { apiKey: OPENCODE_API_KEY_REF } } });
  });

  it("fails when the harness is not opencode", () => {
    const out = path.join(tempDir("opencode-out-"), "opencode.json");
    assert.throws(() =>
      execFileSync(tsx, [cli, out], {
        env: { ...process.env, AGENTS_CONFIG_DIR: configDir({ ...resolved, harness: "claude", model: "m" }), HOME: tempDir("home-"), OUTPUT_DIR: tempDir("out-") },
        stdio: "pipe",
      }),
    );
    assert.equal(fs.existsSync(out), false);
  });
});
