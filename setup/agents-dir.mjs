// Starter files setup writes to a consumer's `.agents/`, and reading `agents:` from its config.
//
// The defaults are copied here because this file runs from node_modules, where it can't import
// TypeScript. files.test.ts checks them against agents-config.ts and parse-agents-config.ts.
import { parse } from "yaml";
import { AGENT_NAMES } from "./manifest.mjs";

const SETUP_DOC = "https://github.com/ScaleupCopilot/ai-sdlc-workflow/blob/main/docs/SETUP.md";
const FILE = "`.agents/config.yaml`";

/** What each `.agents/config.yaml` key means when it is missing. */
export const DEFAULTS = {
  model: "claude-opus-4-8",
  /** The extra plugins (DEFAULT_PLUGINS), as `<owner>/<repo>:<plugin>@<ref>` lines. */
  plugins: ["anthropics/claude-plugins-official:context7@c9308d8f85c0dd11919e9c9620743e5246980241"],
  /** The names of the plugins always installed (REQUIRED_PLUGINS). */
  requiredPlugins: ["compound-engineering", "mattpocock-skills", "ponytail"],
  brain: true,
  agents: [...AGENT_NAMES],
};

/** `.agents/CODING_STANDARDS.md`: headings and hints only. */
export const codingStandardsStarter = () =>
  `# Coding standards

<!-- The agents read this file from the default branch. Fill in the sections that matter to this
project, delete the rest, or delete the file if you don't want the agents pointed at it. -->

## Languages and tools

<!-- Languages, frameworks and versions; the package manager; build and lint commands. -->

## Style

<!-- Naming, file layout, formatting, patterns to follow or avoid. -->

## Testing

<!-- Test framework, where tests live, what every change must cover, how to run them. -->

## Errors and logging

<!-- How errors are raised and handled, what gets logged and at what level. -->

## Security

<!-- Secrets handling, input validation, dependencies, anything an agent must never do. -->

## Commits and PRs

<!-- Commit message format, PR size and description, branch naming. -->
`;

/**
 * `.agents/config.yaml`: every key with its default, commented out. With `agents`, the
 * `agents:` key is written uncommented with that list.
 * @param {{ agents?: readonly string[] }} options
 */
export const configStarter = ({ agents }) => {
  const agentLines = agents
    ? ["agents:", ...agents.map((name) => `  - ${name}`)]
    : ["# agents:", ...DEFAULTS.agents.map((name) => `#   - ${name}`)];
  return [
    "# Settings for the ai-sdlc-workflow agents. The agents read this file from the default",
    "# branch. Every key is optional; a commented-out key shows its default. An unknown key or a",
    "# wrong type fails every agent run. See",
    `# ${SETUP_DOC}#per-repo-settings-agents`,
    "",
    "# The command that installs the project's dependencies. Default: no project install.",
    "# setup: npm ci",
    "",
    "# The Claude model the agents run on.",
    `# model: ${DEFAULTS.model}`,
    "",
    `# Extra plugins to install, each \`<owner>/<repo>:<plugin>[@<ref>]\` from a public GitHub`,
    "# marketplace repo; the ref is a branch, tag or full SHA (default: the repo's default branch).",
    `# ${DEFAULTS.requiredPlugins.join(", ")} are always installed; an entry with one`,
    "# of those names replaces its repo and ref. An empty list installs only those.",
    "# plugins:",
    ...DEFAULTS.plugins.map((plugin) => `#   - "${plugin}"`),
    "",
    "# Whether to install and mention the brain tools.",
    `# brain: ${DEFAULTS.brain}`,
    "",
    "# The agents the setup command installs wrapper workflows for. Default: all of them.",
    "# Change the list and run setup again to add or remove wrappers.",
    ...agentLines,
    "",
  ].join("\n");
};

/** `.agents/prompts/README.md`. */
export const promptsReadme = () =>
  `# Prompt overrides

Each agent's task prompt has an id. A folder \`.agents/prompts/<id>/\` may hold either or both of:

- \`append.md\`: added after the central prompt, under a \`## Project-specific instructions\`
  heading. This is the usual choice.
- \`prompt.md\`: replaces the central prompt. It must keep the agent's required placeholders, or
  that agent fails when it starts.

Overrides are read from the default branch only: a PR that changes them runs with the default
branch's prompts. Any other file in this folder (except a \`README.md\`), an unknown id, an empty
file or a nested folder fails every agent in the repo.

The ids, their required placeholders and the full rules are in
[Prompt overrides](${SETUP_DOC}#prompt-overrides-agentsprompts).
`;

/**
 * `.agents/prompts/<id>/README.md`.
 * @param {string} id
 */
export const promptIdReadme = (id) =>
  `# Overrides for \`${id}\`

Add \`append.md\` to add instructions after the central \`${id}\` prompt, or \`prompt.md\` to replace
it. See [../README.md](../README.md) for the rules.
`;

/** @param {string} message */
const invalid = (message) => new Error(`${FILE}: ${message}`);

/**
 * Checks a list of agent names the way the resolver checks `agents:`.
 * @param {unknown} value
 * @param {string} field how errors name the list, e.g. `agents`
 * @param {(message: string) => Error} [fail]
 * @returns {string[]}
 */
export const checkAgentNames = (value, field, fail = invalid) => {
  if (!Array.isArray(value)) throw fail(`\`${field}\` must be a list of agent names`);
  const seen = new Set();
  return value.map((entry, index) => {
    if (typeof entry !== "string" || entry.trim() === "") {
      throw fail(`\`${field}[${index}]\` must be a non-empty string`);
    }
    if (!AGENT_NAMES.includes(entry)) {
      throw fail(`\`${field}[${index}]\`: \`${entry}\` is not an agent (allowed: ${AGENT_NAMES.join(", ")})`);
    }
    if (seen.has(entry)) throw fail(`\`${field}[${index}]\`: \`${entry}\` is listed more than once`);
    seen.add(entry);
    return entry;
  });
};

/**
 * The `agents:` list in a config.yaml text, or null when the key is absent.
 * @param {string} text
 * @returns {string[] | null}
 */
export const readConfiguredAgents = (text) => {
  /** @type {unknown} */
  let doc;
  try {
    doc = parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw invalid(`not valid YAML (${reason})`);
  }
  if (doc === null || doc === undefined) return null;
  if (typeof doc !== "object" || Array.isArray(doc)) {
    throw invalid("must be a mapping of settings, such as `model: <name>`");
  }
  if (!("agents" in doc)) return null;
  return checkAgentNames(doc.agents, "agents");
};
