// Every GitHub call setup makes, through one injectable `gh` runner, so tests need no network.
//
// The repo is resolved once and every repo-scoped `gh` call names it with `--repo`, so a fork
// or a clone with an upstream remote can't send labels or secrets to the wrong repo. A check
// the user's `gh` login can't make is "unknown", never "missing". Secret values go to `gh`
// on stdin only: never in argv, output, or a returned reason.
import { spawnSync } from "node:child_process";
import { CENTRAL_REPO, LABELS } from "./manifest.mjs";

/**
 * @typedef {{ code: number, stdout: string, stderr: string }} GhResult
 * @typedef {(args: string[], opts?: { input?: string }) => GhResult} GhRunner
 * @typedef {{ nameWithOwner: string, owner: string, isInOrganization: boolean, visibility: string, defaultBranch: string }} Repo
 * @typedef {import("./manifest.mjs").LabelSpec} LabelSpec
 * @typedef {"present" | "missing" | "unknown"} Presence
 * @typedef {object} Readiness
 * @property {"installed" | "not installed" | "unknown"} app
 * @property {{ AGENT_APP_CLIENT_ID: Presence }} variables
 * @property {{ AGENT_APP_PRIVATE_KEY: Presence } & Record<string, Presence>} secrets the App key
 *   and the one secret the chosen harness needs (AGENT_SECRET)
 */

const GH_TIMEOUT_MS = 120_000;

/** The one secret each harness's agent step needs.
 * @type {Record<string, string>} */
export const AGENT_SECRET = { claude: "CLAUDE_CODE_OAUTH_TOKEN", opencode: "OPENCODE_API_KEY" };

/** The real runner: `gh` with argv and optional stdin. @returns {GhRunner} */
export const ghRunner = () => (args, opts = {}) => {
  const run = spawnSync("gh", args, { input: opts.input, encoding: "utf8", timeout: GH_TIMEOUT_MS });
  if (run.error) {
    const code = /** @type {NodeJS.ErrnoException} */ (run.error).code;
    if (code === "ENOENT") return { code: 127, stdout: "", stderr: "gh (GitHub CLI) is not installed or not on PATH" };
    if (code === "ETIMEDOUT") return { code: 124, stdout: "", stderr: `gh ${args[0]} timed out after ${GH_TIMEOUT_MS / 1000}s` };
    return { code: 1, stdout: "", stderr: run.error.message };
  }
  return { code: run.status ?? 1, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
};

/** @param {string} text */
const firstLine = (text) => text.trim().split("\n")[0].trim() || "no error output";

/** `owner/name`, the form `--repo` takes. */
export const REPO_NAME = /^[\w.-]+\/[\w.-]+$/;

/**
 * The distinct `owner/name` repos that `git remote -v` fetches from, lower-cased.
 * @param {string} remoteOutput the output of `git remote -v`
 * @returns {string[]}
 */
export const remoteRepos = (remoteOutput) => {
  const repos = new Set();
  for (const line of remoteOutput.split("\n")) {
    const match = /\s(\S+)\s+\(fetch\)$/.exec(line.trim());
    const repo = match && /[:/]([^/:\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(match[1]);
    if (repo) repos.add(repo[1].toLowerCase());
  }
  return [...repos];
};

/**
 * Which repo `gh repo view` should describe. With one remote repo, gh's own choice is safe. With
 * several (a fork with an `upstream` remote), gh may pick the upstream, so use the gh default
 * set with `gh repo set-default`, or stop and ask for --repo.
 * @param {GhRunner} gh
 * @param {string} remoteOutput the output of `git remote -v`
 * @returns {string | undefined} an `owner/name` to pass to `gh repo view`, or undefined for gh's choice
 */
const pickRepo = (gh, remoteOutput) => {
  const repos = remoteRepos(remoteOutput);
  if (repos.length <= 1) return undefined;
  const chosen = gh(["repo", "set-default", "--view"]);
  const name = chosen.code === 0 ? chosen.stdout.trim() : "";
  if (REPO_NAME.test(name)) return name;
  throw new Error(
    `This checkout has remotes for several repos (${repos.join(", ")}). Pass --repo owner/name to choose the one to set up.`,
  );
};

/**
 * The GitHub repo to set up: `repo` when given, else the one this checkout points at.
 * @param {GhRunner} gh
 * @param {{ repo?: string, remoteOutput?: string }} [options]
 * @returns {Repo}
 */
export const resolveRepo = (gh, { repo, remoteOutput = "" } = {}) => {
  const target = repo ?? pickRepo(gh, remoteOutput);
  const run = gh(["repo", "view", ...(target ? [target] : []), "--json", "nameWithOwner,owner,isInOrganization,visibility,defaultBranchRef"]);
  if (run.code !== 0) {
    throw new Error(
      `Could not find the GitHub repo ${target ?? "for this checkout"}: ${firstLine(run.stderr)}. Run setup from inside a GitHub repo, with \`gh auth login\` done.`,
    );
  }
  const view = JSON.parse(run.stdout);
  return {
    nameWithOwner: view.nameWithOwner,
    owner: view.owner?.login ?? view.nameWithOwner.split("/")[0],
    isInOrganization: Boolean(view.isInOrganization),
    visibility: view.visibility,
    defaultBranch: view.defaultBranchRef?.name ?? "",
  };
};

/**
 * Whether `ref` exists in the central repo. "missing" only on a definite answer from GitHub.
 * @param {GhRunner} gh
 * @param {string} ref
 * @returns {"ok" | "missing" | "unknown"}
 */
export const checkRef = (gh, ref) => {
  const run = gh(["api", `repos/${CENTRAL_REPO}/commits/${ref}`, "--silent"]);
  if (run.code === 0) return "ok";
  return /HTTP 404|HTTP 422|Not Found|No commit found/i.test(run.stderr) ? "missing" : "unknown";
};

/**
 * Names from a `--json name` listing, or why they couldn't be read.
 * @param {GhRunner} gh
 * @param {string[]} args
 * @param {string} what the listing's subject, for the parse-failure reason
 * @returns {{ ok: true, names: string[] } | { ok: false, reason: string }}
 */
const listNames = (gh, args, what) => {
  const run = gh(args);
  if (run.code !== 0) return { ok: false, reason: firstLine(run.stderr) };
  try {
    return { ok: true, names: JSON.parse(run.stdout).map((/** @type {{ name: string }} */ item) => item.name) };
  } catch {
    return { ok: false, reason: `could not read the ${what} list` };
  }
};

/**
 * Which labels to create. Existing labels are never edited; names match case-insensitively.
 * @param {GhRunner} gh
 * @param {Repo} repo
 * @returns {{ status: "ok", toCreate: LabelSpec[], existing: string[] } | { status: "unknown", reason: string }}
 */
export const planLabels = (gh, repo) => {
  const listed = listNames(gh, ["label", "list", "--repo", repo.nameWithOwner, "--limit", "1000", "--json", "name"], "label");
  if (!listed.ok) return { status: "unknown", reason: listed.reason };
  const have = listed.names.map((name) => name.toLowerCase());
  const existing = LABELS.filter((label) => have.includes(label.name.toLowerCase())).map((label) => label.name);
  const toCreate = LABELS.filter((label) => !existing.includes(label.name));
  return { status: "ok", toCreate, existing };
};

/**
 * Create each label. One that already exists (created since the listing) counts as skipped.
 * @param {GhRunner} gh
 * @param {Repo} repo
 * @param {readonly LabelSpec[]} labels
 * @returns {{ name: string, result: "created" | "skipped" | "failed", reason?: string }[]}
 */
export const createLabels = (gh, repo, labels) =>
  labels.map((label) => {
    const run = gh([
      "label", "create", label.name, "--repo", repo.nameWithOwner,
      "--color", label.color, "--description", label.description,
    ]);
    if (run.code === 0) return { name: label.name, result: /** @type {const} */ ("created") };
    if (/already exists/i.test(run.stderr)) return { name: label.name, result: /** @type {const} */ ("skipped") };
    return { name: label.name, result: /** @type {const} */ ("failed"), reason: firstLine(run.stderr) };
  });

/**
 * @param {ReturnType<typeof listNames>} listed
 * @param {string} name
 * @returns {Presence}
 */
const presence = (listed, name) => {
  if (!listed.ok) return "unknown";
  return listed.names.includes(name) ? "present" : "missing";
};

/**
 * Whether the App is installed on the repo. A user's token can't call `/user/installations`
 * for an App, so for an org repo list the org's installations and find the one whose
 * `client_id` is the repo's AGENT_APP_CLIENT_ID. Only "all repositories" is conclusive; a
 * "selected" installation hides its repo list from a user token.
 * @param {GhRunner} gh
 * @param {Repo} repo
 * @returns {Readiness["app"]}
 */
const checkApp = (gh, repo) => {
  if (!repo.isInOrganization) return "unknown";
  const variable = gh(["variable", "get", "AGENT_APP_CLIENT_ID", "--repo", repo.nameWithOwner]);
  const clientId = variable.code === 0 ? variable.stdout.trim() : "";
  if (!clientId) return "unknown";
  const list = gh([
    "api", `orgs/${repo.owner}/installations`, "--paginate",
    "--jq", ".installations[] | [.client_id, .repository_selection] | @tsv",
  ]);
  if (list.code !== 0) return "unknown";
  const match = list.stdout
    .split("\n")
    .map((line) => line.split("\t"))
    .find(([id]) => id === clientId);
  if (!match) return "not installed";
  return match[1] === "all" ? "installed" : "unknown";
};

/**
 * What the workflows need from the repo: the App, the variable and the secrets (names only). The
 * agent secret checked depends on the harness (AGENT_SECRET).
 * @param {GhRunner} gh
 * @param {Repo} repo
 * @param {string} harness
 * @returns {Readiness}
 */
export const checkReadiness = (gh, repo, harness) => {
  const variables = listNames(gh, ["variable", "list", "--repo", repo.nameWithOwner, "--json", "name"], "variable");
  const secrets = listNames(gh, ["secret", "list", "--repo", repo.nameWithOwner, "--json", "name"], "secret");
  const agentSecret = AGENT_SECRET[harness];
  return {
    app: checkApp(gh, repo),
    variables: { AGENT_APP_CLIENT_ID: presence(variables, "AGENT_APP_CLIENT_ID") },
    secrets: {
      AGENT_APP_PRIVATE_KEY: presence(secrets, "AGENT_APP_PRIVATE_KEY"),
      [agentSecret]: presence(secrets, agentSecret),
    },
  };
};

/**
 * Run `gh <kind> set NAME --repo R` with the value on stdin. The reason never holds the value.
 * @param {GhRunner} gh
 * @param {"variable" | "secret"} kind
 * @param {Repo} repo
 * @param {string} name
 * @param {string} value
 * @returns {{ ok: boolean, reason?: string }}
 */
const setValue = (gh, kind, repo, name, value) => {
  const run = gh([kind, "set", name, "--repo", repo.nameWithOwner], { input: value });
  if (run.code === 0) return { ok: true };
  const reason = firstLine(run.stderr);
  return { ok: false, reason: value ? reason.replaceAll(value, "[hidden]") : reason };
};

/** @param {GhRunner} gh @param {Repo} repo @param {string} name @param {string} value */
export const setVariable = (gh, repo, name, value) => setValue(gh, "variable", repo, name, value);

/** @param {GhRunner} gh @param {Repo} repo @param {string} name @param {string} value */
export const setSecret = (gh, repo, name, value) => setValue(gh, "secret", repo, name, value);
