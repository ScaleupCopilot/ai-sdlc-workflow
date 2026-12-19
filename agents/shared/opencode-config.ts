// The root-owned opencode config for a `harness: opencode` run. The agent job runs this before it
// drops sudo, then installs the file root-owned as /etc/opencode/opencode.json, which opencode
// reads last (its managed config), so no user, env or project config can override what it sets:
//
//   agent-tsx agents/shared/opencode-config.ts "$RUNNER_TEMP/opencode.json"
//
// The settings come from AGENTS_CONFIG_DIR (the default branch's `.agents/`, root-owned), and the
// skill folders from the plugin manifest the install step wrote (AGENT_PLUGINS_DIR, default
// /opt/agent-plugins, root-owned); a missing or malformed manifest fails. Key names follow
// opencode 1.19.x (`provider`, `options`, `share`, `autoupdate`, `skills.paths`); its newer docs
// use other names that 1.19.x silently ignores, so match these to the pinned CLI.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isProviderModel,
  loadAgentsConfig,
  splitProviderModel,
  type AgentsSettings,
} from "./agents-config";
import { agentPluginsDir, type PluginManifest, readPluginManifest } from "./plugin-manifest";

/** The provider's key: the OPENCODE_API_KEY secret, which only the agent step's env holds. */
export const OPENCODE_API_KEY_REF = "{env:OPENCODE_API_KEY}";

/** The npm package opencode loads for a custom OpenAI-compatible provider. */
export const OPENAI_COMPATIBLE_NPM = "@ai-sdk/openai-compatible";

type Json = Record<string, unknown>;

/**
 * The skill folders of every installed plugin, in manifest order, for opencode's `skills.paths`.
 * A plugin with no skill folders (an MCP-only one such as context7) adds nothing, with a notice.
 */
export const manifestSkillDirs = (
  manifest: PluginManifest,
  notice: (message: string) => void = console.log,
): string[] => {
  const dirs: string[] = [];
  for (const plugin of manifest.plugins) {
    if (plugin.skillDirs.length === 0) {
      notice(`opencode: plugin ${plugin.name} has no skills; nothing added to skills.paths`);
      continue;
    }
    for (const dir of plugin.skillDirs) if (!dirs.includes(dir)) dirs.push(dir);
  }
  return dirs;
};

/**
 * The opencode config: sharing and auto-update off, the provider `model` names keyed on the
 * OPENCODE_API_KEY secret (a custom OpenAI-compatible one when `provider` is set), and the plugin
 * skill folders (manifestSkillDirs), the vendored skills among them in the agent-skills plugin.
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
    const skillDirs = manifestSkillDirs(readPluginManifest(agentPluginsDir()), (message) =>
      console.log(`::notice title=opencode plugin without skills::${message}`));
    fs.writeFileSync(target, `${JSON.stringify(openCodeConfig(settings, skillDirs), null, 2)}\n`);
    console.log(
      `opencode config: provider ${splitProviderModel(settings.model).provider}${settings.provider ? ` (custom, ${settings.provider.baseUrl})` : ""}, ` +
        `${skillDirs.length} plugin skill folder(s):\n${skillDirs.map((dir) => `  ${dir}`).join("\n")}`,
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
