// Where a marketplace plugin's files and skills are. A marketplace repo holds
// `.claude-plugin/marketplace.json`, whose `plugins` entries each name a plugin and its `source`.
// The installer (install-plugins.ts) supports only these source shapes:
//
//   "./path"                                  a folder in the marketplace repo; a bare "path" is
//                                             under `metadata.pluginRoot`
//   { source: "url", url, sha?, path? }       another git repo, at `sha` or its default branch
//   { source: "github", repo, sha?, path? }   the same, as `<owner>/<repo>` on GitHub
//
// `path` on a url or github source is the plugin root inside that repo. Anything else (npm,
// git-subdir, ...) is unsupported and fails, naming the plugin.
import * as fs from "node:fs";
import * as path from "node:path";
import { isRecord } from "./agents-config";

type Json = Record<string, unknown>;

/** The parsed JSON in `file`, or undefined when it is missing or not JSON. */
export const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

export const isDir = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};

/** True when `child` is `parent` or inside it (both absolute). */
export const isInside = (parent: string, child: string): boolean => {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

export const MARKETPLACE_FILE = path.join(".claude-plugin", "marketplace.json");
export const PLUGIN_FILE = path.join(".claude-plugin", "plugin.json");

/** The marketplace manifest at `<marketplaceDir>/.claude-plugin/marketplace.json`, if any. */
export const readMarketplace = (marketplaceDir: string): Json | undefined => {
  const manifest = readJson(path.join(marketplaceDir, MARKETPLACE_FILE));
  return isRecord(manifest) ? manifest : undefined;
};

/** The marketplace's entry for `plugin`, if it lists one. */
export const marketplaceEntry = (manifest: Json, plugin: string): Json | undefined =>
  Array.isArray(manifest.plugins)
    ? manifest.plugins.find((candidate): candidate is Json => isRecord(candidate) && candidate.name === plugin)
    : undefined;

/**
 * A relative-path source's folder: a `./` or `../` path is relative to the marketplace root, a
 * bare one to `metadata.pluginRoot` (itself relative to the root). Not checked to stay inside.
 */
export const relativeSourceRoot = (marketplaceDir: string, manifest: Json, source: string): string => {
  const pluginRoot = isRecord(manifest.metadata) && typeof manifest.metadata.pluginRoot === "string"
    ? manifest.metadata.pluginRoot
    : ".";
  return /^\.\.?(\/|$)/.test(source)
    ? path.resolve(marketplaceDir, source)
    : path.resolve(marketplaceDir, pluginRoot, source);
};

/** Where a plugin's files come from, per the shapes in this file's header. */
export type PluginSource =
  | { readonly kind: "relative"; readonly root: string }
  | { readonly kind: "remote"; readonly url: string; readonly sha: string | null; readonly path: string | null };

// `<owner>/<repo>` for a github source, kept as narrow as a plugins: entry's repo.
const GITHUB_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/;
const FULL_SHA = /^[0-9a-f]{40}$/;

/** The https clone URL of `<owner>/<repo>` on GitHub. */
export const githubUrl = (repo: string): string => `https://github.com/${repo}.git`;

/**
 * Resolves `entry.source` per the supported shapes, or throws naming the plugin. `gitUrl` maps a
 * github `<owner>/<repo>` to its clone URL. A relative root outside the marketplace repo throws.
 */
export const resolvePluginSource = (
  plugin: string,
  marketplaceDir: string,
  manifest: Json,
  entry: Json,
  gitUrl: (repo: string) => string = githubUrl,
): PluginSource => {
  const source = entry.source;
  const unsupported = (why: string) =>
    new Error(`plugin ${plugin}: ${why}; supported sources are a relative path, {source: "url"} and {source: "github"}`);
  if (typeof source === "string") {
    const root = relativeSourceRoot(marketplaceDir, manifest, source);
    if (!isInside(marketplaceDir, root)) throw new Error(`plugin ${plugin}: source ${source} is outside the marketplace repo`);
    return { kind: "relative", root };
  }
  if (!isRecord(source)) throw unsupported(`source ${JSON.stringify(source)} is not supported`);
  const sha = source.sha;
  if (sha !== undefined && (typeof sha !== "string" || !FULL_SHA.test(sha))) {
    throw new Error(`plugin ${plugin}: source sha must be a full 40-character commit SHA, got ${JSON.stringify(sha)}`);
  }
  const subPath = source.path;
  if (subPath !== undefined && (typeof subPath !== "string" || subPath === "" || path.isAbsolute(subPath))) {
    throw new Error(`plugin ${plugin}: source path must be a relative path, got ${JSON.stringify(subPath)}`);
  }
  let url: string;
  if (source.source === "url") {
    if (typeof source.url !== "string" || source.url === "") throw unsupported("url source has no url");
    url = source.url;
  } else if (source.source === "github") {
    if (typeof source.repo !== "string" || !GITHUB_REPO.test(source.repo) || source.repo.includes("..")) {
      throw unsupported(`github source repo ${JSON.stringify(source.repo)} is not <owner>/<repo>`);
    }
    url = gitUrl(source.repo);
  } else {
    throw unsupported(`source type ${JSON.stringify(source.source)} is not supported`);
  }
  return { kind: "remote", url, sha: (sha as string | undefined) ?? null, path: (subPath as string | undefined) ?? null };
};

/**
 * The plugin's declared skill paths, resolved against its root: its marketplace entry's
 * `skills`, else its plugin.json's, else `skills/`. A declared list replaces the default, so a
 * plugin that lists its skills to leave out unfinished ones keeps them out. Not checked to exist.
 */
export const declaredSkillPaths = (root: string, entry: Json, pluginJson?: unknown): string[] => {
  const manifest = pluginJson ?? readJson(path.join(root, PLUGIN_FILE));
  const declared = entry.skills ?? (isRecord(manifest) ? manifest.skills : undefined);
  const paths = typeof declared === "string" ? [declared] : Array.isArray(declared) ? declared : ["skills"];
  return paths
    .filter((value): value is string => typeof value === "string")
    .map((value) => path.resolve(root, value));
};

/** The plugin's skill folders that exist (see declaredSkillPaths). */
export const skillDirsOf = (root: string, entry: Json, pluginJson?: unknown): string[] =>
  declaredSkillPaths(root, entry, pluginJson).filter(isDir);

/**
 * The bare skill names in a skill folder: the folder itself when it holds SKILL.md (a plugin may
 * list single skills), else each subfolder that holds SKILL.md. Sorted.
 */
export const skillNamesIn = (dir: string): string[] => {
  if (fs.existsSync(path.join(dir, "SKILL.md"))) return [path.basename(dir)];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((item) => item.isDirectory() && fs.existsSync(path.join(dir, item.name, "SKILL.md")))
    .map((item) => item.name)
    .sort();
};
