// The `setup` command: prepares a consumer repo for the shared agents. See docs/CONSUMER-SETUP.md.
//
// Order: find the repo, pick the agents and the ref, plan the file and label changes, check the
// App, variable and secrets, then (unless --dry-run) write, create labels and ask for missing
// values. Every GitHub call goes through one `gh` runner, pinned to the repo found first.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { askForMissing, askLine } from "./ask.mjs";
import { applyFiles, planFiles, readSelection } from "./files.mjs";
import { checkReadiness, checkRef, createLabels, ghRunner, planLabels, resolveRepo } from "./github.mjs";
import { AGENT_NAMES, CENTRAL_REPO } from "./manifest.mjs";
import { isValidRef, refForVersion } from "./shims.mjs";

export const USAGE = `Usage: npx github:${CENTRAL_REPO}#v1 setup [options]

Prepares this repo for the shared agents: writes the wrapper workflows, creates .agents/ and the
labels, and checks the GitHub App, variable and secrets. See docs/CONSUMER-SETUP.md.

Options:
  --dry-run          change nothing; show what would change
  --pin major|minor  shims call @v<major> (default) or @v<major>.<minor>
  --ref <ref>        shims call this tag, branch or SHA instead (overrides --pin)
  --agents a,b       install only these agents (first run only; later, edit agents: in
                     .agents/config.yaml). Names: ${AGENT_NAMES.join(", ")}
  --no-input         don't ask for missing secrets; only report them
  --help             show this help
`;

/** An error to show the user as one line, without a stack trace. */
export class SetupError extends Error {}

/**
 * @param {string[]} argv the arguments after the command name
 * @returns {{ help: boolean, dryRun: boolean, pin: "major" | "minor", ref?: string, agents?: string[], noInput: boolean }}
 */
export const parseOptions = (argv) => {
  /** @type {ReturnType<typeof parseArgs>} */
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        "dry-run": { type: "boolean", default: false },
        pin: { type: "string", default: "major" },
        ref: { type: "string" },
        agents: { type: "string" },
        "no-input": { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    throw new SetupError(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  if (positionals.length > 0 && !(positionals.length === 1 && positionals[0] === "setup")) {
    throw new SetupError(`Unknown command \`${positionals.join(" ")}\`.\n\n${USAGE}`);
  }
  if (values.pin !== "major" && values.pin !== "minor") {
    throw new SetupError(`--pin must be major or minor, not \`${values.pin}\`.`);
  }
  if (typeof values.ref === "string" && !isValidRef(values.ref)) {
    throw new SetupError(`--ref \`${values.ref}\` is not a valid git ref.`);
  }
  const agents = typeof values.agents === "string"
    ? values.agents.split(",").map((name) => name.trim()).filter(Boolean)
    : undefined;
  return {
    help: values.help === true || positionals.length === 0,
    dryRun: values["dry-run"] === true,
    pin: values.pin,
    ref: typeof values.ref === "string" ? values.ref : undefined,
    agents,
    noInput: values["no-input"] === true,
  };
};

/** This package's version, from its own package.json. */
export const packageVersion = () =>
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "package.json"), "utf8")).version;

/** @param {string} cwd */
const gitTopLevel = (cwd) => {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    throw new SetupError("Run setup inside a git checkout of the repo you want to set up.");
  }
};

const DONE = { create: "created", update: "updated", remove: "removed", skip: "skipped", unchanged: "unchanged" };
const WOULD = { create: "would create", update: "would update", remove: "would remove", skip: "skipped", unchanged: "unchanged" };

/**
 * @param {{ kind: keyof typeof DONE, path: string, reason?: string }} action
 * @param {boolean} dryRun
 */
const actionLine = (action, dryRun) => {
  const verb = (dryRun ? WOULD : DONE)[action.kind];
  return `  ${verb.padEnd(13)}${action.path}${action.reason ? ` (${action.reason})` : ""}`;
};

/**
 * Runs the command. Returns the exit code; writes everything to `out`.
 * @param {{
 *   argv: string[],
 *   cwd?: string,
 *   gh?: import("./github.mjs").GhRunner,
 *   ask?: import("./ask.mjs").Ask,
 *   isTTY?: boolean,
 *   out?: (line: string) => void,
 *   version?: string,
 * }} options
 */
export const main = async ({
  argv,
  cwd = process.cwd(),
  gh = ghRunner(),
  ask = askLine,
  isTTY = Boolean(process.stdin.isTTY && process.stdout.isTTY),
  out = (line) => process.stdout.write(`${line}\n`),
  version = packageVersion(),
}) => {
  try {
    const options = parseOptions(argv);
    if (options.help) {
      out(USAGE);
      return 0;
    }

    const repoDir = gitTopLevel(cwd);
    let repo;
    try {
      repo = resolveRepo(gh);
    } catch (error) {
      throw new SetupError(error instanceof Error ? error.message : String(error));
    }
    if (repo.nameWithOwner.toLowerCase() === CENTRAL_REPO.toLowerCase()) {
      throw new SetupError(`This is ${CENTRAL_REPO} itself. Its agent-*.yaml files are dogfood wrappers; setup is for other repos.`);
    }

    let selection;
    try {
      selection = readSelection({ repoDir, agentsFlag: options.agents });
    } catch (error) {
      throw new SetupError(error instanceof Error ? error.message : String(error));
    }

    const ref = options.ref ?? refForVersion(version, options.pin);
    const refState = checkRef(gh, ref);
    if (refState === "missing") {
      throw new SetupError(
        `${CENTRAL_REPO} has no ref \`${ref}\`, so shims pinned to it couldn't run. ` +
          "Pass --ref with a released tag (see https://github.com/" + CENTRAL_REPO + "/tags).",
      );
    }

    const actions = planFiles({ repoDir, agents: selection.agents, ref, writeAgentsToConfig: selection.source === "flag" });
    const labels = planLabels(gh, repo);
    const readiness = checkReadiness(gh, repo);

    out(`Setting up ${repo.nameWithOwner}: shims call ${CENTRAL_REPO}@${ref}; agents: ${selection.agents.join(", ") || "(none)"}.`);
    if (options.dryRun) out("Dry run: nothing is written, created or asked.");
    if (refState === "unknown") out(`Warning: couldn't check that ${CENTRAL_REPO}@${ref} exists.`);

    /** @type {Array<{ name: string, result: string, reason?: string }>} */
    let labelResults = [];
    /** @type {Array<{ name: string, result: string, reason?: string }>} */
    let asked = [];
    if (!options.dryRun) {
      applyFiles(repoDir, actions);
      if (labels.status === "ok") labelResults = createLabels(gh, repo, labels.toCreate);
      if (!options.noInput && isTTY) asked = await askForMissing({ readiness, gh, repo, ask });
    }

    out("");
    out("Shims");
    for (const action of actions.filter((a) => a.path.startsWith(".github/"))) out(actionLine(action, options.dryRun));
    out(".agents/");
    for (const action of actions.filter((a) => a.path.startsWith(".agents/"))) out(actionLine(action, options.dryRun));

    out("Labels");
    if (labels.status !== "ok") {
      out(`  unknown      couldn't list the repo's labels (${labels.reason}); none created`);
    } else {
      /** @type {Array<{ name: string, result: string, reason?: string }>} */
      const rows = options.dryRun
        ? labels.toCreate.map((label) => ({ name: label.name, result: "would create" }))
        : labelResults;
      for (const row of rows) out(`  ${row.result.padEnd(13)}${row.name}${row.reason ? ` (${row.reason})` : ""}`);
      out(`  unchanged    ${labels.existing.length} label(s) already on the repo`);
    }

    const setNow = new Map(asked.map((row) => [row.name, row]));
    /** @param {string} name @param {string} state */
    const status = (name, state) => {
      const row = setNow.get(name);
      if (!row) return state;
      return row.result === "set" ? "set now" : `${state} (${row.result}${row.reason ? `: ${row.reason}` : ""})`;
    };
    out("GitHub App, variable and secrets");
    out(`  App installed on the repo:          ${readiness.app}`);
    for (const [name, state] of Object.entries(readiness.variables)) out(`  variable ${name.padEnd(26)}${status(name, state)}`);
    for (const [name, state] of Object.entries(readiness.secrets)) out(`  secret ${name.padEnd(28)}${status(name, state)}`);
    if ([readiness.app, ...Object.values(readiness.variables), ...Object.values(readiness.secrets)].includes("unknown")) {
      out("  (unknown: your gh login couldn't check it; see docs/CONSUMER-SETUP.md)");
    }

    out("");
    out("Next steps");
    out(`  1. Review the changes, commit them and merge them into ${repo.defaultBranch}. The agents read .agents/ from there.`);
    out("  2. Install the App and add anything above that is missing or unknown (docs/SETUP.md, \"One-time setup\").");
    if (repo.visibility?.toLowerCase() === "public") {
      out("  3. This repo is public: allow pull_request_target for the PR shims (docs/SETUP.md, \"One-time setup\", step 5).");
    }
    return 0;
  } catch (error) {
    if (error instanceof SetupError) {
      out(`Error: ${error.message}`);
      return 1;
    }
    throw error;
  }
};
