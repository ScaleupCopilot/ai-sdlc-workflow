// Parses and checks `.agents/config.yaml`. Only resolve-config.ts imports this, so the agents
// themselves never load the `yaml` package.
import { parse } from "yaml";
import { defaultSettings, type AgentsSettings } from "./agents-config";

const FILE = "`.agents/config.yaml`";
const KEYS = ["setup", "model", "plugins", "brain"] as const;

const invalid = (message: string): Error => new Error(`${FILE}: ${message}`);

const nonEmptyString = (value: unknown, field: string): string => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw invalid(`\`${field}\` must be a non-empty string`);
  }
  return value;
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

  let plugins = settings.plugins;
  if ("plugins" in record) {
    if (!Array.isArray(record.plugins)) {
      throw invalid("`plugins` must be a list of plugin names");
    }
    plugins = record.plugins.map((entry, index) => nonEmptyString(entry, `plugins[${index}]`));
  }

  if ("brain" in record && typeof record.brain !== "boolean") {
    throw invalid("`brain` must be true or false");
  }

  return {
    setup: "setup" in record ? nonEmptyString(record.setup, "setup") : settings.setup,
    model: "model" in record ? nonEmptyString(record.model, "model") : settings.model,
    plugins,
    brain: "brain" in record ? (record.brain as boolean) : settings.brain,
  };
};
