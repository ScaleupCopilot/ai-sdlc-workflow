// A consumer repo's agent settings, from its `.agents/` folder on the default branch.
//
// resolve-config.ts reads `.agents/config.yaml` and `.agents/CODING_STANDARDS.md` from the default
// branch's git objects and writes the result to AGENTS_CONFIG_FILE. The workflow then copies that
// into a root-owned directory and points AGENTS_CONFIG_DIR at it, so no PR code can change it.
// Agent scripts read it here. This module must not import `yaml`: the agents load it, and only
// the resolver needs the parser (parse-agents-config.ts).
import * as fs from "node:fs";
import * as path from "node:path";

export const DEFAULT_MODEL = "claude-opus-4-8";

/** The agent harnesses a repo can choose in `harness:`. Default `claude`. */
export const HARNESS_NAMES = ["claude", "opencode"] as const;
export type Harness = (typeof HARNESS_NAMES)[number];

export const isHarness = (value: unknown): value is Harness =>
  typeof value === "string" && (HARNESS_NAMES as readonly string[]).includes(value);

/**
 * Whether a model name is in opencode's `provider/model` form: a non-empty provider segment,
 * a `/`, and a non-empty model segment. The Claude harness takes a bare model name, but
 * opencode routes through a provider, so it needs both parts.
 */
export const isProviderModel = (value: string): boolean => /^[^/]+\/.+$/.test(value);

/** A `provider/model` name split at its first `/`; the model part may hold further slashes. */
export const splitProviderModel = (value: string): { provider: string; model: string } => {
  const slash = value.indexOf("/");
  return { provider: value.slice(0, slash), model: value.slice(slash + 1) };
};

/** A plain object: not null, not an array. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The default plugin set, installed by every agent except feature-map (which installs its own skill). */
export const DEFAULT_PLUGINS: readonly string[] = [
  "@MoxyWolfLLC/moxywolf-plugins/ponytail",
  "@EveryInc/every-marketplace/compound-engineering",
  "@anthropics/claude-plugins-official/context7",
  "@mattpocock/mattpocock/mattpocock-skills",
];

/** The base branch when no resolved config exists and BASE_BRANCH is unset. */
export const DEFAULT_BASE_BRANCH = "main";

/** The resolver's output, read by the agent scripts. */
export const AGENTS_CONFIG_FILE = "agents-config.json";

/** The resolver's copy of the default branch's `.agents/CODING_STANDARDS.md`. */
export const CODING_STANDARDS_COPY = "agents-coding-standards.md";

/**
 * A custom OpenAI-compatible provider for opencode (`provider:` in `.agents/config.yaml`). Its id
 * is the provider segment of `model`, and its key is always the OPENCODE_API_KEY secret.
 */
export interface OpenCodeProvider {
  readonly name: string;
  /** The provider's OpenAI-compatible endpoint, always https. */
  readonly baseUrl: string;
}

/** Whether a custom provider's base URL is an absolute https URL. */
export const isHttpsUrl = (value: string): boolean => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

/** The settings `.agents/config.yaml` can set, with defaults applied. */
export interface AgentsSettings {
  /** Command that installs the project's dependencies; null runs no project install. */
  readonly setup: string | null;
  /** The agent harness. `opencode` requires `model` in `provider/model` form. */
  readonly harness: Harness;
  readonly model: string;
  readonly plugins: readonly string[];
  readonly brain: boolean;
  /** A custom provider for opencode; null uses a provider opencode knows by name. */
  readonly provider: OpenCodeProvider | null;
}

/** Everything the resolver writes: the settings plus facts about the repo. */
export interface ResolvedAgentsConfig extends AgentsSettings {
  readonly baseBranch: string;
  /**
   * Absolute path of the coding-standards copy, or null when the repo has none. In the JSON file
   * it is stored as CODING_STANDARDS_COPY and resolved against the directory the file is read
   * from, because the workflow moves the resolver's output to a root-owned directory.
   */
  readonly codingStandardsFile: string | null;
}

export const defaultSettings = (): AgentsSettings => ({
  setup: null,
  harness: "claude",
  model: DEFAULT_MODEL,
  plugins: [...DEFAULT_PLUGINS],
  brain: true,
  provider: null,
});

/**
 * Where the resolved config lives: AGENTS_CONFIG_DIR, the root-owned directory the workflow
 * copies the resolver's output into. Undefined when the workflow runs no resolver. There is no
 * fallback to OUTPUT_DIR, because PR code can write there.
 */
export const agentsConfigDir = (env: NodeJS.ProcessEnv = process.env): string | undefined =>
  env.AGENTS_CONFIG_DIR || undefined;

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const checkResolved = (value: unknown, dir: string): ResolvedAgentsConfig => {
  const bad = (field: string) =>
    new Error(`${AGENTS_CONFIG_FILE}: \`${field}\` has the wrong type`);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${AGENTS_CONFIG_FILE} must hold a JSON object`);
  }
  const record = value as Record<string, unknown>;
  if (record.setup !== null && !isNonEmptyString(record.setup)) throw bad("setup");
  if (!isHarness(record.harness)) throw bad("harness");
  if (!isNonEmptyString(record.model)) throw bad("model");
  if (record.harness === "opencode" && !isProviderModel(record.model)) {
    throw new Error(
      `${AGENTS_CONFIG_FILE}: \`model\` must be in \`provider/model\` form when \`harness\` is opencode (for example \`anthropic/claude-opus-4-8\`)`,
    );
  }
  if (!Array.isArray(record.plugins) || !record.plugins.every(isNonEmptyString)) {
    throw bad("plugins");
  }
  if (typeof record.brain !== "boolean") throw bad("brain");
  let provider: OpenCodeProvider | null = null;
  if (record.provider !== null) {
    const value = record.provider;
    if (!isRecord(value) || !isNonEmptyString(value.name) || typeof value.baseUrl !== "string" ||
        !isHttpsUrl(value.baseUrl)) {
      throw bad("provider");
    }
    provider = { name: value.name, baseUrl: value.baseUrl };
  }
  if (!isNonEmptyString(record.baseBranch)) throw bad("baseBranch");
  if (record.codingStandardsFile !== null && record.codingStandardsFile !== CODING_STANDARDS_COPY) {
    throw bad("codingStandardsFile");
  }
  return {
    setup: record.setup,
    harness: record.harness,
    model: record.model,
    plugins: [...record.plugins],
    brain: record.brain,
    provider,
    baseBranch: record.baseBranch,
    codingStandardsFile:
      record.codingStandardsFile === null ? null : path.join(dir, CODING_STANDARDS_COPY),
  };
};

/**
 * Reads the resolved config from `dir`. With no `dir` (the workflow runs no resolver), returns
 * the defaults with the base branch from BASE_BRANCH, else DEFAULT_BASE_BRANCH. With a `dir`,
 * the file must be there: a missing file means the workflow is miswired, so it fails rather
 * than silently running with the defaults.
 */
export const readAgentsConfig = (
  dir: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedAgentsConfig => {
  if (!dir) {
    return {
      ...defaultSettings(),
      baseBranch: env.BASE_BRANCH || DEFAULT_BASE_BRANCH,
      codingStandardsFile: null,
    };
  }
  const file = path.join(dir, AGENTS_CONFIG_FILE);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    throw new Error(
      `AGENTS_CONFIG_DIR is set but ${file} could not be read (${(error as Error).message}); the resolve-config step must run first`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${AGENTS_CONFIG_FILE} is not valid JSON`);
  }
  return checkResolved(parsed, dir);
};

/**
 * The `{{PROJECT_DOCS}}` prompt argument: the docs an agent should read. The conventions are
 * listed "if present"; the coding standards appear only when the default branch has them.
 */
export const projectDocs = (config: ResolvedAgentsConfig): string =>
  [
    "- `CONTEXT.md`, if present",
    "- `docs/adr/`, if present and relevant",
    "- `docs/plans/`, if present and relevant",
    ...(config.codingStandardsFile
      ? [
          `- \`${config.codingStandardsFile}\`: the project's coding standards (its \`.agents/CODING_STANDARDS.md\` on \`${config.baseBranch}\`)`,
        ]
      : []),
  ].join("\n");

/** The `{{BRAIN_NOTE}}` prompt argument: a line about the `brain` CLI, or "" when brain is off. */
export const brainNote = (config: ResolvedAgentsConfig): string =>
  config.brain
    ? "- You may read brain context with the `brain` CLI. Do not write brain content in this run, since the path fence forbids it."
    : "";

let cached: ResolvedAgentsConfig | undefined;

/** The resolved config for this run, read once so later edits to the file can't change it. */
export const loadAgentsConfig = (): ResolvedAgentsConfig => {
  cached ??= readAgentsConfig(agentsConfigDir());
  return cached;
};
