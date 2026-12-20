// Starter files setup writes to a consumer's `.agents/`, and reading `agents:` from its config.
//
// The defaults are copied here because this file runs from node_modules, where it can't import
// TypeScript. files.test.ts checks them against agents-config.ts and parse-agents-config.ts.
import { isDeepStrictEqual } from "node:util";
import { parse, parseAllDocuments } from "yaml";
import { AGENT_NAMES } from "./manifest.mjs";

const SETUP_DOC = "https://github.com/ScaleupCopilot/ai-sdlc-workflow/blob/main/docs/SETUP.md";
const FILE = "`.agents/config.yaml`";

/** The agent harnesses a repo can choose in `harness:` (HARNESS_NAMES in agents-config.ts). */
export const HARNESS_NAMES = ["claude", "opencode"];

/** The active placeholder `model` written for a new opencode config: valid provider/model form,
 * but not a real model, so the summary tells the user to replace it. */
export const OPENCODE_MODEL_PLACEHOLDER = "provider/model";

/** The `model` to write for a harness: the Claude default, or the opencode placeholder.
 * @param {string} harness */
export const starterModel = (harness) => (harness === "opencode" ? OPENCODE_MODEL_PLACEHOLDER : DEFAULTS.model);

/** What each `.agents/config.yaml` key means when it is missing. */
export const DEFAULTS = {
  harness: "claude",
  model: "claude-opus-4-8",
  /** The extra plugins (DEFAULT_PLUGINS), as `<owner>/<repo>:<plugin>@<ref>` lines. */
  /** @type {string[]} */
  plugins: [],
  /** The names of the required plugins (REQUIRED_PLUGINS), installed for the agents whose prompts use them. */
  requiredPlugins: ["compound-engineering", "mattpocock-skills", "ponytail"],
  brain: true,
  agents: [...AGENT_NAMES],
};

/**
 * The v1 plugin IDs (`@owner/marketplace/plugin`) of the former defaults, and the v2 entry for
 * each (LEGACY_PLUGIN_IDS in parse-agents-config.ts).
 */
export const LEGACY_PLUGIN_IDS = {
  "@EveryInc/every-marketplace/compound-engineering": "EveryInc/compound-engineering-plugin:compound-engineering",
  "@mattpocock/mattpocock/mattpocock-skills": "mattpocock/skills:mattpocock-skills",
  "@MoxyWolfLLC/moxywolf-plugins/ponytail": "MoxyWolfLLC/moxywolf-plugins:ponytail",
  "@anthropics/claude-plugins-official/context7": "anthropics/claude-plugins-official:context7",
};

/** The example extra in the starter config: the context7 MCP plugin, a v1 default. */
const CONTEXT7_MCP_EXAMPLE = "anthropics/claude-plugins-official:context7";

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
 * `agents:` key is written uncommented with that list. With `harness: "opencode"`, the `harness`
 * and `model` keys are written uncommented, because opencode needs an explicit `provider/model`.
 * @param {{ agents?: readonly string[], harness?: string }} options
 */
export const configStarter = ({ agents, harness = DEFAULTS.harness }) => {
  const agentLines = agents
    ? ["agents:", ...agents.map((name) => `  - ${name}`)]
    : ["# agents:", ...DEFAULTS.agents.map((name) => `#   - ${name}`)];
  // opencode routes through a provider, so it needs an active harness and a provider/model model;
  // claude keeps every key commented (its defaults apply).
  const harnessLines =
    harness === "claude"
      ? [
          "# The agent harness the agents run on: claude or opencode. Default: claude.",
          `# harness: ${DEFAULTS.harness}`,
          "",
          "# The model the agents run on.",
          `# model: ${DEFAULTS.model}`,
        ]
      : [
          "# The agent harness the agents run on: claude or opencode. Default: claude.",
          `harness: ${harness}`,
          "",
          "# The model the agents run on. opencode needs `provider/model` form; replace this placeholder.",
          `model: ${starterModel(harness)}`,
        ];
  return [
    "# Settings for the ai-sdlc-workflow agents. The agents read this file from the default",
    "# branch. Every key is optional; a commented-out key shows its default. An unknown key or a",
    "# wrong type fails every agent run. See",
    `# ${SETUP_DOC}#per-repo-settings-agents`,
    "",
    "# The command that installs the project's dependencies. Default: no project install.",
    "# setup: npm ci",
    "",
    ...harnessLines,
    "",
    `# Extra plugins to install for every agent, each \`<owner>/<repo>:<plugin>[@<ref>]\` from a public GitHub`,
    "# marketplace repo; the ref is a branch, tag or full SHA (default: the repo's default branch).",
    `# ${DEFAULTS.requiredPlugins.join(", ")} are always installed for the agents that use them; an entry with one`,
    "# of those names replaces its repo and ref. Default: no extras. Context7 docs lookup comes",
    "# built in (the find-docs skill); its MCP plugin, which loads only on claude, is an example:",
    "# plugins:",
    ...(DEFAULTS.plugins.length > 0 ? DEFAULTS.plugins : [CONTEXT7_MCP_EXAMPLE]).map((plugin) => `#   - "${plugin}"`),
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

Beside either one, a \`config.yaml\` may add plugins (\`plugins:\`, in the \`.agents/config.yaml\`
form) and required skills (\`skills:\`, as \`<plugin>:<skill>\`) for that agent only.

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
it. With either, \`config.yaml\` can add plugins and required skills for this agent. See
[../README.md](../README.md) for the rules.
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

/**
 * The `harness` value in a config.yaml text, `claude` when the key is absent. Validates it the way
 * the resolver does, so a bad value fails here too.
 * @param {string} text
 * @returns {string}
 */
export const readConfiguredHarness = (text) => {
  /** @type {unknown} */
  let doc;
  try {
    doc = parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw invalid(`not valid YAML (${reason})`);
  }
  if (doc === null || doc === undefined) return DEFAULTS.harness;
  if (typeof doc !== "object" || Array.isArray(doc)) {
    throw invalid("must be a mapping of settings, such as `model: <name>`");
  }
  if (!("harness" in doc)) return DEFAULTS.harness;
  if (typeof doc.harness !== "string" || !HARNESS_NAMES.includes(doc.harness)) {
    throw invalid(`\`harness\` must be one of: ${HARNESS_NAMES.join(", ")}`);
  }
  return doc.harness;
};

/**
 * Sets a top-level scalar `key:` in config.yaml text to `value`, leaving every other byte alone.
 * Replaces an active `key:` line's value, uncomments a `# key: ...` default line, or appends the
 * key at the end.
 * @param {string} text @param {string} key @param {string} value
 */
const setScalarKey = (text, key, value) => {
  const active = new RegExp(`^([ \\t]*)${key}:.*$`, "m");
  if (active.test(text)) return text.replace(active, `$1${key}: ${value}`);
  const commented = new RegExp(`^([ \\t]*)#[ \\t]*${key}:.*$`, "m");
  if (commented.test(text)) return text.replace(commented, `$1${key}: ${value}`);
  const nl = text === "" || text.endsWith("\n") ? "" : "\n";
  return `${text}${nl}${key}: ${value}\n`;
};

/**
 * Switches an existing config.yaml to `harness`, rewriting both the `harness` and `model` keys
 * (claude → the default model, opencode → the provider/model placeholder). Everything else is kept.
 * @param {string} text @param {string} harness
 * @returns {string}
 */
export const rewriteHarness = (text, harness) =>
  setScalarKey(setScalarKey(text, "harness", harness), "model", starterModel(harness));

const PLUGIN_FORMAT = "<owner>/<repo>:<plugin>[@<ref>]";
const PLUGINS_DOC = "docs/SETUP.md#plugins";
/** An item that starts with `@`: the v1 registry form. A v2 entry has `@` only before its ref. */
const OLD_ID = /(?:^|[\s[,"'])@[A-Za-z0-9]/;
const ITEM = /^([ \t]*)-([ \t]+)(.*)$/;
const BLANK_OR_COMMENT = /^[ \t]*(?:#.*)?$/;

/** The plugin name of a v2 entry, `<owner>/<repo>:<plugin>[@<ref>]`. @param {string} entry */
const pluginName = (entry) => entry.slice(entry.indexOf(":") + 1).split("@")[0];

/** Whether a v2 entry names one of the always-installed plugins. @param {string} entry */
const isRequiredEntry = (entry) => DEFAULTS.requiredPlugins.includes(pluginName(entry));

/** The plugin names of the former defaults that aren't always installed (context7), sorted. */
const FORMER_DEFAULT_EXTRAS = Object.values(LEGACY_PLUGIN_IDS)
  .filter((entry) => !isRequiredEntry(entry))
  .map(pluginName)
  .sort();

/** What to do with each former default by hand, for a list setup can't edit. */
const handMapping = () => {
  const entries = Object.entries(LEGACY_PLUGIN_IDS);
  const required = entries.filter(([, entry]) => isRequiredEntry(entry));
  const rewritten = entries.filter(([, entry]) => !isRequiredEntry(entry));
  return [
    `delete ${required.map(([old]) => `"${old}"`).join(", ")} (installed for the agents that use them)`,
    ...rewritten.map(([old, entry]) => `replace "${old}" with "${entry}"`),
  ].join("; ");
};

/** The warning for a `plugins:` list setup leaves for a hand edit. */
export const handEditWarning = () =>
  `${FILE}: setup can't edit this \`plugins:\` list, so it is left as is. Edit it by hand: ${handMapping()}. Write any other \`@\` entry as \`${PLUGIN_FORMAT}\` (see ${PLUGINS_DOC}).`;

/**
 * Each YAML document in a text as plain data, without its top-level `plugins` key; null when the
 * text isn't valid YAML.
 * @param {string} text
 * @returns {unknown[] | null}
 */
const withoutPlugins = (text) => {
  const docs = parseAllDocuments(text);
  // Comments alone parse as no document: the same settings as an empty mapping.
  if (docs.length === 0) return [{}];
  if (docs.some((doc) => doc.errors.length > 0)) return null;
  return docs.map((doc) => {
    const value = doc.toJS() ?? {};
    if (typeof value !== "object" || Array.isArray(value)) return value;
    const { plugins: _plugins, ...rest } = /** @type {Record<string, unknown>} */ (value);
    return rest;
  });
};

/**
 * One block-list item's value: its quote, the unquoted text, and what follows it (spaces and a
 * `# comment`). Null for anything else, such as an escaped string, a mapping or a flow value.
 * @param {string} rest the line after `- `
 * @returns {{ quote: string, value: string, tail: string } | null}
 */
const parseItem = (rest) => {
  let match = /^"([^"\\]*)"([ \t]*|[ \t]+#.*)$/.exec(rest);
  if (match) return { quote: '"', value: match[1], tail: match[2] };
  match = /^'((?:[^']|'')*)'([ \t]*|[ \t]+#.*)$/.exec(rest);
  if (match) return { quote: "'", value: match[1].replaceAll("''", "'"), tail: match[2] };
  match = /^(\S(?:.*?\S)?)((?:[ \t]+#.*)?[ \t]*)$/.exec(rest);
  if (match && !/^[[\]{}&*!|>%`#'"]/.test(match[1]) && !/:[ \t]/.test(match[1])) {
    return { quote: "", value: match[1], tail: match[2] };
  }
  return null;
};

/**
 * Moves a v1 `plugins:` list in config.yaml text to v2: deletes the lines for the former required
 * plugins (always installed now, at the pinned version), rewrites the former context7 line, and
 * leaves every other byte alone. A list of only the former defaults loses its key and items, so
 * v2's defaults apply (Context7 then comes as the built-in find-docs skill). A list left empty
 * becomes `plugins: []`: no extras, the same as v2's defaults. A context7 line listed with other
 * extras is kept, rewritten, as the consumer's choice. Any other `@` ID, or a list this line reader can't edit safely, is left as is and
 * warned about. A former context7 whose v2 entry is already listed is deleted, not duplicated.
 * The key may be quoted, and a leading BOM is kept. An edit that would change any other setting
 * (checked by parsing before and after) is dropped for the hand-edit warning. Running it on its
 * own output changes nothing.
 * @param {string} text
 * @returns {{ text: string, migrated: number, warnings: string[] }}
 */
export const migratePlugins = (text) => {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const lines = text.slice(bom.length).split(/(?<=\n)/);
  const KEY = /^(plugins|"plugins"|'plugins')[ \t]*:/;
  const keyIndex = lines.findIndex((line) => KEY.test(line));
  if (keyIndex === -1) return { text, migrated: 0, warnings: [] };

  const split = (/** @type {string} */ line) => {
    const eol = /\r?\n$/.exec(line)?.[0] ?? "";
    return { body: line.slice(0, line.length - eol.length), eol };
  };
  const key = split(lines[keyIndex]);
  const [keyText, keyName] = /** @type {RegExpExecArray} */ (KEY.exec(key.body));
  const afterColon = key.body.slice(keyText.length);
  const byHand = handEditWarning();

  // The lines that belong to the key: up to the next top-level key or document marker.
  let end = keyIndex + 1;
  while (end < lines.length && !/^(?:[^\s#\-\]}]|---|\.\.\.)/.test(lines[end])) end += 1;
  const region = [afterColon, ...lines.slice(keyIndex + 1, end).map((line) => split(line).body)];
  const hasOldId = region.some((line) => !/^[ \t]*#/.test(line) && OLD_ID.test(line.replace(/[ \t]#.*$/, "")));

  // A value on the key line: a flow list (`[ ... ]`), `[]`, null or a scalar. Never edited.
  if (!BLANK_OR_COMMENT.test(afterColon)) {
    return { text, migrated: 0, warnings: hasOldId ? [byHand] : [] };
  }

  /** @type {{ index: number, indent: string, gap: string, eol: string, item: ReturnType<typeof parseItem> }[]} */
  const items = [];
  let listIndent = -1;
  let unsafe = false;
  let index = keyIndex + 1;
  for (; index < lines.length; index += 1) {
    const { body, eol } = split(lines[index]);
    if (BLANK_OR_COMMENT.test(body)) continue;
    const indent = /^[ \t]*/.exec(body)?.[0].length ?? 0;
    const match = ITEM.exec(body);
    if (listIndent === -1) {
      if (!match) break;
      listIndent = indent;
    }
    if (match && indent === listIndent) {
      const item = parseItem(match[3]);
      if (!item) unsafe = true;
      items.push({ index, indent: match[1], gap: match[2], eol, item });
    } else if (indent > listIndent) {
      unsafe = true; // a continuation line or a nested value
    } else {
      break;
    }
  }
  if (items.length === 0) return { text, migrated: 0, warnings: [] };
  if (unsafe) return { text, migrated: 0, warnings: hasOldId ? [byHand] : [] };

  const out = [...lines];
  /** @type {string[]} */
  const warnings = [];
  let migrated = 0;
  let kept = 0;
  /** @param {string} value */
  const legacyEntry = (value) => /** @type {Record<string, string>} */ (LEGACY_PLUGIN_IDS)[value.trim()];
  /** The plugin names of the v2 entries already in the list, so a rewrite never duplicates one. */
  const names = new Set(
    items
      .map(({ item }) => /** @type {NonNullable<typeof item>} */ (item).value.trim())
      .filter((value) => !legacyEntry(value) && value.includes(":"))
      .map(pluginName),
  );
  /** The plugin names of kept entries rewritten from a former default; null once any other entry is kept. */
  /** @type {string[] | null} */
  let rewrittenOnly = [];
  for (const { index: at, indent, gap, eol, item } of items) {
    const { quote, value, tail } = /** @type {NonNullable<typeof item>} */ (item);
    const entry = legacyEntry(value);
    if (entry && (isRequiredEntry(entry) || names.has(pluginName(entry)))) {
      out[at] = "";
      migrated += 1;
      continue;
    }
    kept += 1;
    if (entry) {
      out[at] = `${indent}-${gap}${quote}${entry}${quote}${tail}${eol}`;
      migrated += 1;
      names.add(pluginName(entry));
      rewrittenOnly?.push(pluginName(entry));
      continue;
    }
    rewrittenOnly = null;
    if (value.trim().startsWith("@")) {
      warnings.push(
        `${FILE}: \`plugins:\` entry \`${value.trim()}\` is an old plugin ID that setup can't migrate, so it is left as is. ` +
          `v2 runs fail until it is written as \`${PLUGIN_FORMAT}\` (see ${PLUGINS_DOC}).`,
      );
    }
  }
  if (
    rewrittenOnly &&
    rewrittenOnly.length > 0 &&
    [...rewrittenOnly].sort().join() === FORMER_DEFAULT_EXTRAS.join()
  ) {
    // Only former defaults were listed: drop the key and its items, so v2's defaults apply (the
    // required plugins, with Context7 as the built-in find-docs skill) rather than an unpinned
    // context7 line. Indented comments under the key go too: left behind, they would join a block
    // scalar (`|`, `>`) above the key. Blank lines and column-0 comments stay.
    out[keyIndex] = "";
    for (const { index: at } of items) out[at] = "";
    for (let at = keyIndex + 1; at < end; at += 1) {
      if (/^[ \t]+#/.test(lines[at])) out[at] = "";
    }
  } else if (kept === 0) {
    const comment = /[ \t]+#.*$/.exec(afterColon)?.[0] ?? "";
    out[keyIndex] = `${keyName}: []${comment}${key.eol}`;
  }
  const result = bom + out.join("");
  if (migrated === 0) return { text, migrated, warnings };

  // A line edit must never change another setting: left to a hand edit if the YAML says it would.
  // Text that isn't valid YAML to begin with (setup rejects it before this) can't be compared.
  const before = withoutPlugins(text);
  if (before !== null && !isDeepStrictEqual(before, withoutPlugins(result))) {
    return { text, migrated: 0, warnings: [byHand] };
  }
  return { text: result, migrated, warnings };
};
