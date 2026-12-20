// The consumer repo's own skills (issue #46).
//
// A consumer may commit skills under REPO_SKILL_FOLDERS (one folder per skill, each with a
// SKILL.md). read-repo-skills.ts reads them in the prepare job from the default branch's git
// objects, never the working tree, and writes them, validated, as one REPO_SKILLS_FILE next to
// agents-config.json. One JSON file because the job handoff (handoff.sh) carries only top-level
// files. The agent job installs it root-owned into AGENTS_CONFIG_DIR with the other settings;
// install-plugins.ts then generates the REPO_SKILLS_PLUGIN plugin from it, and resolvePrompt()
// (prompts.ts) lists the skills in the prompt. Skills a PR adds or changes load only once merged.
//
// Like prompts.ts, this module is loaded by the agents and must not import `yaml`.
import * as fs from "node:fs";
import * as path from "node:path";
import { isRecord, REPO_SKILLS_PLUGIN, type Harness } from "./agents-config";

export { REPO_SKILLS_PLUGIN };

/** The file the resolver writes and the agent job installs into AGENTS_CONFIG_DIR. */
export const REPO_SKILLS_FILE = "repo-skills.json";

/** The repo folders whose skills the agents load, in this order. */
export const REPO_SKILL_FOLDERS = [".claude/skills", ".agents/skills", ".opencode/skills"] as const;

/** The most file content, summed over every repo skill, the resolver accepts (the handoff caps a file at 5 MB). */
export const MAX_REPO_SKILLS_BYTES = 2 * 1024 * 1024;

export const REPO_SKILLS_VERSION = 1;

/**
 * A skill name both harnesses accept: lowercase letters and digits in hyphen-separated words, at
 * most 64 characters. Claude Code and opencode both require this, and opencode also requires the
 * SKILL.md `name` to equal the folder name.
 */
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_SKILL_NAME_LENGTH = 64;

export const isSkillName = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_SKILL_NAME_LENGTH && SKILL_NAME_PATTERN.test(value);

/** One file of a skill. */
export interface RepoSkillFile {
  /** `/`-separated, relative to the skill folder; never absolute, empty, `.` or `..` parts. */
  readonly path: string;
  readonly executable: boolean;
  /** The file's bytes, base64. */
  readonly content: string;
}

export interface RepoSkill {
  /** The skill's folder name, which its SKILL.md `name` equals. */
  readonly name: string;
  /** SKILL.md's `description`. */
  readonly description: string;
  /** Where it is in the repo, `<folder>/<name>`, for messages. */
  readonly source: string;
  /** Every file in the skill, SKILL.md among them; symlinks already replaced by what they point at. */
  readonly files: readonly RepoSkillFile[];
}

export interface RepoSkills {
  readonly version: typeof REPO_SKILLS_VERSION;
  readonly skills: readonly RepoSkill[];
}

/** True when `value` is a relative `/`-separated path with no empty, `.` or `..` part. */
const isSafeRelativePath = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  !value.includes("\0") &&
  value.split("/").every((part) => part !== "" && part !== "." && part !== "..");

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Checks a parsed REPO_SKILLS_FILE, throwing on the first problem. The installer writes files at
 * these paths as root, so the paths are checked here again even though the resolver built them.
 */
export const checkRepoSkills = (value: unknown): RepoSkills => {
  const bad = (why: string): never => {
    throw new Error(`${REPO_SKILLS_FILE}: ${why}`);
  };
  if (!isRecord(value)) return bad("not a JSON object");
  if (value.version !== REPO_SKILLS_VERSION) return bad(`version must be ${REPO_SKILLS_VERSION}, got ${JSON.stringify(value.version)}`);
  if (!Array.isArray(value.skills)) return bad("skills is not a list");
  const names = new Set<string>();
  const skills = value.skills.map((item, index): RepoSkill => {
    const at = `skills[${index}]`;
    if (!isRecord(item)) return bad(`${at} is not an object`);
    const { name, description, source, files } = item;
    if (!isSkillName(name)) return bad(`${at}.name ${JSON.stringify(name)} is not a skill name`);
    if (names.has(name)) return bad(`${at}: skill ${name} is listed twice`);
    names.add(name);
    if (typeof description !== "string" || description.trim() === "") return bad(`${name}: description must be a non-empty string`);
    if (typeof source !== "string" || source === "") return bad(`${name}: source must be a non-empty string`);
    if (!Array.isArray(files)) return bad(`${name}: files is not a list`);
    const paths = new Set<string>();
    const checked = files.map((file, fileIndex): RepoSkillFile => {
      if (!isRecord(file)) return bad(`${name}: files[${fileIndex}] is not an object`);
      const { path: filePath, executable, content } = file;
      if (!isSafeRelativePath(filePath)) return bad(`${name}: file path ${JSON.stringify(filePath)} is not a safe relative path`);
      if (paths.has(filePath)) return bad(`${name}: file ${filePath} is listed twice`);
      paths.add(filePath);
      if (typeof executable !== "boolean") return bad(`${name}: ${filePath}: executable must be true or false`);
      if (typeof content !== "string" || !BASE64.test(content)) return bad(`${name}: ${filePath}: content must be base64`);
      return { path: filePath, executable, content };
    });
    for (const filePath of paths) {
      const parts = filePath.split("/");
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join("/");
        if (paths.has(parent)) return bad(`${name}: ${parent} is both a file and a folder`);
      }
    }
    if (!paths.has("SKILL.md")) return bad(`${name}: has no SKILL.md`);
    return { name, description, source, files: checked };
  });
  return { version: REPO_SKILLS_VERSION, skills };
};

/**
 * The repo skills installed in `configDir` (AGENTS_CONFIG_DIR), or null when there is no config
 * dir or no REPO_SKILLS_FILE in it (the repo has no skills). A malformed file throws.
 */
export const readRepoSkillsFile = (configDir: string | undefined): RepoSkills | null => {
  if (!configDir) return null;
  const file = path.join(configDir, REPO_SKILLS_FILE);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${file} is not valid JSON`);
  }
  return checkRepoSkills(parsed);
};

/** The name the harness loads a repo skill by: `repo-skills:<name>` on claude, the bare name on opencode. */
export const repoSkillName = (name: string, harness: Harness): string =>
  harness === "opencode" ? name : `${REPO_SKILLS_PLUGIN}:${name}`;

/** The heading of the block resolvePrompt() adds when the repo has skills. */
export const REPO_SKILLS_HEADING = "## Repository skills";

/** Longest description quoted in the block; the Skill tool shows the agent the full one. */
const MAX_DESCRIPTION_CHARS = 300;

/**
 * One line of description text, safe to put in a prompt: sandcastle fills every `{{ name }}` with
 * no escape and fails the run on an unknown name, so every `{{` and `}}` gets a space (`{ {`).
 */
const oneLine = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim().replace(/\{(?=\{)/g, "{ ").replace(/\}(?=\})/g, "} ");
  return flat.length > MAX_DESCRIPTION_CHARS ? `${flat.slice(0, MAX_DESCRIPTION_CHARS - 1)}…` : flat;
};

/**
 * The block resolvePrompt() adds naming the repo's skills the way `harness` loads them, and
 * telling the agent to use one when it fits. Null when there are none.
 */
export const repoSkillsBlock = (skills: readonly RepoSkill[], harness: Harness): string | null => {
  if (skills.length === 0) return null;
  return [
    REPO_SKILLS_HEADING,
    "",
    "This repository provides its own skills for its conventions and workflows. When one fits " +
      "the task, or a step of it, load it with the Skill tool and follow it:",
    "",
    ...skills.map((skill) => `- \`${repoSkillName(skill.name, harness)}\`: ${oneLine(skill.description)}`),
    "",
  ].join("\n");
};
