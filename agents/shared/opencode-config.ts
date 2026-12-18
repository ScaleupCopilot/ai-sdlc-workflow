// The root-owned opencode config for a `harness: opencode` run. The agent job runs this before it
// drops sudo, then installs the file root-owned as /etc/opencode/opencode.json, which opencode
// reads last (its managed config), so no user, env or project config can override what it sets:
//
//   agent-tsx agents/shared/opencode-config.ts "$RUNNER_TEMP/opencode.json"
//
// The settings come from AGENTS_CONFIG_DIR (the default branch's `.agents/`, root-owned), and the
// skill folders from the plugins `claude-plugins` installed under ~/.claude. Key names follow
// opencode 1.19.x (`provider`, `options`, `share`, `autoupdate`, `skills.paths`); its newer docs
// use other names that 1.19.x silently ignores, so match these to the pinned CLI.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isProviderModel,
  isRecord,
  loadAgentsConfig,
  splitProviderModel,
  type AgentsSettings,
} from "./agents-config";

/** The provider's key: the OPENCODE_API_KEY secret, which only the agent step's env holds. */
export const OPENCODE_API_KEY_REF = "{env:OPENCODE_API_KEY}";

/** The npm package opencode loads for a custom OpenAI-compatible provider. */
export const OPENAI_COMPATIBLE_NPM = "@ai-sdk/openai-compatible";

type Json = Record<string, unknown>;

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

const isDir = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

/**
 * The plugin's skill folders: the `skills` paths its marketplace entry or plugin.json declares
 * (relative to the plugin root), else its `skills/` folder. A declared list replaces the default,
 * so a plugin that lists its skills to leave out unfinished ones keeps them out.
 */
const skillDirsOf = (root: string, entry: Json): string[] => {
  const manifest = readJson(path.join(root, ".claude-plugin", "plugin.json"));
  const declared = entry.skills ?? (isRecord(manifest) ? manifest.skills : undefined);
  const paths = typeof declared === "string" ? [declared] : Array.isArray(declared) ? declared : ["skills"];
  return paths
    .filter((value): value is string => typeof value === "string")
    .map((value) => path.resolve(root, value))
    .filter(isDir);
};

/**
 * The skill folders of every plugin enabled in `<claudeDir>/settings.json`, as `claude-plugins`
 * installs them: each `<plugin>@<marketplace>` key names a marketplace (its location from
 * plugins/known_marketplaces.json, else plugins/marketplaces/<name>), whose manifest gives the
 * plugin's source folder. opencode does not scan ~/.claude/plugins itself. A plugin whose source
 * is not on disk (a git or GitHub source Claude Code would fetch itself) is reported and skipped.
 */
export const pluginSkillDirs = (claudeDir: string, warn: (message: string) => void = console.warn): string[] => {
  const settings = readJson(path.join(claudeDir, "settings.json"));
  const enabled = isRecord(settings) && isRecord(settings.enabledPlugins) ? settings.enabledPlugins : {};
  const known = readJson(path.join(claudeDir, "plugins", "known_marketplaces.json"));
  const dirs: string[] = [];
  for (const [key, on] of Object.entries(enabled)) {
    if (on !== true) continue;
    const at = key.lastIndexOf("@");
    const [plugin, marketplace] = [key.slice(0, at), key.slice(at + 1)];
    if (at <= 0 || !marketplace) {
      warn(`opencode: skipping enabled plugin "${key}": not <plugin>@<marketplace>`);
      continue;
    }
    const knownEntry = isRecord(known) ? known[marketplace] : undefined;
    const location = isRecord(knownEntry) && typeof knownEntry.installLocation === "string"
      ? knownEntry.installLocation
      : path.join(claudeDir, "plugins", "marketplaces", marketplace);
    const manifest = readJson(path.join(location, ".claude-plugin", "marketplace.json"));
    const entry = isRecord(manifest) && Array.isArray(manifest.plugins)
      ? manifest.plugins.find((candidate): candidate is Json => isRecord(candidate) && candidate.name === plugin)
      : undefined;
    if (!entry) {
      warn(`opencode: skipping enabled plugin "${key}": not in the ${marketplace} marketplace manifest`);
      continue;
    }
    const source = entry.source;
    const pluginRoot = isRecord(manifest) && isRecord(manifest.metadata) && typeof manifest.metadata.pluginRoot === "string"
      ? manifest.metadata.pluginRoot
      : ".";
    let root: string | undefined;
    if (typeof source === "string") {
      root = /^\.\.?(\/|$)/.test(source) ? path.resolve(location, source) : path.resolve(location, pluginRoot, source);
    } else if (isRecord(source) && source.source === "directory" && typeof source.path === "string") {
      root = path.resolve(location, source.path);
    }
    if (!root || !isDir(root)) {
      warn(`opencode: skipping enabled plugin "${key}": its source is not on disk (${JSON.stringify(source)})`);
      continue;
    }
    for (const dir of skillDirsOf(root, entry)) if (!dirs.includes(dir)) dirs.push(dir);
  }
  return dirs;
};

/**
 * The opencode config: sharing and auto-update off, the provider `model` names keyed on the
 * OPENCODE_API_KEY secret (a custom OpenAI-compatible one when `provider` is set), and the plugin
 * skill folders. Skills in ~/.claude/skills (the vendored build-ticket and build-feature-map)
 * need no entry: opencode scans that folder itself.
 */
export const openCodeConfig = (
  settings: Pick<AgentsSettings, "model" | "provider">,
  skillDirs: readonly string[],
): Json => {
  if (!isProviderModel(settings.model)) {
    throw new Error(`opencode needs \`model\` in \`provider/model\` form, got \`${settings.model}\``);
  }
  const { provider: id, model } = splitProviderModel(settings.model);
  const provider: Json = settings.provider
    ? {
        npm: OPENAI_COMPATIBLE_NPM,
        name: settings.provider.name,
        options: { baseURL: settings.provider.baseUrl, apiKey: OPENCODE_API_KEY_REF },
        models: { [model]: { name: model } },
      }
    : { options: { apiKey: OPENCODE_API_KEY_REF } };
  return {
    $schema: "https://opencode.ai/config.json",
    share: "disabled",
    autoupdate: false,
    provider: { [id]: provider },
    ...(skillDirs.length > 0 ? { skills: { paths: [...skillDirs] } } : {}),
  };
};

const isCli = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  const { fail } = await import("./common");
  try {
    const target = process.argv[2];
    if (!target) throw new Error("usage: opencode-config.ts <output file>");
    const settings = loadAgentsConfig();
    if (settings.harness !== "opencode") throw new Error(`harness is ${settings.harness}, not opencode`);
    // A skipped plugin leaves opencode without skills the prompts name, so annotate the run.
    const skillDirs = pluginSkillDirs(path.join(os.homedir(), ".claude"), (message) =>
      console.log(`::warning title=opencode plugin skipped::${message}`));
    fs.writeFileSync(target, `${JSON.stringify(openCodeConfig(settings, skillDirs), null, 2)}\n`);
    console.log(
      `opencode config: provider ${splitProviderModel(settings.model).provider}${settings.provider ? ` (custom, ${settings.provider.baseUrl})` : ""}, ` +
        `${skillDirs.length} plugin skill folder(s):\n${skillDirs.map((dir) => `  ${dir}`).join("\n")}`,
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
