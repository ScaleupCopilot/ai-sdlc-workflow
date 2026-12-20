// Resolves a consumer repo's agent settings from its default branch. The workflows run this
// after checkout and before the project setup step:
//
//   DEFAULT_BRANCH=<github.event.repository.default_branch> OUTPUT_DIR=$RUNNER_TEMP \
//     npx tsx <central checkout>/agents/shared/resolve-config.ts
//
// It reads `.agents/config.yaml` and `.agents/CODING_STANDARDS.md` from the git objects of
// AGENTS_CONFIG_REF (default `origin/<DEFAULT_BRANCH>`), never from the working tree, which
// under pull_request_target is the PR head. It writes AGENTS_CONFIG_FILE (plus the standards
// copy, any prompt overrides and, when the repo has skills, REPO_SKILLS_FILE) to OUTPUT_DIR,
// with each `.agents/prompts/<id>/config.yaml` checked and stored as AGENTS_CONFIG_FILE's `prompts`,
// and `base_branch`, `harness`, `setup`, `plugins` and `brain` to $GITHUB_OUTPUT.
// The workflow must then copy OUTPUT_DIR's files into a root-owned directory and set
// AGENTS_CONFIG_DIR to it before any PR code (such as the setup command) runs.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { checkPromptAdditions, promptConfigPath } from "./agent-plugins";
import {
  AGENTS_CONFIG_FILE,
  CODING_STANDARDS_COPY,
  formatPluginEntry,
  isAgentSkillsName,
  type PromptAdditions,
  type ResolvedAgentsConfig,
} from "./agents-config";
import { parseAgentsConfig, parsePromptConfig } from "./parse-agents-config";
import { readRepoSkills } from "./read-repo-skills";
import { readRepoSkillsFile, REPO_SKILLS_FILE } from "./repo-skills";
import {
  MAX_OVERRIDE_BYTES,
  OVERRIDE_FILE_PREFIX,
  PROMPT_IDS,
  isOverrideFile,
  isPromptId,
  overrideFileName,
  type OverrideFile,
  type PromptId,
} from "./prompts";

const CONFIG_PATH = ".agents/config.yaml";
const STANDARDS_PATH = ".agents/CODING_STANDARDS.md";
const PROMPTS_PATH = ".agents/prompts";
const README = "README.md";

export interface ResolveOptions {
  /** The consumer checkout. */
  readonly repoDir: string;
  /** Where to write AGENTS_CONFIG_FILE and the standards copy. */
  readonly outputDir: string;
  readonly defaultBranch: string;
  /** Git ref to read `.agents/` from; defaults to `origin/<defaultBranch>`. */
  readonly ref?: string;
  /** The $GITHUB_OUTPUT file to append step outputs to, if any. */
  readonly githubOutput?: string;
}

const gitSucceeds = (repoDir: string, args: string[]): boolean => {
  try {
    execFileSync("git", args, { cwd: repoDir, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

/** A git command's stdout as text; a failure throws with git's stderr. */
const gitText = (repoDir: string, args: string[]): string =>
  execFileSync("git", args, { cwd: repoDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/**
 * A file's content at `ref`, or null when the ref has no such file. Existence is checked
 * first, so any other git failure (a broken object, an oversized file) throws instead of
 * being mistaken for a missing file.
 */
const readAtRef = (repoDir: string, ref: string, file: string): string | null => {
  if (!gitSucceeds(repoDir, ["cat-file", "-e", `${ref}:${file}`])) return null;
  return execFileSync("git", ["show", `${ref}:${file}`], {
    cwd: repoDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  });
};

export interface PromptOverride {
  readonly id: PromptId;
  readonly file: OverrideFile;
  readonly content: string;
}

/** A prompt's `config.yaml` text, not yet parsed. */
export interface PromptConfigText {
  readonly id: PromptId;
  readonly content: string;
}

/** The per-prompt additions file in `.agents/prompts/<id>/`. */
const PROMPT_CONFIG = "config.yaml";

/**
 * The prompt overrides and per-prompt config files under `.agents/prompts/` at `ref`. Each must be
 * a regular file at `<id>/prompt.md`, `<id>/append.md` or `<id>/config.yaml` for a known prompt id,
 * non-empty UTF-8 text, and at most MAX_OVERRIDE_BYTES. Anything else fails, naming every bad
 * entry, so a typo can't silently run the central prompts. Extraction prompts are never overridable.
 */
export const readPromptFolder = (repoDir: string, ref: string): { overrides: PromptOverride[]; configs: PromptConfigText[] } => {
  if (!gitSucceeds(repoDir, ["cat-file", "-e", `${ref}:${PROMPTS_PATH}`])) return { overrides: [], configs: [] };
  const type = gitText(repoDir, ["cat-file", "-t", `${ref}:${PROMPTS_PATH}`]).trim();
  if (type !== "tree") {
    throw new Error(`\`${PROMPTS_PATH}\` must be a folder, but it is a ${type === "blob" ? "file or symlink" : type}`);
  }

  // -z: paths come back unquoted, NUL-separated. Each entry: "<mode> <type> <object>\t<path>".
  const listing = gitText(repoDir, ["ls-tree", "-r", "-z", `${ref}:${PROMPTS_PATH}`]);
  const problems: string[] = [];
  const overrides: PromptOverride[] = [];
  const configs: PromptConfigText[] = [];
  const allowed = `Only \`<id>/prompt.md\`, \`<id>/append.md\` and \`<id>/${PROMPT_CONFIG}\` are allowed (extraction prompts can't be overridden); valid ids: ${PROMPT_IDS.join(", ")}`;
  for (const entry of listing.split("\0").filter(Boolean)) {
    const tab = entry.indexOf("\t");
    const [mode, objectType, object] = entry.slice(0, tab).split(" ");
    const relative = entry.slice(tab + 1);
    const shown = `\`${PROMPTS_PATH}/${relative}\``;
    const parts = relative.split("/");
    // README.md files explain the folder to people (the setup command writes them); agents
    // never read them. One in an unknown folder still fails below, as that folder's name.
    if (parts.at(-1) === README && (parts.length === 1 || (parts.length === 2 && isPromptId(parts[0])))) {
      continue;
    }
    if (parts.length !== 2) {
      problems.push(`${shown}: not at \`<id>/prompt.md\` or \`<id>/append.md\`. ${allowed}`);
      continue;
    }
    const [id, file] = parts;
    if (!isPromptId(id)) {
      problems.push(`${shown}: \`${id}\` is not an agent prompt id. ${allowed}`);
      continue;
    }
    if (!isOverrideFile(file) && file !== PROMPT_CONFIG) {
      problems.push(`${shown}: only prompt.md, append.md or ${PROMPT_CONFIG} may go in an agent folder. ${allowed}`);
      continue;
    }
    if (objectType !== "blob" || (mode !== "100644" && mode !== "100755")) {
      problems.push(`${shown}: must be a regular file, not a symlink or submodule`);
      continue;
    }
    const bytes = execFileSync("git", ["cat-file", "blob", object], {
      cwd: repoDir,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 16 * 1024 * 1024,
    });
    if (bytes.length > MAX_OVERRIDE_BYTES) {
      problems.push(`${shown}: is over the ${MAX_OVERRIDE_BYTES / 1024} KiB limit`);
      continue;
    }
    let content: string;
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      problems.push(`${shown}: is not UTF-8 text`);
      continue;
    }
    if (content.trim().length === 0) {
      problems.push(`${shown}: is empty; delete it to use the central prompt`);
      continue;
    }
    if (isOverrideFile(file)) overrides.push({ id, file, content });
    else configs.push({ id, content });
  }
  if (problems.length > 0) {
    throw new Error(`Invalid prompt overrides: ${problems.join("; ")}`);
  }
  return { overrides, configs };
};

/**
 * Formats outputs in GitHub's multiline form. The delimiter is random per write, and a value
 * that contains it is refused, so a value can never end early and inject another output.
 */
export const formatGithubOutput = (outputs: Record<string, string>): string =>
  Object.entries(outputs)
    .map(([name, value]) => {
      const delimiter = `ghadelimiter_${randomUUID()}`;
      if (value.includes(delimiter)) {
        throw new Error(`Step output \`${name}\` contains its own delimiter`);
      }
      return `${name}<<${delimiter}\n${value}\n${delimiter}\n`;
    })
    .join("");

/** Reads `name<<DELIM ... DELIM` and `name=value` lines back into a map. For tests. */
export const parseGithubOutput = (text: string): Record<string, string> => {
  const outputs: Record<string, string> = {};
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const heredoc = /^([^=<]+)<<(.+)$/.exec(lines[i]);
    if (heredoc) {
      const [, name, delimiter] = heredoc;
      const value: string[] = [];
      while (++i < lines.length && lines[i] !== delimiter) value.push(lines[i]);
      outputs[name] = value.join("\n");
      continue;
    }
    const simple = /^([^=]+)=(.*)$/.exec(lines[i]);
    if (simple) outputs[simple[1]] = simple[2];
  }
  return outputs;
};

/** Resolves the settings and writes them out. Throws on any problem; never exits. */
export const resolveAgentsConfig = (options: ResolveOptions): ResolvedAgentsConfig => {
  const { repoDir, outputDir, defaultBranch } = options;
  const ref = options.ref || `origin/${defaultBranch}`;

  if (!gitSucceeds(repoDir, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])) {
    throw new Error(
      `Can't read .agents/ from the default branch: git ref \`${ref}\` does not exist. ` +
        "Check out the base repository with fetch-depth: 0 before running the resolver.",
    );
  }

  const settings = parseAgentsConfig(readAtRef(repoDir, ref, CONFIG_PATH));
  const standards = readAtRef(repoDir, ref, STANDARDS_PATH);
  const hasStandards = standards !== null;
  const { overrides, configs } = readPromptFolder(repoDir, ref);
  // A repo copy of a skill agent-skills already installs (from `setup --skills-only`) is skipped:
  // the workflow's pinned copy is the one the prompts are written for, and on opencode two skills
  // with one bare name would fail the required-skill check. Every agent then gets the pinned copy
  // (repoSkillCopies), so no agent loses a skill the repo committed.
  const { repoSkills, ignored } = readRepoSkills(repoDir, ref, (name) => isAgentSkillsName(name, settings.brain));
  for (const source of ignored) {
    console.log(`::notice title=Repo skill skipped::${source} is skipped: every agent installs the workflow's own copy of that skill in the agent-skills plugin.`);
  }
  const repoSkillCopies = [...new Set(ignored.map((source) => path.posix.basename(source)))];
  // Each prompt's additions, checked against what that agent installs.
  const prompts: Partial<Record<PromptId, PromptAdditions>> = {};
  const additionProblems: string[] = [];
  const repoSkillNames = repoSkills.skills.map((skill) => skill.name);
  for (const { id, content } of configs) {
    const additions = parsePromptConfig(content, promptConfigPath(id));
    additionProblems.push(...checkPromptAdditions(id, additions, {
      plugins: settings.plugins,
      brain: settings.brain,
      repoSkills: repoSkillNames,
      hasPromptFile: overrides.some((override) => override.id === id),
    }));
    prompts[id] = additions;
  }
  if (additionProblems.length > 0) throw new Error(`Invalid prompt additions: ${additionProblems.join("; ")}`);

  fs.mkdirSync(outputDir, { recursive: true });
  // Flat names only (handoff.sh carries top-level files), built from validated ids, never raw paths.
  for (const name of fs.readdirSync(outputDir)) {
    if (name.startsWith(OVERRIDE_FILE_PREFIX)) fs.rmSync(path.join(outputDir, name), { force: true });
  }
  for (const { id, file, content } of overrides) {
    fs.writeFileSync(path.join(outputDir, overrideFileName(id, file)), content);
  }
  // Only when the repo has skills, so a repo without any runs exactly as before.
  const skillsPath = path.join(outputDir, REPO_SKILLS_FILE);
  if (repoSkills.skills.length > 0) {
    fs.writeFileSync(skillsPath, JSON.stringify(repoSkills));
  } else {
    fs.rmSync(skillsPath, { force: true });
  }
  const copyPath = path.join(outputDir, CODING_STANDARDS_COPY);
  if (hasStandards) {
    fs.writeFileSync(copyPath, standards);
  } else {
    fs.rmSync(copyPath, { force: true });
  }
  fs.writeFileSync(
    path.join(outputDir, AGENTS_CONFIG_FILE),
    JSON.stringify(
      {
        ...settings,
        baseBranch: defaultBranch,
        codingStandardsFile: hasStandards ? CODING_STANDARDS_COPY : null,
        prompts,
        repoSkillCopies,
      },
      null,
      2,
    ),
  );

  if (options.githubOutput) {
    fs.appendFileSync(
      options.githubOutput,
      formatGithubOutput({
        base_branch: defaultBranch,
        brain: String(settings.brain),
        harness: settings.harness,
        setup: settings.setup ?? "",
        // The merged list (required plus extras), one `<owner>/<repo>:<plugin>[@<ref>]` per line.
        plugins: settings.plugins.map(formatPluginEntry).join("\n"),
      }),
    );
  }

  return {
    ...settings,
    baseBranch: defaultBranch,
    codingStandardsFile: hasStandards ? copyPath : null,
    prompts,
    repoSkillCopies,
  };
};

const isCli = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  const { fail, outputDir, required } = await import("./common");
  try {
    const config = resolveAgentsConfig({
      repoDir: process.cwd(),
      outputDir: outputDir(),
      defaultBranch: required("DEFAULT_BRANCH"),
      ref: process.env.AGENTS_CONFIG_REF,
      githubOutput: process.env.GITHUB_OUTPUT,
    });
    const overrides = fs
      .readdirSync(outputDir())
      .filter((name) => name.startsWith(OVERRIDE_FILE_PREFIX)).length;
    const repoSkills = readRepoSkillsFile(outputDir())?.skills ?? [];
    console.log(
      `Agent settings from ${config.baseBranch}: harness ${config.harness}, model ${config.model}, ` +
        `${config.plugins.length} plugin(s), brain ${config.brain ? "on" : "off"}, ` +
        `setup ${config.setup ? "set" : "none"}, coding standards ${config.codingStandardsFile ? "found" : "none"}, ` +
        `${overrides} prompt override file(s), ` +
        `${Object.keys(config.prompts).length} prompt config(s)${Object.keys(config.prompts).length ? ` (${Object.keys(config.prompts).join(", ")})` : ""}, ` +
        `${repoSkills.length} repo skill(s)` +
        `${repoSkills.length ? `: ${repoSkills.map((skill) => skill.source).join(", ")}` : ""}.`,
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
