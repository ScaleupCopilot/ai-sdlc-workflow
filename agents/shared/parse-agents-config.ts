// Parses and checks `.agents/config.yaml`. Only resolve-config.ts imports this, so the agents
// themselves never load the `yaml` package.
import { parse } from "yaml";
import {
  AGENT_SKILLS_PLUGIN,
  HARNESS_NAMES,
  defaultSettings,
  isHarness,
  isHttpsUrl,
  isNonEmptyString,
  isProviderModel,
  isRecord,
  mergePlugins,
  parsePluginEntry,
  PLUGIN_ENTRY_FORMAT,
  splitProviderModel,
  type AgentsSettings,
  type OpenCodeProvider,
  type PluginEntry,
} from "./agents-config";
import { REPO_SKILLS_PLUGIN } from "./repo-skills";

const FILE = "`.agents/config.yaml`";
const KEYS = ["setup", "harness", "model", "plugins", "brain", "agents", "provider"] as const;
const PROVIDER_KEYS = ["name", "base_url"] as const;

/**
 * The agents a repo can choose in `agents:`, one per wrapper workflow. Only the setup command
 * (`setup/`) acts on the list; the resolver just checks it, so a typo fails here too.
 */
export const AGENT_NAMES = [
  "plan",
  "implement",
  "bug-fix",
  "implement-pr",
  "review",
  "verify",
  "update-branch",
  "feature-map",
  "triage",
] as const;

const invalid = (message: string): Error => new Error(`${FILE}: ${message}`);

const nonEmptyString = (value: unknown, field: string): string => {
  if (!isNonEmptyString(value)) {
    throw invalid(`\`${field}\` must be a non-empty string`);
  }
  return value;
};

/**
 * The former default plugin IDs (the old `@owner/marketplace/plugin` registry form) and the
 * entry that replaces each, so the error for one can print the exact line to use.
 */
export const LEGACY_PLUGIN_IDS: Readonly<Record<string, string>> = {
  "@EveryInc/every-marketplace/compound-engineering": "EveryInc/compound-engineering-plugin:compound-engineering",
  "@mattpocock/mattpocock/mattpocock-skills": "mattpocock/skills:mattpocock-skills",
  "@MoxyWolfLLC/moxywolf-plugins/ponytail": "MoxyWolfLLC/moxywolf-plugins:ponytail",
  "@anthropics/claude-plugins-official/context7": "anthropics/claude-plugins-official:context7",
};

const FORMAT_HINT =
  `Write each entry as \`${PLUGIN_ENTRY_FORMAT}\`, for example ` +
  "`EveryInc/compound-engineering-plugin:compound-engineering`";

/** One `plugins:` string, parsed; an old registry ID or any other form fails with the new form. */
const parsePluginItem = (value: unknown, index: number): PluginEntry => {
  const field = `plugins[${index}]`;
  const text = nonEmptyString(value, field).trim();
  const entry = parsePluginEntry(text);
  if (entry?.plugin === AGENT_SKILLS_PLUGIN || entry?.plugin === REPO_SKILLS_PLUGIN) {
    throw invalid(
      `\`${field}\`: the plugin name \`${entry.plugin}\` is reserved for the skills the workflow installs itself. Remove the line.`,
    );
  }
  if (entry) return entry;
  const replacement = LEGACY_PLUGIN_IDS[text];
  if (replacement) {
    const plugin = replacement.slice(replacement.indexOf(":") + 1);
    throw invalid(
      `\`${field}\`: \`${text}\` is an old plugin ID. Replace the line with:\n  - ${replacement}\n` +
        `(\`${plugin}\` is installed by default, so you can also delete the line.)`,
    );
  }
  const kind = text.startsWith("@") ? "an old plugin ID, which is no longer accepted" : "not a plugin entry";
  throw invalid(`\`${field}\`: \`${text}\` is ${kind}. ${FORMAT_HINT}`);
};

/**
 * A custom OpenAI-compatible provider: `base_url` (https) and an optional display `name`, which
 * defaults to the provider segment of `model` (the provider's id). The key always comes from the
 * OPENCODE_API_KEY secret, so the file names no key variable.
 */
const parseProvider = (value: unknown, model: string): OpenCodeProvider => {
  if (!isRecord(value)) {
    throw invalid("`provider` must be a mapping with `base_url` (and optionally `name`)");
  }
  const record = value;
  for (const key of Object.keys(record)) {
    if (!(PROVIDER_KEYS as readonly string[]).includes(key)) {
      throw invalid(`unknown key \`provider.${key}\` (allowed: ${PROVIDER_KEYS.join(", ")})`);
    }
  }
  const baseUrl = nonEmptyString(record.base_url, "provider.base_url");
  if (!isHttpsUrl(baseUrl)) throw invalid("`provider.base_url` must be an https:// URL");
  const name = "name" in record ? nonEmptyString(record.name, "provider.name") : splitProviderModel(model).provider;
  return { name, baseUrl };
};

/**
 * Turns the file's text into settings, with defaults for missing keys. `null` means the file
 * does not exist. Throws an error naming the bad field; unknown keys are errors, so a typo
 * such as `modle` fails instead of silently using the default.
 */
export const parseAgentsConfig = (text: string | null): AgentsSettings => {
  const settings = defaultSettings();
  if (text === null) return settings;

  let doc: unknown;
  try {
    doc = parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw invalid(`not valid YAML (${reason})`);
  }
  if (doc === null || doc === undefined) return settings;
  if (typeof doc !== "object" || Array.isArray(doc)) {
    throw invalid("must be a mapping of settings, such as `model: <name>`");
  }

  const record = doc as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(KEYS as readonly string[]).includes(key)) {
      throw invalid(`unknown key \`${key}\` (allowed: ${KEYS.join(", ")})`);
    }
  }

  // `plugins:` lists extras; the required plugins are always added (mergePlugins).
  let plugins = settings.plugins;
  if ("plugins" in record) {
    if (!Array.isArray(record.plugins)) {
      throw invalid(`\`plugins\` must be a list of plugin entries (\`${PLUGIN_ENTRY_FORMAT}\`)`);
    }
    const seen = new Set<string>();
    const extras = record.plugins.map((value, index) => {
      const entry = parsePluginItem(value, index);
      if (seen.has(entry.plugin)) {
        throw invalid(`\`plugins[${index}]\`: plugin \`${entry.plugin}\` is listed more than once`);
      }
      seen.add(entry.plugin);
      return entry;
    });
    plugins = mergePlugins(extras);
  }

  if ("agents" in record) {
    if (!Array.isArray(record.agents)) {
      throw invalid("`agents` must be a list of agent names");
    }
    const seen = new Set<string>();
    record.agents.forEach((entry, index) => {
      const name = nonEmptyString(entry, `agents[${index}]`);
      if (!(AGENT_NAMES as readonly string[]).includes(name)) {
        throw invalid(`\`agents[${index}]\`: \`${name}\` is not an agent (allowed: ${AGENT_NAMES.join(", ")})`);
      }
      if (seen.has(name)) throw invalid(`\`agents[${index}]\`: \`${name}\` is listed more than once`);
      seen.add(name);
    });
  }

  if ("brain" in record && typeof record.brain !== "boolean") {
    throw invalid("`brain` must be true or false");
  }

  let harness = settings.harness;
  if ("harness" in record) {
    if (!isHarness(record.harness)) {
      throw invalid(`\`harness\` must be one of: ${HARNESS_NAMES.join(", ")}`);
    }
    harness = record.harness;
  }

  const model = "model" in record ? nonEmptyString(record.model, "model") : settings.model;
  // opencode routes through a provider, so it needs an explicit `provider/model`. The Claude
  // default does not count: a `model` key must be present in the file and in `provider/model` form.
  if (harness === "opencode") {
    if (!("model" in record)) {
      throw invalid(
        "`harness: opencode` requires an explicit `model` in `provider/model` form (for example `anthropic/claude-opus-4-8`)",
      );
    }
    if (!isProviderModel(model)) {
      throw invalid(
        "`model` must be in `provider/model` form when `harness` is opencode (for example `anthropic/claude-opus-4-8`)",
      );
    }
  }

  let provider: OpenCodeProvider | null = null;
  if ("provider" in record) {
    if (harness !== "opencode") throw invalid("`provider` only applies when `harness` is opencode");
    provider = parseProvider(record.provider, model);
  }

  return {
    setup: "setup" in record ? nonEmptyString(record.setup, "setup") : settings.setup,
    harness,
    model,
    plugins,
    brain: "brain" in record ? (record.brain as boolean) : settings.brain,
    provider,
  };
};
