// The files setup writes: one shim per selected agent in `.github/workflows/`, and the starter
// `.agents/` files. planFiles only reads; applyFiles writes. A dry run plans and never applies.
import * as fs from "node:fs";
import * as path from "node:path";
import { parse } from "yaml";
import {
  checkAgentNames,
  codingStandardsStarter,
  configStarter,
  handEditWarning,
  migratePlugins,
  promptIdReadme,
  promptsReadme,
  readConfiguredAgents,
  readConfiguredHarness,
  rewriteHarness,
} from "./agents-dir.mjs";
import { AGENTS, AGENT_NAMES } from "./manifest.mjs";
import { centralRefs, classifyShim, renderShim, rewriteRef } from "./shims.mjs";

const CONFIG = ".agents/config.yaml";

/**
 * @typedef {object} Action
 * @property {string} path repo-relative, with `/` separators
 * @property {"create" | "update" | "remove" | "skip" | "unchanged"} kind
 * @property {string} [reason]
 * @property {string} [content] the text to write, for create and update
 * @property {string[]} [warnings] things setup left for the user to fix by hand
 */

const SHA = /^[0-9a-f]{40}$/i;

/**
 * @param {string} repoDir
 * @param {string} rel
 * @returns {string | null}
 */
const readText = (repoDir, rel) => {
  try {
    // A CRLF checkout (core.autocrlf on Windows) would otherwise hide the shim marker and `uses:` line.
    return fs.readFileSync(path.join(repoDir, rel), "utf8").replaceAll("\r\n", "\n");
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT") return null;
    throw error;
  }
};

/** @param {readonly string[]} names */
const inManifestOrder = (names) => AGENT_NAMES.filter((name) => names.includes(name));

/**
 * Which agents to install. An existing `.agents/config.yaml` decides (its `agents:`, else all);
 * `--agents` applies only when setup will create that file, so the file stays the one place to edit.
 * `harness` is the configured harness when a config exists (`claude` by default), else null, so
 * the CLI can tell a first run (which may prompt or default) from a re-run.
 * @param {{ repoDir: string, agentsFlag: string[] | undefined }} options
 * @returns {{ agents: string[], source: "config" | "flag" | "default", harness: string | null }}
 */
export const readSelection = ({ repoDir, agentsFlag }) => {
  const config = readText(repoDir, CONFIG);
  if (config !== null) {
    if (agentsFlag) {
      throw new Error(
        `\`${CONFIG}\` already exists, so setup won't use --agents: edit \`agents:\` in \`${CONFIG}\` instead`,
      );
    }
    const listed = readConfiguredAgents(config);
    return {
      agents: listed ? inManifestOrder(listed) : [...AGENT_NAMES],
      source: "config",
      harness: readConfiguredHarness(config),
    };
  }
  if (agentsFlag) {
    const names = checkAgentNames(agentsFlag, "--agents", (message) => new Error(message));
    return { agents: inManifestOrder(names), source: "flag", harness: null };
  }
  return { agents: [...AGENT_NAMES], source: "default", harness: null };
};

/**
 * What to do with one agent's shim: a managed shim is regenerated (or removed when deselected);
 * an edited or unmanaged one only has its central ref rewritten and is never removed. A shim
 * pinned to a commit SHA keeps its pin unless `keepShaPins` is off (the user passed --ref).
 * @param {string} repoDir
 * @param {import("./manifest.mjs").AgentSpec} agent
 * @param {boolean} selected
 * @param {string} ref
 * @param {boolean} keepShaPins
 * @returns {Action | null}
 */
const planShim = (repoDir, agent, selected, ref, keepShaPins) => {
  const rel = `.github/workflows/${agent.shim}`;
  const existing = readText(repoDir, rel);
  if (existing === null) {
    return selected ? { path: rel, kind: "create", content: renderShim(agent, ref) } : null;
  }
  const { state } = classifyShim(existing);

  if (!selected) {
    if (state === "managed") return { path: rel, kind: "remove" };
    const reason =
      state === "edited"
        ? "not in agents:, but edited; delete it by hand"
        : "not in agents:, and not written by setup; left as is";
    return { path: rel, kind: "skip", reason };
  }

  const refs = centralRefs(existing);
  if (keepShaPins && refs.length > 0 && refs.every((pinned) => SHA.test(pinned)) && !refs.includes(ref)) {
    return { path: rel, kind: "skip", reason: "pinned to a commit; pass --ref to change it" };
  }

  if (state === "managed") {
    const content = renderShim(agent, ref);
    return content === existing ? { path: rel, kind: "unchanged" } : { path: rel, kind: "update", content };
  }
  const rewritten = rewriteRef(existing, ref);
  if (!rewritten.found) return { path: rel, kind: "skip", reason: "no central `uses:` line to update" };
  if (!rewritten.changed) return { path: rel, kind: "unchanged" };
  return { path: rel, kind: "update", reason: "edited locally; only the ref changed", content: rewritten.text };
};

/**
 * A starter `.agents/` file: created when missing, never changed once it exists.
 * @param {string} repoDir
 * @param {string} rel
 * @param {string} content
 * @returns {Action}
 */
const planStarter = (repoDir, rel, content) => {
  const existing = readText(repoDir, rel);
  if (existing === null) return { path: rel, kind: "create", content };
  if (existing === content) return { path: rel, kind: "unchanged" };
  return { path: rel, kind: "skip", reason: "already exists; left as is" };
};

/**
 * Whether config.yaml text still has a `plugins:` item in the v1 `@` form. False for text that
 * isn't valid YAML (readSelection rejects it first).
 * @param {string} text
 */
const hasOldPluginId = (text) => {
  /** @type {unknown} */
  let doc;
  try {
    doc = parse(text);
  } catch {
    return false;
  }
  if (doc === null || typeof doc !== "object" || !("plugins" in doc) || !Array.isArray(doc.plugins)) return false;
  return doc.plugins.some((entry) => typeof entry === "string" && entry.trim().startsWith("@"));
};

/**
 * `.agents/config.yaml`: created when missing. An existing one is changed to move a v1 `plugins:`
 * list to v2 (see migratePlugins) and, when `switchHarness` is set (a `--harness` that differs from
 * the configured one), to rewrite the `harness`/`model` keys. It is byte for byte otherwise, CRLF
 * included.
 * @param {string} repoDir
 * @param {string} content the starter, for a new file
 * @param {string | null} switchHarness the harness to switch to, or null to leave harness alone
 * @returns {Action}
 */
const planConfig = (repoDir, content, switchHarness) => {
  const existing = readText(repoDir, CONFIG);
  if (existing === null) return { path: CONFIG, kind: "create", content };
  const raw = fs.readFileSync(path.join(repoDir, CONFIG), "utf8");
  const { text: migratedText, migrated, warnings } = migratePlugins(raw);
  const text = switchHarness ? rewriteHarness(migratedText, switchHarness) : migratedText;
  // A layout the line reader didn't find (such as `? plugins`) must still be reported.
  if (warnings.length === 0 && hasOldPluginId(text)) warnings.push(handEditWarning());
  // `provider:` is opencode-only (docs/SETUP.md). rewriteHarness touches only harness/model, so
  // switching away from opencode leaves any active provider: behind, and parse-agents-config then
  // rejects the config — every agent run fails. We can't know what to do with a hand-tuned block,
  // so warn to remove it. (`^provider:` with no indent matches an active top-level key, not `# provider:`.)
  if (switchHarness && switchHarness !== "opencode" && /^provider:/m.test(text)) {
    warnings.push(
      `${CONFIG}: \`provider:\` only applies to opencode; remove it by hand now that the harness is ${switchHarness}, or the agents won't run.`,
    );
  }
  const extra = warnings.length > 0 ? { warnings } : {};
  if (text === raw) return { path: CONFIG, kind: "unchanged", ...extra };
  const reasons = [
    migrated > 0 && `migrated ${migrated} \`plugins:\` ${migrated === 1 ? "entry" : "entries"} to v2`,
    switchHarness && text !== migratedText && `switched harness to ${switchHarness}`,
  ].filter((reason) => typeof reason === "string");
  return { path: CONFIG, kind: "update", reason: reasons.join("; "), content: text, ...extra };
};

/**
 * Every file action for this run. Reads the repo, writes nothing.
 * `keepShaPins` leaves shims pinned to a commit SHA alone; the CLI turns it off for --ref.
 * `harness` sets the keys a new config writes; `switchHarness` rewrites them in an existing one.
 * @param {{ repoDir: string, agents: readonly string[], ref: string, writeAgentsToConfig: boolean, keepShaPins?: boolean, harness?: string, switchHarness?: string | null }} options
 * @returns {Action[]}
 */
export const planFiles = ({ repoDir, agents, ref, writeAgentsToConfig, keepShaPins = true, harness, switchHarness = null }) => {
  /** @type {Action[]} */
  const actions = [];
  for (const agent of AGENTS) {
    const action = planShim(repoDir, agent, agents.includes(agent.name), ref, keepShaPins);
    if (action) actions.push(action);
  }

  const selected = AGENTS.filter((agent) => agents.includes(agent.name));
  const config = configStarter(writeAgentsToConfig ? { agents: inManifestOrder(agents), harness } : { harness });
  actions.push(
    planStarter(repoDir, ".agents/CODING_STANDARDS.md", codingStandardsStarter()),
    planConfig(repoDir, config, switchHarness),
    planStarter(repoDir, ".agents/prompts/README.md", promptsReadme()),
    ...selected.flatMap((agent) =>
      agent.promptIds.map((id) => planStarter(repoDir, `.agents/prompts/${id}/README.md`, promptIdReadme(id))),
    ),
  );
  return actions;
};

/**
 * Writes creates and updates, deletes removes, and ignores skipped and unchanged files.
 * @param {string} repoDir
 * @param {readonly Action[]} actions
 */
export const applyFiles = (repoDir, actions) => {
  for (const action of actions) {
    const file = path.join(repoDir, ...action.path.split("/"));
    if (action.kind === "create" || action.kind === "update") {
      if (action.content === undefined) throw new Error(`no content to write for ${action.path}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, action.content);
    } else if (action.kind === "remove") {
      fs.rmSync(file);
    }
  }
};
