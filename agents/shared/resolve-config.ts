// Resolves a consumer repo's agent settings from its default branch. The workflows run this
// after checkout and before the project setup step:
//
//   DEFAULT_BRANCH=<github.event.repository.default_branch> OUTPUT_DIR=$RUNNER_TEMP \
//     npx tsx <central checkout>/agents/shared/resolve-config.ts
//
// It reads `.agents/config.yaml` and `.agents/CODING_STANDARDS.md` from the git objects of
// AGENTS_CONFIG_REF (default `origin/<DEFAULT_BRANCH>`), never from the working tree, which
// under pull_request_target is the PR head. It writes AGENTS_CONFIG_FILE (plus the standards
// copy) to OUTPUT_DIR, and `base_branch`, `setup`, `plugins` and `brain` to $GITHUB_OUTPUT.
// The workflow must then copy OUTPUT_DIR's files into a root-owned directory and set
// AGENTS_CONFIG_DIR to it before any PR code (such as the setup command) runs.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENTS_CONFIG_FILE,
  CODING_STANDARDS_COPY,
  type ResolvedAgentsConfig,
} from "./agents-config";
import { parseAgentsConfig } from "./parse-agents-config";

const CONFIG_PATH = ".agents/config.yaml";
const STANDARDS_PATH = ".agents/CODING_STANDARDS.md";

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

  fs.mkdirSync(outputDir, { recursive: true });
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
        setup: settings.setup ?? "",
        plugins: settings.plugins.join("\n"),
      }),
    );
  }

  return {
    ...settings,
    baseBranch: defaultBranch,
    codingStandardsFile: hasStandards ? copyPath : null,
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
    console.log(
      `Agent settings from ${config.baseBranch}: model ${config.model}, ` +
        `${config.plugins.length} plugin(s), brain ${config.brain ? "on" : "off"}, ` +
        `setup ${config.setup ? "set" : "none"}, coding standards ${config.codingStandardsFile ? "found" : "none"}.`,
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
