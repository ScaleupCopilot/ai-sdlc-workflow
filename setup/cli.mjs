// The `setup` command: prepares a consumer repo for the shared agents. See docs/CONSUMER-SETUP.md.
//
// Order: find the repo, pick the agents and the ref, plan the file and label changes, check the
// App, variable and secrets, then (unless --dry-run) write, create labels and ask for missing
// values. Every GitHub call goes through one `gh` runner, pinned to the repo found first.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { HARNESS_NAMES, OPENCODE_MODEL_PLACEHOLDER } from "./agents-dir.mjs";
import { askForMissing, askHarness, askLine } from "./ask.mjs";
import { applyFiles, planFiles, readSelection } from "./files.mjs";
import { REPO_NAME, checkReadiness, checkRef, createLabels, ghRunner, planLabels, resolveRepo } from "./github.mjs";
import { AGENT_NAMES, CENTRAL_REPO } from "./manifest.mjs";
import { isValidRef, refForVersion } from "./shims.mjs";
import { planSkills } from "./skills.mjs";

export const USAGE = `Usage: npx 'github:${CENTRAL_REPO}#v1' setup [options]

Prepares this repo for the shared agents: writes the wrapper workflows, creates .agents/ and the
labels, and checks the GitHub App, variable and secrets. See docs/CONSUMER-SETUP.md.

Options:
  --dry-run          change nothing; show what would change
  --pin major|minor  shims call @v<major> (default) or @v<major>.<minor>
  --ref <ref>        shims call this tag, branch or SHA instead (overrides --pin)
  --agents a,b       install only these agents (first run only; later, edit agents: in
                     .agents/config.yaml). Names: ${AGENT_NAMES.join(", ")}
  --harness <name>   the agent harness: ${HARNESS_NAMES.join(" or ")} (default: claude). On a repo
                     already set up, passing it switches the harness. Without it, a first run asks.
  --repo owner/name  set up this GitHub repo (needed when remotes point at several repos)
  --no-input         don't ask for missing secrets; only report them
  --skills-only      only copy the vendored skills into .claude/skills/ and stop: no shims, no
                     .agents/, no labels, no GitHub. Re-running refreshes the skills. Ignores the
                     workflow-setup flags (--pin, --ref, --agents, --repo, --no-input).
  --help             show this help
`;

/** An error to show the user as one line, without a stack trace. */
export class SetupError extends Error {}

/**
 * @param {string[]} argv the arguments after the command name
 * @returns {{ help: boolean, dryRun: boolean, pin: "major" | "minor", ref?: string, repo?: string, agents?: string[], harness?: string, noInput: boolean, skillsOnly: boolean }}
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
        repo: { type: "string" },
        agents: { type: "string" },
        harness: { type: "string" },
        "no-input": { type: "boolean", default: false },
        "skills-only": { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    throw new SetupError(`${messageOf(error)}\n\n${USAGE}`);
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
  if (typeof values.repo === "string" && !REPO_NAME.test(values.repo)) {
    throw new SetupError(`--repo must be owner/name, not \`${values.repo}\`.`);
  }
  if (typeof values.harness === "string" && !HARNESS_NAMES.includes(values.harness)) {
    throw new SetupError(`--harness must be one of: ${HARNESS_NAMES.join(", ")}, not \`${values.harness}\`.`);
  }
  const agents = typeof values.agents === "string"
    ? values.agents.split(",").map((name) => name.trim()).filter(Boolean)
    : undefined;
  return {
    help: values.help === true || positionals.length === 0,
    dryRun: values["dry-run"] === true,
    pin: values.pin,
    ref: typeof values.ref === "string" ? values.ref : undefined,
    repo: typeof values.repo === "string" ? values.repo : undefined,
    agents,
    harness: typeof values.harness === "string" ? values.harness : undefined,
    noInput: values["no-input"] === true,
    skillsOnly: values["skills-only"] === true,
  };
};

/** @param {unknown} error */
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

/** @typedef {{ name: string, result: string, reason?: string }} ResultRow */

/** This package's version, from its own package.json. */
export const packageVersion = () =>
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "package.json"), "utf8")).version;

/** `git remote -v` in `cwd`, or "" when it fails. @param {string} cwd */
const gitRemotes = (cwd) => {
  try {
    return execFileSync("git", ["remote", "-v"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};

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

    // --skills-only is a pure local file copy: no repo resolution, no gh, no central-repo guard.
    if (options.skillsOnly) {
      const skillActions = planSkills(repoDir);
      if (!options.dryRun) applyFiles(repoDir, skillActions);
      out(`Installing the vendored skills into ${repoDir}/.claude/skills/.`);
      if (options.dryRun) out("Dry run: nothing is written.");
      // The workflow-setup flags do nothing in this mode; say so rather than silently ignoring them.
      const ignored = [
        options.pin !== "major" && "--pin",
        options.ref !== undefined && "--ref",
        options.agents !== undefined && "--agents",
        options.harness !== undefined && "--harness",
        options.repo !== undefined && "--repo",
        options.noInput && "--no-input",
      ].filter((flag) => typeof flag === "string");
      if (ignored.length > 0) out(`Ignoring ${ignored.join(", ")}: --skills-only installs skills only.`);
      out("");
      out("Skills");
      if (skillActions.length === 0) out("  (none found to install)");
      for (const action of skillActions) out(actionLine(action, options.dryRun));
      return 0;
    }

    let repo;
    try {
      repo = resolveRepo(gh, { repo: options.repo, remoteOutput: gitRemotes(repoDir) });
    } catch (error) {
      throw new SetupError(messageOf(error));
    }
    if (repo.nameWithOwner.toLowerCase() === CENTRAL_REPO.toLowerCase()) {
      throw new SetupError(`This is ${CENTRAL_REPO} itself. Its agent-*.yaml files are dogfood wrappers; setup is for other repos.`);
    }

    let selection;
    try {
      selection = readSelection({ repoDir, agentsFlag: options.agents });
    } catch (error) {
      throw new SetupError(messageOf(error));
    }

    let ref;
    try {
      ref = options.ref ?? refForVersion(version, options.pin);
    } catch (error) {
      throw new SetupError(messageOf(error));
    }
    const refState = checkRef(gh, ref);
    if (refState === "missing") {
      throw new SetupError(
        `${CENTRAL_REPO} has no ref \`${ref}\`, so shims pinned to it couldn't run. ` +
          "Pass --ref with a released tag (see https://github.com/" + CENTRAL_REPO + "/tags).",
      );
    }

    // Resolve the harness before planning files and checking the secret: it decides the config
    // keys written, the switch on a re-run, and which agent secret is checked and offered.
    // Existing config: a different --harness switches it; else keep the configured one. No config:
    // --harness, else an interactive prompt (default claude), else claude.
    const canPrompt = isTTY && !options.noInput && !options.dryRun;
    let harness;
    let switchHarness = null;
    if (selection.harness !== null) {
      if (options.harness && options.harness !== selection.harness) {
        harness = options.harness;
        switchHarness = options.harness;
      } else {
        harness = selection.harness;
      }
    } else {
      harness = options.harness ?? (canPrompt ? await askHarness(ask) : "claude");
    }

    const actions = planFiles({
      repoDir,
      agents: selection.agents,
      ref,
      writeAgentsToConfig: selection.source === "flag",
      keepShaPins: options.ref === undefined,
      harness,
      switchHarness,
    });
    const labels = planLabels(gh, repo);
    const readiness = checkReadiness(gh, repo, harness);

    out(`Setting up ${repo.nameWithOwner}: harness ${harness}; shims call ${CENTRAL_REPO}@${ref}; agents: ${selection.agents.join(", ") || "(none)"}.`);
    if (options.dryRun) out("Dry run: nothing is written, created or asked.");
    if (refState === "unknown") out(`Warning: couldn't check that ${CENTRAL_REPO}@${ref} exists.`);

    /** @type {ResultRow[]} */
    let labelResults = [];
    /** @type {ResultRow[]} */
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
    for (const action of actions.filter((a) => a.path.startsWith(".agents/"))) {
      out(actionLine(action, options.dryRun));
      for (const warning of action.warnings ?? []) out(`    Warning: ${warning}`);
    }

    out("Labels");
    if (labels.status !== "ok") {
      out(`  unknown      couldn't list the repo's labels (${labels.reason}); none created`);
    } else {
      /** @type {ResultRow[]} */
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

    // A new or switched opencode config carries a placeholder model that won't run; say so loudly.
    const configAction = actions.find((action) => action.path === ".agents/config.yaml");
    const wroteOpencodePlaceholder =
      harness === "opencode" && (configAction?.kind === "create" || switchHarness === "opencode");

    out("");
    out("Next steps");
    let step = 1;
    if (wroteOpencodePlaceholder) {
      out(`  ${step++}. Set \`model\` in .agents/config.yaml to a real \`provider/model\` (for example anthropic/claude-opus-4-8): \`${OPENCODE_MODEL_PLACEHOLDER}\` is only a placeholder.`);
    }
    out(`  ${step++}. Review the changes, commit them and merge them into ${repo.defaultBranch}. The agents read .agents/ from there.`);
    out(`  ${step++}. Install the App and add anything above that is missing or unknown (docs/SETUP.md, "One-time setup").`);
    if (repo.visibility?.toLowerCase() === "public") {
      out(`  ${step++}. This repo is public: allow pull_request_target for the PR shims (docs/SETUP.md, "One-time setup", step 5).`);
    }
    // Exit 1 when something setup tried to do failed, so a script can tell; the summary says what.
    return [...labelResults, ...asked].some((row) => row.result === "failed") ? 1 : 0;
  } catch (error) {
    if (error instanceof SetupError) {
      out(`Error: ${error.message}`);
      return 1;
    }
    throw error;
  }
};
