// Per-repo prompt overrides.
//
// A consumer repo may add `.agents/prompts/<id>/prompt.md` (replaces the central task prompt)
// and/or `.agents/prompts/<id>/append.md` (added after it under APPEND_HEADING). resolve-config.ts
// reads them from the default branch's git objects and writes them flat, as overrideFileName(),
// next to agents-config.json. The workflow copies them into the root-owned AGENTS_CONFIG_DIR.
// Agent scripts call resolvePrompt() to build the prompt sandcastle runs. Extraction prompts are
// never overridable: they are tied to the output schemas.
//
// Like agents-config.ts, this module is loaded by the agents and must not import `yaml`.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { agentsConfigDir, loadAgentsConfig, readPromptAdditions, type Harness } from "./agents-config";
import { readRepoSkillsFile, repoSkillsBlock } from "./repo-skills";
import { promptSkills, requiredSkillsBlock } from "./required-skills";

/** The agents/ folder, which the central prompt paths are relative to. */
const AGENTS_DIR = path.join(import.meta.dirname, "..");

/** Each overridable task prompt, by the folder name a consumer uses under `.agents/prompts/`. */
const CENTRAL_PROMPTS = {
  implement: "implement/prompt.md",
  "bug-fix": "bug-fix/prompt.md",
  review: "review/prompt.md",
  verify: "verify/prompt.md",
  "implement-pr": "implement-pr/prompt.md",
  "update-branch": "update-branch/prompt.md",
  plan: "plan/prompt.md",
  "feature-map": "feature-map/prompt.md",
  "triage-format": "triage/format.prompt.md",
  "triage-dedupe": "triage/dedupe.prompt.md",
} as const;

export type PromptId = keyof typeof CENTRAL_PROMPTS;

export const PROMPT_IDS = Object.keys(CENTRAL_PROMPTS) as readonly PromptId[];

/** The files a consumer may put in `.agents/prompts/<id>/`. */
export const OVERRIDE_FILES = ["prompt.md", "append.md"] as const;

export type OverrideFile = (typeof OVERRIDE_FILES)[number];

/** Largest override file the resolver accepts. */
export const MAX_OVERRIDE_BYTES = 64 * 1024;

/** Prefix of every override file the resolver writes, so stale ones can be found and removed. */
export const OVERRIDE_FILE_PREFIX = "agent-prompt.";

/** The heading placed before appended text. */
export const APPEND_HEADING = "## Project-specific instructions";

export const isPromptId = (value: string): value is PromptId =>
  Object.hasOwn(CENTRAL_PROMPTS, value);

export const isOverrideFile = (value: string): value is OverrideFile =>
  (OVERRIDE_FILES as readonly string[]).includes(value);

/**
 * The flat name an override is stored under, in the resolver's output and in AGENTS_CONFIG_DIR.
 * Flat because the job handoff (handoff.sh) carries only top-level files.
 */
export const overrideFileName = (id: PromptId, file: OverrideFile): string =>
  `${OVERRIDE_FILE_PREFIX}${id}.${file}`;

/** Where the consumer writes an override, for messages. */
export const consumerOverridePath = (id: PromptId, file: OverrideFile): string =>
  `.agents/prompts/${id}/${file}`;

/** Absolute path of an id's central prompt in the agent code. */
export const centralPromptPath = (id: PromptId): string => {
  if (!isPromptId(id)) {
    throw new Error(`Unknown prompt id \`${id}\`. Valid ids: ${PROMPT_IDS.join(", ")}`);
  }
  return path.join(AGENTS_DIR, CENTRAL_PROMPTS[id]);
};

/** Placeholders sandcastle fills itself, whatever promptArgs the agent passes. */
const SANDCASTLE_BUILT_INS = ["SOURCE_BRANCH", "TARGET_BRANCH"] as const;

/**
 * Large placeholders renamed to `*_PATH` file-path forms (issue #30): the agent reads the value
 * from a file instead of inlining it, so a big diff/issue body can't overflow the opencode argv
 * limit. The old name keeps working for one release — an override still using it resolves and
 * warns, and the agent scripts also pass the old content value so it substitutes with the inline
 * text it was written for. Remove this map (and the dual-passed content args) next release, after
 * which an old name is just an unknown placeholder and resolvePrompt fails naming the replacement.
 */
const RENAMED_PLACEHOLDERS: Readonly<Record<string, string>> = {
  DIFF_TO_MAIN: "DIFF_PATH",
  PR_COMMENTS_JSON: "PR_COMMENTS_PATH",
  ISSUE_BODY: "ISSUE_BODY_PATH",
  ISSUE_CONTEXT: "ISSUE_CONTEXT_PATH",
};

/** The deprecated old names that resolve to `newName`. */
const oldAliasesOf = (newName: string): string[] =>
  Object.keys(RENAMED_PLACEHOLDERS).filter((old) => RENAMED_PLACEHOLDERS[old] === newName);

/** The placeholder names in a prompt, matched the way sandcastle matches them. */
export const placeholdersIn = (text: string): Set<string> =>
  new Set([...text.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map((match) => match[1]));

const readIfPresent = (file: string): string | null => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};

export interface ResolvePromptOptions {
  /** Placeholders the prompt must contain. A replacement prompt missing one fails the run. */
  readonly required: readonly string[];
  /**
   * Where the installed overrides live; defaults to AGENTS_CONFIG_DIR when the key is absent.
   * Passing `undefined` explicitly means no config dir, so only the central prompt is used.
   */
  readonly configDir?: string | undefined;
  /**
   * The harness the run uses, which decides how the "Required skills" block names each skill.
   * Defaults to the run's resolved config (loadAgentsConfig()).
   */
  readonly harness?: Harness;
}

/**
 * Builds the task prompt for `id` and returns the path of a new file holding it, for sandcastle's
 * `promptFile`. The base is the consumer's replacement `prompt.md` when installed, else the
 * central prompt. An installed `append.md` follows under APPEND_HEADING. When the consumer repo
 * has skills of its own (repo-skills.ts, installed in the config dir), a "Repository skills" block
 * naming them follows, on a replacement prompt too. The prompt then ends with a "Required skills"
 * block (required-skills.ts) naming promptSkills(): the central prompt's skills unless replaced,
 * plus the consumer's declared ones.
 * With no config dir (a workflow that runs no resolver) the central prompt is used. Overrides are
 * read only from the config dir, never OUTPUT_DIR, which PR code can write.
 */
export const resolvePrompt = (
  id: PromptId,
  options: ResolvePromptOptions,
): string => {
  const centralFile = centralPromptPath(id);
  const configDir = "configDir" in options ? options.configDir : agentsConfigDir();
  const replacement = configDir
    ? readIfPresent(path.join(configDir, overrideFileName(id, "prompt.md")))
    : null;
  const append = configDir
    ? readIfPresent(path.join(configDir, overrideFileName(id, "append.md")))
    : null;

  let centralText: string | undefined;
  const central = (): string => (centralText ??= fs.readFileSync(centralFile, "utf8"));
  const base = replacement ?? central();
  const present = placeholdersIn(base);
  // A required (new) name is satisfied by the new name or, for one release, its deprecated alias.
  const missing = options.required.filter(
    (name) => !present.has(name) && !oldAliasesOf(name).some((old) => present.has(old)),
  );
  if (missing.length > 0) {
    const source =
      replacement === null
        ? `The central prompt ${CENTRAL_PROMPTS[id]}`
        : `${consumerOverridePath(id, "prompt.md")} on the default branch`;
    throw new Error(
      `${source} is missing required placeholder(s): ${missing.map((name) => `{{${name}}}`).join(", ")}`,
    );
  }

  // An override may use only placeholders the agent supplies: the central prompt's (every agent
  // passes all of those) and sandcastle's built-ins. Checked here, so the error names the file
  // and comes before any run starts, rather than from sandcastle mid-job.
  // Admit a deprecated old name only when the central prompt uses its new name, so an old name
  // belonging to a different prompt stays an unknown placeholder and the guardrail still rejects it.
  const centralNames = placeholdersIn(central());
  const allowed = new Set([
    ...centralNames,
    ...SANDCASTLE_BUILT_INS,
    ...Object.keys(RENAMED_PLACEHOLDERS).filter((old) => centralNames.has(RENAMED_PLACEHOLDERS[old])),
  ]);
  const unknown = (
    [
      ["prompt.md", replacement],
      ["append.md", append],
    ] as const
  ).flatMap(([file, content]) => {
    const names = content === null ? [] : [...placeholdersIn(content)].filter((name) => !allowed.has(name));
    return names.length === 0
      ? []
      : [`${consumerOverridePath(id, file)} uses ${names.map((name) => `{{${name}}}`).join(", ")}`];
  });
  if (unknown.length > 0) {
    throw new Error(
      `Prompt override uses placeholder(s) the agent does not supply: ${unknown.join("; ")}. ` +
        `Allowed: ${[...allowed].map((name) => `{{${name}}}`).join(", ")}`,
    );
  }

  // Warn (once per old name) when an override still uses a deprecated placeholder, so the author
  // migrates before the next release removes it.
  const deprecatedUsed = new Set(
    [replacement, append]
      .filter((content): content is string => content !== null)
      .flatMap((content) => [...placeholdersIn(content)])
      .filter((name) => name in RENAMED_PLACEHOLDERS),
  );
  for (const old of deprecatedUsed) {
    console.log(
      `::warning::Prompt override for \`${id}\` uses deprecated placeholder {{${old}}}; ` +
        `rename it to {{${RENAMED_PLACEHOLDERS[old]}}} (the old name is removed next release).`,
    );
  }

  const withAppend = append === null ? base : `${base.trimEnd()}\n\n${APPEND_HEADING}\n\n${append.trim()}\n`;
  // The config is read only when a block is due, so a prompt with neither never needs it.
  let resolvedHarness: Harness | undefined;
  const harness = (): Harness => (resolvedHarness ??= options.harness ?? loadAgentsConfig().harness);
  const repoSkills = readRepoSkillsFile(configDir)?.skills ?? [];
  const repoBlock = repoSkills.length > 0 ? repoSkillsBlock(repoSkills, harness()) : null;
  // Code, not prompt text, owns stop-and-report. A replacement prompt drops the central skills;
  // the consumer's declared ones (config.yaml) are named either way.
  const skills = promptSkills(id, {
    replaced: replacement !== null,
    added: readPromptAdditions(configDir)[id]?.skills ?? [],
  });
  const requiredBlock = skills.length > 0 ? requiredSkillsBlock(skills, harness()) : null;
  let text = withAppend;
  for (const block of [repoBlock, requiredBlock]) {
    if (block !== null) text = `${text.trimEnd()}\n\n${block}`;
  }
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), `agent-prompt-${id}-`)), "prompt.md");
  fs.writeFileSync(file, text);
  return file;
};
