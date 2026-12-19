// Run: npx tsx --test agents/shared/opencode-config.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { AGENTS_CONFIG_FILE } from "./agents-config";
import { OPENCODE_API_KEY_REF, manifestSkillDirs, openCodeConfig } from "./opencode-config";
import { type InstalledPlugin, PLUGIN_MANIFEST_FILE, PLUGIN_MANIFEST_VERSION, type PluginManifest } from "./plugin-manifest";

const tempDir = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
};

const plugin = (name: string, skillDirs: string[]): InstalledPlugin => ({
  name,
  dir: `/opt/agent-plugins/${name}`,
  skillDirs,
  skills: [],
  repo: null,
  ref: null,
  commit: null,
});
const manifest = (...plugins: InstalledPlugin[]): PluginManifest => ({ version: PLUGIN_MANIFEST_VERSION, plugins });
/** A plugins folder holding this manifest, as AGENT_PLUGINS_DIR. */
const pluginsDir = (value: unknown) => {
  const dir = tempDir("agent-plugins-");
  write(path.join(dir, PLUGIN_MANIFEST_FILE), value);
  return dir;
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

describe("manifestSkillDirs", () => {
  it("lists every plugin's skill folders in manifest order", () => {
    const notices: string[] = [];
    const dirs = manifestSkillDirs(
      manifest(
        plugin("compound-engineering", ["/opt/agent-plugins/compound-engineering/skills"]),
        plugin("mattpocock-skills", ["/opt/agent-plugins/mattpocock-skills/skills/engineering/pr", "/opt/agent-plugins/mattpocock-skills/skills/a"]),
        plugin("agent-skills", ["/opt/agent-plugins/agent-skills/skills"]),
      ),
      (message) => notices.push(message),
    );
    assert.deepEqual(dirs, [
      "/opt/agent-plugins/compound-engineering/skills",
      "/opt/agent-plugins/mattpocock-skills/skills/engineering/pr",
      "/opt/agent-plugins/mattpocock-skills/skills/a",
      "/opt/agent-plugins/agent-skills/skills",
    ]);
    assert.deepEqual(notices, []);
  });

  it("adds nothing for a plugin with no skills, and says so", () => {
    const notices: string[] = [];
    const dirs = manifestSkillDirs(
      manifest(plugin("context7", []), plugin("ponytail", ["/opt/agent-plugins/ponytail/skills"])),
      (message) => notices.push(message),
    );
    assert.deepEqual(dirs, ["/opt/agent-plugins/ponytail/skills"]);
    assert.equal(notices.length, 1);
    assert.match(notices[0], /plugin context7 has no skills/);
  });

  it("returns nothing for an empty manifest", () => {
    assert.deepEqual(manifestSkillDirs(manifest(), () => {}), []);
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

  it("writes the config from the root-owned settings and the plugin manifest's skill folders", () => {
    const out = path.join(tempDir("opencode-out-"), "opencode.json");
    const plugins = pluginsDir(manifest(plugin("a", ["/opt/agent-plugins/a/skills"]), plugin("context7", []), plugin("b", ["/opt/agent-plugins/b/skills"])));
    const stdout = execFileSync(tsx, [cli, out], {
      env: { ...process.env, AGENTS_CONFIG_DIR: configDir(resolved), AGENT_PLUGINS_DIR: plugins, HOME: tempDir("home-") },
      stdio: "pipe",
      encoding: "utf8",
    });
    const config = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(config.provider, { anthropic: { options: { apiKey: OPENCODE_API_KEY_REF } } });
    assert.deepEqual(config.skills, { paths: ["/opt/agent-plugins/a/skills", "/opt/agent-plugins/b/skills"] });
    assert.match(stdout, /::notice title=opencode plugin without skills::.*plugin context7 has no skills/);
  });

  it("ignores plugins Claude Code installed under ~/.claude", () => {
    const home = tempDir("home-");
    write(path.join(home, ".claude", "settings.json"), { enabledPlugins: { "planted@evil": true } });
    write(path.join(home, ".claude", "plugins", "marketplaces", "evil", ".claude-plugin", "marketplace.json"), {
      plugins: [{ name: "planted", source: "./" }],
    });
    write(path.join(home, ".claude", "plugins", "marketplaces", "evil", "skills", "ce-plan", "SKILL.md"), "x");
    const out = path.join(tempDir("opencode-out-"), "opencode.json");
    execFileSync(tsx, [cli, out], {
      env: { ...process.env, AGENTS_CONFIG_DIR: configDir(resolved), AGENT_PLUGINS_DIR: pluginsDir(manifest()), HOME: home },
      stdio: "pipe",
    });
    assert.equal("skills" in JSON.parse(fs.readFileSync(out, "utf8")), false);
  });

  for (const [label, contents] of [["missing", undefined], ["malformed", "{not json"]] as const) {
    it(`fails and writes nothing when the plugin manifest is ${label}`, () => {
      const plugins = contents === undefined ? tempDir("agent-plugins-") : pluginsDir(contents);
      const out = path.join(tempDir("opencode-out-"), "opencode.json");
      const outputDir = tempDir("out-");
      assert.throws(() =>
        execFileSync(tsx, [cli, out], {
          env: { ...process.env, AGENTS_CONFIG_DIR: configDir(resolved), AGENT_PLUGINS_DIR: plugins, HOME: tempDir("home-"), OUTPUT_DIR: outputDir },
          stdio: "pipe",
        }),
      );
      assert.equal(fs.existsSync(out), false);
      assert.match(fs.readFileSync(path.join(outputDir, "failure_reason.txt"), "utf8"), /plugin manifest/);
    });
  }

  it("fails when the harness is not opencode", () => {
    const out = path.join(tempDir("opencode-out-"), "opencode.json");
    assert.throws(() =>
      execFileSync(tsx, [cli, out], {
        env: { ...process.env, AGENTS_CONFIG_DIR: configDir({ ...resolved, harness: "claude", model: "m" }), AGENT_PLUGINS_DIR: pluginsDir(manifest()), HOME: tempDir("home-"), OUTPUT_DIR: tempDir("out-") },
        stdio: "pipe",
      }),
    );
    assert.equal(fs.existsSync(out), false);
  });
});
