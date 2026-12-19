// The plugin manifest: what install-plugins.ts installed into the root-owned plugins folder
// (default /opt/agent-plugins, or AGENT_PLUGINS_DIR), at `<root>/manifest.json`. The harness
// wiring reads it to give Claude one --plugin-dir per plugin and opencode the skill folders, and
// the required-skill check reads it to find which skills are installed.
import * as fs from "node:fs";
import * as path from "node:path";
import { isRecord, PLUGIN_NAME_PATTERN } from "./agents-config";

/** The plugins folder when AGENT_PLUGINS_DIR is unset. */
export const DEFAULT_AGENT_PLUGINS_DIR = "/opt/agent-plugins";

export const PLUGIN_MANIFEST_FILE = "manifest.json";

export const PLUGIN_MANIFEST_VERSION = 1;

/** One installed plugin. Every path is absolute, in its final, root-owned place. */
export interface InstalledPlugin {
  /** The plugin's name: its marketplace entry name, plugin.json name and skill namespace. */
  readonly name: string;
  /** The plugin root, `<plugins folder>/<name>`: Claude's --plugin-dir. */
  readonly dir: string;
  /** The plugin's skill folders, in order, for opencode's `skills.paths`. May be empty. */
  readonly skillDirs: readonly string[];
  /** The bare names of the skills in those folders (`ce-plan`, not `compound-engineering:ce-plan`). */
  readonly skills: readonly string[];
  /** The marketplace repo, `<owner>/<repo>`; null for a plugin the install step generates. */
  readonly repo: string | null;
  /** The ref the entry asked for; null for the default branch or a generated plugin. */
  readonly ref: string | null;
  /** The commit the plugin's files came from; null for a generated plugin. */
  readonly commit: string | null;
}

export interface PluginManifest {
  readonly version: typeof PLUGIN_MANIFEST_VERSION;
  readonly plugins: readonly InstalledPlugin[];
}

/** The plugins folder: AGENT_PLUGINS_DIR, else /opt/agent-plugins. */
export const agentPluginsDir = (env: NodeJS.ProcessEnv = process.env): string =>
  env.AGENT_PLUGINS_DIR || DEFAULT_AGENT_PLUGINS_DIR;

// The same characters a plugins: entry allows in a plugin name; never "." or "..".
const PLUGIN_NAME = new RegExp(`^${PLUGIN_NAME_PATTERN}$`);
/** A full 40-character commit SHA. */
export const FULL_SHA = /^[0-9a-f]{40}$/;

const isName = (value: unknown): value is string =>
  typeof value === "string" && PLUGIN_NAME.test(value) && value !== "." && value !== "..";

const isAbsolutePath = (value: unknown): value is string => typeof value === "string" && path.isAbsolute(value);

const nullableString = (value: unknown): value is string | null =>
  value === null || (typeof value === "string" && value !== "");

/** Checks a parsed manifest, throwing on the first problem. */
export const checkPluginManifest = (value: unknown): PluginManifest => {
  const bad = (why: string): never => {
    throw new Error(`plugin manifest: ${why}`);
  };
  if (!isRecord(value)) return bad("not a JSON object");
  if (value.version !== PLUGIN_MANIFEST_VERSION) return bad(`version must be ${PLUGIN_MANIFEST_VERSION}, got ${JSON.stringify(value.version)}`);
  if (!Array.isArray(value.plugins)) return bad("plugins is not a list");
  const names = new Set<string>();
  const plugins = value.plugins.map((item, index): InstalledPlugin => {
    const at = `plugins[${index}]`;
    if (!isRecord(item)) return bad(`${at} is not an object`);
    const { name, dir, skillDirs, skills, repo, ref, commit } = item;
    if (!isName(name)) return bad(`${at}.name ${JSON.stringify(name)} is not a plugin name`);
    if (names.has(name)) return bad(`${at}: plugin ${name} is listed twice`);
    names.add(name);
    const label = `${at} (${name})`;
    if (!isAbsolutePath(dir)) return bad(`${label}.dir must be an absolute path`);
    if (!Array.isArray(skillDirs) || !skillDirs.every(isAbsolutePath)) return bad(`${label}.skillDirs must be a list of absolute paths`);
    if (!Array.isArray(skills) || !skills.every(isName)) return bad(`${label}.skills must be a list of skill names`);
    if (!nullableString(repo)) return bad(`${label}.repo must be a string or null`);
    if (!nullableString(ref)) return bad(`${label}.ref must be a string or null`);
    if (commit !== null && !(typeof commit === "string" && FULL_SHA.test(commit))) {
      return bad(`${label}.commit must be a full commit SHA or null`);
    }
    return { name, dir, skillDirs: [...skillDirs], skills: [...skills], repo, ref, commit };
  });
  return { version: PLUGIN_MANIFEST_VERSION, plugins };
};

/**
 * The manifest in `dir` (default: agentPluginsDir()). Throws when it is missing, unreadable or
 * malformed: a run without its plugins must fail, not carry on without them.
 */
export const readPluginManifest = (dir: string = agentPluginsDir()): PluginManifest => {
  const file = path.join(dir, PLUGIN_MANIFEST_FILE);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    throw new Error(`plugin manifest ${file} is missing or unreadable: ${error instanceof Error ? error.message : String(error)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`plugin manifest ${file} is not valid JSON`);
  }
  try {
    return checkPluginManifest(parsed);
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
};
