// Reads the consumer repo's own skills (repo-skills.ts) from the git objects of a ref, never the
// working tree. Only resolve-config.ts imports this, so the agents never load the `yaml` package.
//
// Each REPO_SKILL_FOLDERS folder at the ref holds one folder per skill with a SKILL.md whose
// frontmatter has `name` (equal to the folder name) and `description`. Files directly in a skills
// folder (a README) are skipped. A symlink inside a skill is replaced by what it points at, which
// must be inside that skill's folder. A skills folder that is a symlink to another supported
// folder (`.claude/skills -> ../.agents/skills`) is read once, as that folder. Anything else
// wrong (a missing or invalid SKILL.md, a symlink out of the skill, a submodule, a name in two
// folders, too much content) fails, naming every bad skill, so a mistake can't silently drop one.
//
// A skill the caller says to ignore (a copy of one the workflow installs itself, which `setup
// --skills-only` puts in `.claude/skills/`) is skipped before any of those checks and reported.
import { execFileSync } from "node:child_process";
import * as path from "node:path";
import { parse } from "yaml";
import { isRecord } from "./agents-config";
import {
  isSkillName,
  MAX_REPO_SKILLS_BYTES,
  MAX_SKILL_NAME_LENGTH,
  REPO_SKILL_FOLDERS,
  REPO_SKILLS_VERSION,
  type RepoSkill,
  type RepoSkillFile,
  type RepoSkills,
} from "./repo-skills";

const SKILL_FILE = "SKILL.md";
const SYMLINK_MODE = "120000";
/** Symlinks followed while resolving one path, before it counts as a loop. */
const MAX_LINK_HOPS = 16;

/** One `git ls-tree` entry. */
interface TreeEntry {
  readonly mode: string;
  readonly type: string;
  readonly object: string;
}

const gitBytes = (repoDir: string, args: string[]): Buffer =>
  execFileSync("git", args, { cwd: repoDir, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });

const gitText = (repoDir: string, args: string[]): string => gitBytes(repoDir, args).toString("utf8");

/** Orders `[key, value]` pairs by key, by UTF-16 code unit like the default sort (not locale-aware). */
const byKey = <T>([a]: [string, T], [b]: [string, T]): number => (a < b ? -1 : a > b ? 1 : 0);

/** Parses `git ls-tree -z` output into a map of path to entry. */
const parseListing = (listing: string): Map<string, TreeEntry> => {
  const entries = new Map<string, TreeEntry>();
  for (const line of listing.split("\0").filter(Boolean)) {
    const tab = line.indexOf("\t");
    const [mode, type, object] = line.slice(0, tab).split(" ");
    entries.set(line.slice(tab + 1), { mode, type, object });
  }
  return entries;
};

/** The entry for exactly `file` at `ref`, or null when there is none. */
const entryAt = (repoDir: string, ref: string, file: string): TreeEntry | null =>
  parseListing(gitText(repoDir, ["ls-tree", "-z", ref, "--", file])).get(file) ?? null;

/** Normalizes a `/` path relative to some root; `..` at the start means it left the root. */
const normalize = (value: string): string => {
  const normal = path.posix.normalize(value);
  return normal === "." ? "" : normal.replace(/\/$/, "");
};

const leavesRoot = (normal: string): boolean => normal === ".." || normal.startsWith("../") || path.posix.isAbsolute(normal);

/** A skill folder's files, read from its recursive listing, with its symlinks resolved. */
class SkillTree {
  private readonly dirs = new Set<string>();

  constructor(
    private readonly repoDir: string,
    private readonly entries: Map<string, TreeEntry>,
  ) {
    for (const file of entries.keys()) {
      const parts = file.split("/");
      for (let i = 1; i < parts.length; i++) this.dirs.add(parts.slice(0, i).join("/"));
    }
  }

  private linkTarget(entry: TreeEntry): string {
    return gitText(this.repoDir, ["cat-file", "blob", entry.object]);
  }

  /**
   * Resolves `file` (relative to the skill folder) through any symlinks in it to a regular file
   * or a folder. Throws a message naming `shown` when it leaves the folder, is broken or loops.
   */
  resolve(file: string, shown: string, hops = 0): { kind: "file"; entry: TreeEntry } | { kind: "dir"; path: string } {
    const parts = file === "" ? [] : file.split("/");
    let current = "";
    for (let i = 0; i < parts.length; i++) {
      const next = current ? `${current}/${parts[i]}` : parts[i];
      const entry = this.entries.get(next);
      if (entry && entry.mode === SYMLINK_MODE) {
        if (hops >= MAX_LINK_HOPS) throw new Error(`symlink ${shown} loops`);
        const target = this.linkTarget(entry);
        if (path.posix.isAbsolute(target)) throw new Error(`symlink ${shown} points outside its skill folder (${target})`);
        const joined = normalize(path.posix.join(path.posix.dirname(next), target, ...parts.slice(i + 1)));
        if (leavesRoot(joined)) throw new Error(`symlink ${shown} points outside its skill folder (${target})`);
        return this.resolve(joined, shown, hops + 1);
      }
      if (entry) {
        if (entry.type !== "blob") throw new Error(`${shown} is a submodule, which a skill can't hold`);
        if (i === parts.length - 1) return { kind: "file", entry };
        throw new Error(`symlink ${shown} is broken`);
      }
      if (!this.dirs.has(next)) throw new Error(`symlink ${shown} is broken`);
      current = next;
    }
    return { kind: "dir", path: current };
  }

  /**
   * Every file under `dir` as `[path under dest, entry]`, following symlinks. `depth` counts the
   * folder symlinks expanded on the way, so one that contains itself fails as a loop.
   */
  files(dir: string, dest: string, depth = 0): [string, TreeEntry][] {
    if (depth > MAX_LINK_HOPS) throw new Error(`a symlink under ${dest || "the skill folder"} loops`);
    const prefix = dir ? `${dir}/` : "";
    const out: [string, TreeEntry][] = [];
    for (const [file, entry] of this.entries) {
      if (!file.startsWith(prefix)) continue;
      const rest = file.slice(prefix.length);
      const target = dest ? `${dest}/${rest}` : rest;
      if (entry.mode !== SYMLINK_MODE) {
        if (entry.type !== "blob") throw new Error(`${target} is a submodule, which a skill can't hold`);
        out.push([target, entry]);
        continue;
      }
      const resolved = this.resolve(file, target);
      if (resolved.kind === "file") {
        out.push([target, resolved.entry]);
      } else {
        if (resolved.path === "" || file === resolved.path || file.startsWith(`${resolved.path}/`)) {
          throw new Error(`symlink ${target} points at a folder that contains it`);
        }
        out.push(...this.files(resolved.path, target, depth + 1));
      }
    }
    return out;
  }
}

/** SKILL.md's frontmatter `name` and `description`, or the reason it is invalid. */
export const parseSkillFrontmatter = (text: string): { name: unknown; description: unknown } | string => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return "SKILL.md must start with YAML frontmatter between `---` lines";
  let data: unknown;
  try {
    data = parse(match[1]);
  } catch (error) {
    return `SKILL.md frontmatter is not valid YAML (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`;
  }
  if (!isRecord(data)) return "SKILL.md frontmatter must be a YAML mapping";
  return { name: data.name, description: data.description };
};

/**
 * Where a skills folder that is a symlink (`entry`) points, if that is another supported folder;
 * null when the folder is a real folder. Throws for a symlink anywhere else.
 */
const aliasOf = (repoDir: string, folder: string, entry: TreeEntry): string | null => {
  if (entry.mode !== SYMLINK_MODE) return null;
  const target = gitText(repoDir, ["cat-file", "blob", entry.object]);
  const resolved = normalize(path.posix.join(path.posix.dirname(folder), target));
  if ((REPO_SKILL_FOLDERS as readonly string[]).includes(resolved) && resolved !== folder) return resolved;
  throw new Error(`\`${folder}\` is a symlink to \`${target}\`; it must be a folder, or a symlink to one of ${REPO_SKILL_FOLDERS.join(", ")}`);
};

export interface ReadRepoSkillsResult {
  readonly repoSkills: RepoSkills;
  /** Where each ignored skill is, `<folder>/<name>`. */
  readonly ignored: readonly string[];
}

/**
 * The repo skills at `ref`, validated, minus those `ignore` names. Throws naming every problem;
 * an empty list when no supported folder holds a skill.
 */
export const readRepoSkills = (
  repoDir: string,
  ref: string,
  ignore: (name: string) => boolean = () => false,
): ReadRepoSkillsResult => {
  const ignored: string[] = [];
  const problems: string[] = [];
  const skills: RepoSkill[] = [];
  const foundIn = new Map<string, string>();
  let totalBytes = 0;

  for (const folder of REPO_SKILL_FOLDERS) {
    const top = entryAt(repoDir, ref, folder);
    if (top === null) continue;
    try {
      if (aliasOf(repoDir, folder, top) !== null) continue; // read as the folder it points at
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
      continue;
    }
    if (top.type !== "tree") {
      problems.push(`\`${folder}\` must be a folder, but it is a ${top.type === "blob" ? "file" : top.type}`);
      continue;
    }

    const listing = parseListing(gitText(repoDir, ["ls-tree", "-r", "-z", `${ref}:${folder}`]));
    const bySkill = new Map<string, Map<string, TreeEntry>>();
    for (const [file, entry] of listing) {
      const slash = file.indexOf("/");
      if (slash === -1) {
        // A file directly in the skills folder (a README) is not a skill. A symlink or submodule
        // here would be one, but can't be loaded as one: say so rather than skip it silently.
        if (entry.mode === SYMLINK_MODE) problems.push(`\`${folder}/${file}\`: a skill can't be a symlink; commit the skill folder itself`);
        else if (entry.type !== "blob") problems.push(`\`${folder}/${file}\`: a skill can't be a submodule`);
        continue;
      }
      const name = file.slice(0, slash);
      let files = bySkill.get(name);
      if (!files) bySkill.set(name, (files = new Map()));
      files.set(file.slice(slash + 1), entry);
    }

    for (const [name, entries] of [...bySkill].sort(byKey)) {
      const source = `${folder}/${name}`;
      const fail = (why: string) => problems.push(`skill \`${source}\`: ${why}`);
      if (ignore(name)) {
        ignored.push(source);
        continue;
      }
      if (!isSkillName(name)) {
        fail(`the folder name must be lowercase letters and digits in hyphen-separated words, at most ${MAX_SKILL_NAME_LENGTH} characters`);
        continue;
      }
      const earlier = foundIn.get(name);
      if (earlier !== undefined) {
        fail(`a skill named \`${name}\` is also in \`${earlier}\`; skill names must be unique across ${REPO_SKILL_FOLDERS.join(", ")}`);
        continue;
      }
      foundIn.set(name, folder);

      const tree = new SkillTree(repoDir, entries);
      let resolved: [string, TreeEntry][];
      try {
        if (!entries.has(SKILL_FILE)) {
          fail("has no SKILL.md");
          continue;
        }
        resolved = tree.files("", "");
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
        continue;
      }

      const files: RepoSkillFile[] = [];
      let skillMd: Buffer | null = null;
      for (const [file, entry] of resolved.sort(byKey)) {
        const bytes = gitBytes(repoDir, ["cat-file", "blob", entry.object]);
        totalBytes += bytes.length;
        if (file === SKILL_FILE) skillMd = bytes;
        files.push({ path: file, executable: entry.mode === "100755", content: bytes.toString("base64") });
      }
      if (skillMd === null) {
        fail("has no SKILL.md");
        continue;
      }
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(skillMd);
      } catch {
        fail("SKILL.md is not UTF-8 text");
        continue;
      }
      const frontmatter = parseSkillFrontmatter(text);
      if (typeof frontmatter === "string") {
        fail(frontmatter);
        continue;
      }
      if (frontmatter.name !== name) {
        fail(`SKILL.md \`name\` must equal the folder name \`${name}\`, got ${JSON.stringify(frontmatter.name ?? null)}`);
        continue;
      }
      if (typeof frontmatter.description !== "string" || frontmatter.description.trim() === "") {
        fail("SKILL.md needs a non-empty `description`, which tells the agent when to use the skill");
        continue;
      }
      skills.push({ name, description: frontmatter.description.trim(), source, files });
    }
  }

  if (totalBytes > MAX_REPO_SKILLS_BYTES) {
    problems.push(
      `the skills hold ${Math.ceil(totalBytes / 1024)} KiB of files, over the ${MAX_REPO_SKILLS_BYTES / 1024 / 1024} MiB limit`,
    );
  }
  if (problems.length > 0) throw new Error(`Invalid repo skills: ${problems.join("; ")}`);
  return { repoSkills: { version: REPO_SKILLS_VERSION, skills }, ignored };
};
