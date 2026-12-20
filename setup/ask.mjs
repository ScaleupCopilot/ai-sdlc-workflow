// Asking the user for the variable and secrets setup found missing. Whether to ask at all (a
// TTY, no --dry-run, no --no-input) is the CLI's call; this module only asks and sets.
import * as fs from "node:fs";
import * as os from "node:os";
import * as readline from "node:readline";
import { Writable } from "node:stream";
import { setSecret, setVariable } from "./github.mjs";

/** How each agent secret's prompt names where to get the value.
 * @type {Record<string, string>} */
const SECRET_HINTS = {
  CLAUDE_CODE_OAUTH_TOKEN: "from `claude setup-token`",
  OPENCODE_API_KEY: "your model provider's API key",
};

/**
 * @typedef {import("./github.mjs").GhRunner} GhRunner
 * @typedef {import("./github.mjs").Repo} Repo
 * @typedef {import("./github.mjs").Readiness} Readiness
 * @typedef {(question: string, opts?: { hidden?: boolean }) => Promise<string>} Ask
 * @typedef {{ name: string, result: "set" | "skipped" | "failed", reason?: string }} AskResult
 */

/** Input ended (Ctrl-D, Ctrl-C or a closed stdin) before an answer. */
export class InputClosed extends Error {}

/**
 * Read one line from the terminal. With `hidden`, typed characters are not echoed. Rejects with
 * InputClosed when input ends first, so the caller can stop asking and still report.
 * @type {Ask}
 */
export const askLine = (question, { hidden = false } = {}) =>
  new Promise((resolve, reject) => {
    let muted = false;
    const output = new Writable({
      write(chunk, _encoding, done) {
        if (!muted) process.stdout.write(chunk);
        done();
      },
    });
    const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
    let answered = false;
    rl.on("SIGINT", () => rl.close());
    rl.on("close", () => {
      if (answered) return;
      process.stdout.write("\n");
      reject(new InputClosed("input closed"));
    });
    rl.question(question, (answer) => {
      answered = true;
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer.trim());
    });
    muted = hidden; // after the question is written, so only the answer is hidden
  });

/** Reads a file, refusing anything that isn't a regular file. @param {string} file */
const readRegularFile = (file) => {
  if (!fs.statSync(file).isFile()) throw new Error(`${file} is not a regular file`);
  return fs.readFileSync(file, "utf8");
};

/** @param {string} file */
const expandHome = (file) => (file === "~" || file.startsWith("~/") ? os.homedir() + file.slice(1) : file);

/**
 * Ask for each missing item and set it on the repo. Present and unknown items are left alone;
 * an empty answer skips the item without calling `gh`.
 * @param {object} options
 * @param {Readiness} options.readiness
 * @param {GhRunner} options.gh
 * @param {Repo} options.repo
 * @param {Ask} [options.ask]
 * @param {(file: string) => string} [options.readFile]
 * @returns {Promise<AskResult[]>}
 */
export const askForMissing = async ({ readiness, gh, repo, ask: askUser = askLine, readFile = readRegularFile }) => {
  /** @type {AskResult[]} */
  const results = [];
  let closed = false;
  /**
   * The answer, or "" once input has closed: every later item is skipped without asking.
   * @param {string} question @param {{ hidden?: boolean }} [opts]
   */
  const ask = async (question, opts) => {
    if (closed) return "";
    try {
      return await askUser(question, opts);
    } catch (error) {
      if (!(error instanceof InputClosed)) throw error;
      closed = true;
      return "";
    }
  };
  const skipped = () => (closed ? { result: /** @type {const} */ ("skipped"), reason: "input closed" } : { result: /** @type {const} */ ("skipped") });
  /** @param {string} name @param {{ ok: boolean, reason?: string }} set */
  const record = (name, set) =>
    results.push(set.ok ? { name, result: "set" } : { name, result: "failed", reason: set.reason });

  if (readiness.variables.AGENT_APP_CLIENT_ID === "missing") {
    const name = "AGENT_APP_CLIENT_ID";
    const value = await ask(`${name} (the App's client ID; empty to skip): `);
    if (!value) results.push({ name, ...skipped() });
    else record(name, setVariable(gh, repo, name, value));
  }

  if (readiness.secrets.AGENT_APP_PRIVATE_KEY === "missing") {
    const name = "AGENT_APP_PRIVATE_KEY";
    const file = expandHome(await ask(`${name}: path to the App's .pem private key file (empty to skip): `));
    if (!file) results.push({ name, ...skipped() });
    else {
      /** @type {string | null} */
      let key = null;
      try {
        key = readFile(file);
      } catch (error) {
        results.push({ name, result: "failed", reason: `could not read ${file}: ${/** @type {Error} */ (error).message}` });
      }
      if (key !== null) {
        if (!key.includes("PRIVATE KEY")) {
          results.push({ name, result: "failed", reason: `${file} does not look like a .pem private key` });
        } else record(name, setSecret(gh, repo, name, key));
      }
    }
  }

  // The one secret the chosen harness needs: the only secret in the map other than the App key.
  const agentSecret = Object.keys(readiness.secrets).find((name) => name !== "AGENT_APP_PRIVATE_KEY");
  if (agentSecret && readiness.secrets[agentSecret] === "missing") {
    const name = agentSecret;
    const hint = SECRET_HINTS[name] ?? "the API key";
    const value = await ask(`${name} (${hint}; input hidden, empty to skip): `, { hidden: true });
    if (!value) results.push({ name, ...skipped() });
    else record(name, setSecret(gh, repo, name, value));
  }

  return results;
};

/**
 * Ask which harness to set up. Any answer that isn't `opencode` (including an empty one or closed
 * input) is the default, `claude`.
 * @param {Ask} ask
 * @returns {Promise<string>}
 */
export const askHarness = async (ask) => {
  try {
    const answer = (await ask("Harness — claude or opencode (default claude): ")).trim().toLowerCase();
    return answer === "opencode" ? "opencode" : "claude";
  } catch (error) {
    if (error instanceof InputClosed) return "claude";
    throw error;
  }
};
