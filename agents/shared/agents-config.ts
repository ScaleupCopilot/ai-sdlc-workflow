// A consumer repo's agent settings, from its `.agents/` folder on the default branch.
//
// resolve-config.ts reads `.agents/config.yaml` and `.agents/CODING_STANDARDS.md` from the default
// branch's git objects and writes the result to AGENTS_CONFIG_FILE. The workflow then copies that
// into a root-owned directory and points AGENTS_CONFIG_DIR at it, so no PR code can change it.
// Agent scripts read it here. This module must not import `yaml`: the agents load it, and only
// the resolver needs the parser (parse-agents-config.ts).
import * as fs from "node:fs";
import * as path from "node:path";
import type { PromptId } from "./prompts";
import type { RequiredSkill } from "./required-skills";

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

/**
 * One `plugins:` entry: a plugin from a public GitHub marketplace repo (one with
 * `.claude-plugin/marketplace.json`), at an optional git ref. Written in config as
 * `<owner>/<repo>:<plugin>[@<ref>]`; the ref is a branch, tag or full SHA, and null means the
 * repo's default branch.
 */
export interface PluginEntry {
  /** `<owner>/<repo>` on GitHub. */
  readonly repo: string;
  /** The plugin's name in the marketplace manifest. */
  readonly plugin: string;
  readonly ref: string | null;
}

/**
 * The plugin the install step generates from the local skills (install-plugins.ts). A `plugins:`
 * entry may not use the name.
 */
export const AGENT_SKILLS_PLUGIN = "agent-skills";

/** The plugin the install step generates from the consumer repo's own skills (repo-skills.ts). */
export const REPO_SKILLS_PLUGIN = "repo-skills";

/** Plugin names the install step generates itself, so a `plugins:` entry may not use them. */
export const GENERATED_PLUGINS: readonly string[] = [AGENT_SKILLS_PLUGIN, REPO_SKILLS_PLUGIN];

/** The vendored skills (this repo's skills/) an agent can select into AGENT_SKILLS_PLUGIN. */
export const VENDORED_SKILLS = ["build-ticket", "build-feature-map", "find-docs"] as const;

/**
 * True when AGENT_SKILLS_PLUGIN already holds a skill of this name: a vendored skill, or, with
 * brain on, a `brain-*` skill from the brain checkout.
 */
export const isAgentSkillsName = (name: string, brain: boolean): boolean =>
  (VENDORED_SKILLS as readonly string[]).includes(name) || (brain && name.startsWith("brain-"));

/** How an entry is written, for error messages and docs. */
export const PLUGIN_ENTRY_FORMAT = "<owner>/<repo>:<plugin>[@<ref>]";

// Owner: GitHub's rules (letters, digits, inner hyphens). Repo and plugin: letters, digits, `.`,
// `_`, `-`. Ref: the same plus `/`, not starting with `-` or `/`. Kept narrow because later
// steps pass these to git and use them in paths.

/** Regex source for a plugin name, unanchored. */
export const PLUGIN_NAME_PATTERN = String.raw`[A-Za-z0-9._-]+`;
/** Regex source for `<owner>/<repo>`, unanchored. */
export const PLUGIN_REPO_PATTERN = String.raw`[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+`;
const PLUGIN_ENTRY = new RegExp(String.raw`^(${PLUGIN_REPO_PATTERN}):(${PLUGIN_NAME_PATTERN})(?:@([A-Za-z0-9._][A-Za-z0-9._/-]*))?$`);

/** Parses `<owner>/<repo>:<plugin>[@<ref>]`, or returns null when the text is not in that form. */
export const parsePluginEntry = (text: string): PluginEntry | null => {
  const match = PLUGIN_ENTRY.exec(text);
  if (!match) return null;
  const [, repo, plugin, ref] = match;
  const parts = [...repo.split("/"), plugin, ...(ref ? ref.split("/") : [])];
  if (parts.some((part) => part === "." || part === ".." || part === "") || ref?.includes("..")) return null;
  return { repo, plugin, ref: ref ?? null };
};

/** How a skill is written in a prompt's `config.yaml`, for error messages and docs. */
export const SKILL_REF_FORMAT = "<plugin>:<skill>";

const SKILL_REF = new RegExp(String.raw`^(${PLUGIN_NAME_PATTERN}):(${PLUGIN_NAME_PATTERN})$`);

/** Parses `<plugin>:<skill>`, or returns null when the text is not in that form. */
export const parseSkillRef = (text: string): RequiredSkill | null => {
  const match = SKILL_REF.exec(text);
  if (!match) return null;
  const [, plugin, skill] = match;
  if ([plugin, skill].some((part) => part === "." || part === "..")) return null;
  return { plugin, skill };
};

/** An entry in its config form, `<owner>/<repo>:<plugin>[@<ref>]`. */
export const formatPluginEntry = (entry: PluginEntry): string =>
  `${entry.repo}:${entry.plugin}${entry.ref ? `@${entry.ref}` : ""}`;

/**
 * The plugins the central prompts depend on, installed for the agents whose prompts use them
 * (agent-plugins.ts) whatever `plugins:` says. A `plugins:` entry with the same plugin name
 * replaces one (its repo and ref). Central entries pin a full SHA.
 */
export const REQUIRED_PLUGINS: readonly PluginEntry[] = [
  { repo: "EveryInc/compound-engineering-plugin", plugin: "compound-engineering", ref: "2797c4f322fdd0a11a7f3b1087599fa84442f084" },
  { repo: "mattpocock/skills", plugin: "mattpocock-skills", ref: "6634aff3416b6cd9cc6ac825ab68349096ff35eb" },
  { repo: "MoxyWolfLLC/moxywolf-plugins", plugin: "ponytail", ref: "9f66b3cd5801434d1862e5fc2026bfae3db81b8a" },
];

/**
 * The extra plugins when `.agents/config.yaml` has no `plugins:` key. None: Context7 comes as the
 * vendored find-docs skill in agent-skills, which works on every harness, rather than as the
 * claude-only context7 MCP plugin. A consumer may still list that plugin as an extra.
 */
export const DEFAULT_PLUGINS: readonly PluginEntry[] = [];

/**
 * The plugins to install: REQUIRED_PLUGINS, each replaced in place by an extra with the same
 * plugin name, then the other extras in order. The extras must not repeat a plugin name.
 */
export const mergePlugins = (extras: readonly PluginEntry[]): PluginEntry[] => {
  const byName = new Map(extras.map((entry) => [entry.plugin, entry]));
  const required = REQUIRED_PLUGINS.map((entry) => byName.get(entry.plugin) ?? entry);
  const requiredNames = new Set(REQUIRED_PLUGINS.map((entry) => entry.plugin));
  return [...required, ...extras.filter((entry) => !requiredNames.has(entry.plugin))];
};

/**
 * What a consumer adds for one prompt in `.agents/prompts/<id>/config.yaml`: plugins installed for
 * that agent only (a name already in the list replaces that entry for this agent), and skills the
 * prompt requires, checked before the run and named in its "Required skills" block.
 */
export interface PromptAdditions {
  readonly plugins: readonly PluginEntry[];
  readonly skills: readonly RequiredSkill[];
}

/** The consumer's additions by prompt id; an id without a `config.yaml` has no entry. */
export type PromptAdditionsMap = Readonly<Partial<Record<PromptId, PromptAdditions>>>;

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
  /** The plugins to install: REQUIRED_PLUGINS merged with the repo's extras (mergePlugins). */
  readonly plugins: readonly PluginEntry[];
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
  /** The consumer's per-prompt additions (`.agents/prompts/<id>/config.yaml`). */
  readonly prompts: PromptAdditionsMap;
  /**
   * The agent-skills skills the repo committed copies of. The resolver skips those copies, so
   * every agent installs the workflow's copy in their place.
   */
  readonly repoSkillCopies: readonly string[];
}

export const defaultSettings = (): AgentsSettings => ({
  setup: null,
  harness: "claude",
  model: DEFAULT_MODEL,
  plugins: mergePlugins(DEFAULT_PLUGINS),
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

/** Resolved per-prompt additions: each a plugin list and a list of `{ plugin, skill }`. */
const checkResolvedPrompts = (value: unknown): PromptAdditionsMap | null => {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const result: Partial<Record<string, PromptAdditions>> = {};
  for (const [id, additions] of Object.entries(value)) {
    if (!/^[a-z][a-z-]*$/.test(id) || !isRecord(additions) || Object.keys(additions).length !== 2) return null;
    const plugins = checkPlugins(additions.plugins);
    if (!plugins || !Array.isArray(additions.skills)) return null;
    const skills: RequiredSkill[] = [];
    for (const item of additions.skills) {
      if (!isRecord(item) || Object.keys(item).length !== 2 || typeof item.plugin !== "string" || typeof item.skill !== "string") return null;
      const parsed = parseSkillRef(`${item.plugin}:${item.skill}`);
      if (!parsed || parsed.plugin !== item.plugin || parsed.skill !== item.skill) return null;
      skills.push(parsed);
    }
    result[id] = { plugins, skills };
  }
  return result as PromptAdditionsMap;
};

/** Resolved repo skill copies: unique skill names. */
const checkRepoSkillCopies = (value: unknown): string[] | null => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const names = new Set<string>();
  for (const name of value) {
    if (typeof name !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(name) || names.has(name)) return null;
    names.add(name);
  }
  return [...names];
};

/** A resolved plugin list: entries that round-trip through the config form, names unique. */
const checkPlugins = (value: unknown): PluginEntry[] | null => {
  if (!Array.isArray(value)) return null;
  const names = new Set<string>();
  const entries: PluginEntry[] = [];
  for (const item of value) {
    if (!isRecord(item) || Object.keys(item).length !== 3) return null;
    const { repo, plugin, ref } = item;
    if (typeof repo !== "string" || typeof plugin !== "string" || (ref !== null && typeof ref !== "string")) {
      return null;
    }
    const entry = { repo, plugin, ref };
    const parsed = parsePluginEntry(formatPluginEntry(entry));
    if (!parsed || parsed.repo !== repo || parsed.plugin !== plugin || parsed.ref !== ref || names.has(plugin)) {
      return null;
    }
    names.add(plugin);
    entries.push(parsed);
  }
  return entries;
};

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
  const plugins = checkPlugins(record.plugins);
  if (!plugins) throw bad("plugins");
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
  const prompts = checkResolvedPrompts(record.prompts);
  if (!prompts) throw bad("prompts");
  const repoSkillCopies = checkRepoSkillCopies(record.repoSkillCopies);
  if (!repoSkillCopies) throw bad("repoSkillCopies");
  if (record.codingStandardsFile !== null && record.codingStandardsFile !== CODING_STANDARDS_COPY) {
    throw bad("codingStandardsFile");
  }
  return {
    setup: record.setup,
    harness: record.harness,
    model: record.model,
    plugins,
    brain: record.brain,
    provider,
    baseBranch: record.baseBranch,
    codingStandardsFile:
      record.codingStandardsFile === null ? null : path.join(dir, CODING_STANDARDS_COPY),
    prompts,
    repoSkillCopies,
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
      prompts: {},
      repoSkillCopies: [],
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

/** `dir`'s resolved config, or null when there is no `dir` or the dir has none (a prompt-only config dir, as in tests). */
const readResolvedIfPresent = (dir: string | undefined): ResolvedAgentsConfig | null =>
  dir && fs.existsSync(path.join(dir, AGENTS_CONFIG_FILE)) ? readAgentsConfig(dir) : null;

/** The per-prompt additions in `dir`'s resolved config; none without one. resolvePrompt() reads it. */
export const readPromptAdditions = (dir: string | undefined): PromptAdditionsMap =>
  readResolvedIfPresent(dir)?.prompts ?? {};

/** The repo skill copies in `dir`'s resolved config; none without one. */
export const readRepoSkillCopies = (dir: string | undefined): readonly string[] =>
  readResolvedIfPresent(dir)?.repoSkillCopies ?? [];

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
