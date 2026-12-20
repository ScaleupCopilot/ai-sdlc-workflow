// Installs the resolved plugins root-owned and read-only, and writes the plugin manifest. The
// agent job runs this after "Install agent settings" and before it drops sudo:
//
//   PLUGINS="$PLUGINS" agent-tsx agents/shared/install-plugins.ts <prompt-id>[,<prompt-id>...]
//
// Args:
//   <prompt-id>  the prompts the run uses, comma-separated (triage: `triage-format,triage-dedupe`);
//                they decide what is installed (agent-plugins.ts selectInstall())
// Env:
//   PLUGINS             the prepare job's `plugins` output: one `<owner>/<repo>:<plugin>[@<ref>]`
//                       per line (blank lines ignored), REQUIRED_PLUGINS merged with the global
//                       `plugins:`
//   RUNNER_TEMP         where the repos are fetched and the tree is staged (never the workspace)
//   AGENT_PLUGINS_DIR   the plugins folder, default /opt/agent-plugins; must not exist yet
//   AGENT_TOOLS_DIR     where install-plugins.sh is, default /opt/agent-tools
//   GITHUB_STEP_SUMMARY when set, gets a plugin / ref / commit table
//   BRAIN_SKILLS_DIR    the pinned mindmuxai/brain.md checkout's skills folder; empty or unset
//                       when brain is off
//   LOCAL_SKILLS_DIR    the vendored skills, default /opt/agent-code/skills (the trusted copy)
//   PLUGIN_GIT_TIMEOUT_MS  the limit on each git command, default 120000; a positive integer
//   AGENTS_CONFIG_DIR   the root-owned settings folder: agents-config.json holds the consumer's
//                       per-prompt additions; repo-skills.json, when present, the repo's own skills
//
// Of PLUGINS it installs only what the prompts need: the central plugins their skills (and
// INSTALLED_EXTRAS) use, every global extra, and the plugins the consumer added for them, each
// replacing an entry with its name. For each entry it fetches the marketplace repo at the ref (a branch, tag or full SHA) with no
// credentials, resolves the plugin's source (plugin-source.ts), fetching a url or github source
// as a second repo, checks plugin.json, and stages the plugin. Only when every plugin staged does
// install-plugins.sh copy the tree into place, so a failure installs nothing. Every failure names
// the plugin.
//
// After the fetched plugins it generates one more, `agent-skills`, from local folders: of the
// brain skills (`brain-*`, when brain is on) and the vendored skills (VENDORED_SKILLS), those the
// prompts declare, plus brain-page when brain is on (the `brain` command runs from it). It is
// installed and listed in the manifest like any other plugin, with no repo, ref or commit, and is
// left out when it would have no skills.
//
// Last, when the consumer repo has skills of its own (repo-skills.ts: read from its default
// branch in the prepare job, installed root-owned in AGENTS_CONFIG_DIR), it generates `repo-skills`
// from them the same way.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parsePromptIds, selectInstall } from "./agent-plugins";
import {
  AGENT_SKILLS_PLUGIN,
  agentsConfigDir,
  GENERATED_PLUGINS,
  formatPluginEntry,
  isRecord,
  parsePluginEntry,
  PLUGIN_ENTRY_FORMAT,
  readPromptAdditions,
  type PluginEntry,
  VENDORED_SKILLS,
} from "./agents-config";
import {
  agentPluginsDir,
  checkPluginManifest,
  PLUGIN_MANIFEST_FILE,
  PLUGIN_MANIFEST_VERSION,
  type InstalledPlugin,
  type PluginManifest,
} from "./plugin-manifest";
import {
  declaredSkillPaths,
  githubUrl,
  isDir,
  isInside,
  marketplaceEntry,
  PLUGIN_FILE,
  readJson,
  readMarketplace,
  resolvePluginSource,
  skillNamesIn,
} from "./plugin-source";
import { readRepoSkillsFile, REPO_SKILLS_PLUGIN, type RepoSkills } from "./repo-skills";

/** Parses the `PLUGINS` text: one entry per non-blank line. Throws naming a bad line. */
export const parsePluginList = (text: string): PluginEntry[] => {
  const entries: PluginEntry[] = [];
  const names = new Set<string>();
  for (const [index, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (!line) continue;
    const entry = parsePluginEntry(line);
    if (!entry) throw new Error(`plugins line ${index + 1}: "${line}" is not ${PLUGIN_ENTRY_FORMAT}`);
    if (names.has(entry.plugin)) throw new Error(`plugins line ${index + 1}: plugin ${entry.plugin} is listed twice`);
    names.add(entry.plugin);
    entries.push(entry);
  }
  return entries;
};

/** A fetched repo: where it is on disk and the commit checked out. */
interface Fetched {
  readonly dir: string;
  readonly commit: string;
}

// No credentials reach git: no helper, no prompt, no askpass. The agent job holds no GitHub
// token anyway; this keeps a runner-level helper from being used either.
const GIT_ENV: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_TERMINAL_PROMPT: "0",
  GIT_ASKPASS: "",
  SSH_ASKPASS: "",
  GCM_INTERACTIVE: "never",
};
// No credentials, and a fetch that stalls (under 1000 bytes/s for 30s) is abandoned rather than
// left to hang the job.
const GIT_CONFIG = [
  "-c", "credential.helper=",
  "-c", "core.askPass=",
  "-c", "advice.detachedHead=false",
  "-c", "http.lowSpeedLimit=1000",
  "-c", "http.lowSpeedTime=30",
];

/** The default limit on one git command, in ms. */
export const DEFAULT_GIT_TIMEOUT_MS = 120_000;

/**
 * The limit on one git command: PLUGIN_GIT_TIMEOUT_MS, else DEFAULT_GIT_TIMEOUT_MS. Throws when
 * it is set to anything but a positive integer.
 */
export const gitTimeoutMs = (env: NodeJS.ProcessEnv = process.env): number => {
  const raw = env.PLUGIN_GIT_TIMEOUT_MS?.trim();
  if (!raw) return DEFAULT_GIT_TIMEOUT_MS;
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    throw new Error(`PLUGIN_GIT_TIMEOUT_MS "${env.PLUGIN_GIT_TIMEOUT_MS}" must be a positive integer (milliseconds)`);
  }
  return Number(raw);
};

const runGit = (args: string[], timeout: number, cwd?: string): string =>
  execFileSync("git", [...GIT_CONFIG, ...args], {
    cwd,
    env: GIT_ENV,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout,
  });

const timedOut = (error: unknown): boolean =>
  isRecord(error) && (error.code === "ETIMEDOUT" || (error.signal === "SIGTERM" && error.status === null));

const gitError = (error: unknown): string => {
  const stderr = isRecord(error) && typeof error.stderr === "string" ? error.stderr : "";
  return (stderr || (error instanceof Error ? error.message : String(error))).trim();
};

/**
 * The error for a failed git command in fetchRepo: a timeout says so (naming `what`), anything
 * else gets `otherwise` and git's stderr.
 */
const gitFailure = (error: unknown, what: string, url: string, timeout: number, otherwise: string): Error =>
  timedOut(error)
    ? new Error(`${what}: git timed out after ${timeout} ms fetching ${url} (PLUGIN_GIT_TIMEOUT_MS raises the limit)`)
    : new Error(`${what}: ${otherwise} (${gitError(error)})`);

/**
 * Fetches `url` at `ref` (null: the default branch) into a new folder `dir`, shallow. Fetching
 * by ref, not `clone --branch`, so the ref may be a full SHA as well as a branch or tag. `what`
 * names the plugin and repo in errors. Each git command is limited to gitTimeoutMs().
 */
export const fetchRepo = (url: string, ref: string | null, dir: string, what: string): Fetched => {
  const timeout = gitTimeoutMs();
  // Probe the repo first, so a missing repo reads differently from a missing ref. GitHub answers
  // a private repo exactly like a missing one when there are no credentials.
  try {
    runGit(["ls-remote", "--", url, "HEAD"], timeout);
  } catch (error) {
    throw gitFailure(error, what, url, timeout, `repo ${url} not found or private`);
  }
  fs.mkdirSync(dir, { recursive: true });
  try {
    runGit(["init", "--quiet", dir], timeout);
    runGit(["fetch", "--quiet", "--depth", "1", "--no-tags", "--", url, ref ?? "HEAD"], timeout, dir);
  } catch (error) {
    throw gitFailure(error, what, url, timeout, `ref ${ref ?? "HEAD (default branch)"} not found in ${url}`);
  }
  try {
    runGit(["checkout", "--quiet", "--detach", "FETCH_HEAD"], timeout, dir);
    return { dir, commit: runGit(["rev-parse", "HEAD"], timeout, dir).trim() };
  } catch (error) {
    throw gitFailure(error, what, url, timeout, `checking out the fetched ${url} failed`);
  }
};

/**
 * Copies a plugin root to `to`, without `.git`. Symlinks are copied as what they point at, and
 * must point inside `repoDir`: the staged tree holds no links into the fetch folder or the host.
 * `from` itself must resolve inside `repoDir` too, so a root reached through a symlinked parent
 * folder (`./link/sub`, `link` pointing elsewhere) fails rather than copying host files.
 */
const copyPlugin = (from: string, to: string, repoDir: string, plugin: string, within = "its repo"): void => {
  const realRepo = fs.realpathSync(repoDir);
  if (!isInside(realRepo, fs.realpathSync(from))) {
    throw new Error(`plugin ${plugin}: ${path.relative(repoDir, from) || "."} resolves through a symlink to outside ${within}`);
  }
  fs.cpSync(from, to, {
    recursive: true,
    dereference: true,
    filter: (src) => {
      if (path.basename(src) === ".git") return false;
      if (fs.lstatSync(src).isSymbolicLink()) {
        let real: string;
        try {
          real = fs.realpathSync(src);
        } catch {
          throw new Error(`plugin ${plugin}: symlink ${path.relative(repoDir, src)} is broken`);
        }
        if (!isInside(realRepo, real)) {
          throw new Error(`plugin ${plugin}: symlink ${path.relative(repoDir, src)} points outside ${within}`);
        }
      }
      return true;
    },
  });
  addOwnerWrite(to);
};

/**
 * cpSync keeps each file's mode, so a copy of a read-only source (the root-owned
 * /opt/agent-code/skills) is read-only too, and the scratch folder could not be removed.
 * install-plugins.sh makes the installed tree read-only again.
 */
const addOwnerWrite = (target: string): void => {
  const stat = fs.lstatSync(target);
  if (stat.isSymbolicLink()) return;
  fs.chmodSync(target, stat.mode | 0o200);
  if (stat.isDirectory()) for (const name of fs.readdirSync(target)) addOwnerWrite(path.join(target, name));
};

export interface StagePluginOptions {
  /** Scratch folder for this plugin's fetches; must not exist yet or be empty. */
  readonly workDir: string;
  /** The staging tree; the plugin goes to `<stageDir>/<name>`. */
  readonly stageDir: string;
  /** The final plugins folder, for the manifest's paths. */
  readonly targetDir: string;
  /** Maps `<owner>/<repo>` (an entry's repo, or a github source) to a clone URL. */
  readonly gitUrl?: (repo: string) => string;
  /** Whether a url source may use file:// (tests only). Otherwise it must be https://. */
  readonly allowFileUrls?: boolean;
}

/** True when two lists of resolved skill paths hold the same set of paths. */
const sameSkillPaths = (a: readonly string[], b: readonly string[]): boolean => {
  const setA = new Set(a);
  const setB = new Set(b);
  return setA.size === setB.size && [...setA].every((dir) => setB.has(dir));
};

/**
 * Fetches, resolves and checks one plugin, copies it to `<stageDir>/<name>`, and returns its
 * manifest entry with paths under `targetDir`. When the marketplace entry's `skills` differ from
 * the plugin's own, the staged plugin.json gets the entry's list. Throws naming the plugin.
 */
export const stagePlugin = (entry: PluginEntry, options: StagePluginOptions): InstalledPlugin => {
  const { plugin } = entry;
  const gitUrl = options.gitUrl ?? githubUrl;
  if (plugin === PLUGIN_MANIFEST_FILE || GENERATED_PLUGINS.includes(plugin)) throw new Error(`plugin ${plugin}: that name is reserved`);
  const what = `plugin ${plugin} (${formatPluginEntry(entry)})`;
  const marketplace = fetchRepo(gitUrl(entry.repo), entry.ref, path.join(options.workDir, "marketplace"), what);

  const manifest = readMarketplace(marketplace.dir);
  if (!manifest) throw new Error(`${what}: ${entry.repo} has no valid .claude-plugin/marketplace.json`);
  const listed = marketplaceEntry(manifest, plugin);
  if (!listed) throw new Error(`${what}: ${entry.repo}'s marketplace has no plugin named ${plugin}`);

  const source = resolvePluginSource(plugin, marketplace.dir, manifest, listed, gitUrl);
  let root: string;
  let from: Fetched;
  if (source.kind === "relative") {
    root = source.root;
    from = marketplace;
  } else {
    const allowed = options.allowFileUrls ? /^(https|file):\/\// : /^https:\/\//;
    if (!allowed.test(source.url)) throw new Error(`${what}: source url ${source.url} is not https://`);
    from = fetchRepo(source.url, source.sha, path.join(options.workDir, "source"), what);
    root = source.path ? path.resolve(from.dir, source.path) : from.dir;
    if (!isInside(from.dir, root)) throw new Error(`${what}: source path ${source.path} is outside ${source.url}`);
  }
  if (!isDir(root)) throw new Error(`${what}: plugin folder ${path.relative(from.dir, root) || "."} does not exist`);

  const pluginJson = readJson(path.join(root, PLUGIN_FILE));
  if (!isRecord(pluginJson)) {
    const strict = listed.strict === false ? " (strict: false entries without one are not supported)" : "";
    throw new Error(`${what}: no valid .claude-plugin/plugin.json in the plugin folder${strict}`);
  }
  if (pluginJson.name !== plugin) {
    throw new Error(`${what}: plugin.json name ${JSON.stringify(pluginJson.name)} must equal the entry name ${plugin}, the skill namespace`);
  }
  const declared = declaredSkillPaths(root, listed, pluginJson);
  for (const dir of declared) {
    if (!isInside(root, dir)) throw new Error(`${what}: skills path ${path.relative(root, dir)} is outside the plugin folder`);
  }

  const staged = path.join(options.stageDir, plugin);
  copyPlugin(root, staged, from.dir, plugin);
  // Claude loads the plugin with --plugin-dir, which reads only plugin.json's `skills` (else
  // skills/), never the marketplace entry. When the entry's `skills` resolve to a different set,
  // write that set into the staged plugin.json, so Claude loads what the manifest lists.
  if (!sameSkillPaths(declared, declaredSkillPaths(root, {}, pluginJson))) {
    const skills = declared.map((dir) => `./${path.relative(root, dir).split(path.sep).join("/")}`);
    fs.writeFileSync(path.join(staged, PLUGIN_FILE), `${JSON.stringify({ ...pluginJson, skills }, null, 2)}\n`);
  }
  const finalDir = path.join(options.targetDir, plugin);
  const skillDirs: string[] = [];
  const skills: string[] = [];
  for (const dir of declared) {
    const stagedDir = path.join(staged, path.relative(root, dir));
    if (!isDir(stagedDir)) continue;
    const finalSkillDir = path.join(finalDir, path.relative(root, dir));
    if (!skillDirs.includes(finalSkillDir)) skillDirs.push(finalSkillDir);
    for (const name of skillNamesIn(stagedDir)) if (!skills.includes(name)) skills.push(name);
  }
  return { name: plugin, dir: finalDir, skillDirs, skills, repo: entry.repo, ref: entry.ref, commit: from.commit };
};

/** Where the vendored skills are when LOCAL_SKILLS_DIR is unset: the trusted copy of this repo. */
const DEFAULT_LOCAL_SKILLS_DIR = "/opt/agent-code/skills";

export interface AgentSkillsSources {
  /** The brain checkout's skills folder, whose `brain-*` skills are copied; null when brain is off. */
  readonly brainSkillsDir: string | null;
  /** The folder holding the vendored skills (VENDORED_SKILLS). */
  readonly localSkillsDir: string;
  /**
   * The skills to include (brain-page is added when brain is on); omitted, every brain and
   * vendored skill.
   */
  readonly skills?: readonly string[];
}

/** The brain skill the `brain` command runs from (its bin/brain.mjs): installed whenever brain is on. */
export const BRAIN_CLI_SKILL = "brain-page";

/**
 * The staging folder for a plugin the install step generates, `<stageDir>/<name>`; throws when it
 * is already there.
 */
const newGeneratedPlugin = (name: string, stageDir: string): string => {
  const staged = path.join(stageDir, name);
  if (fs.existsSync(staged)) throw new Error(`plugin ${name}: ${staged} already exists`);
  return staged;
};

/**
 * Writes a generated plugin's plugin.json and returns its manifest entry, its skills being the
 * folders under `<staged>/skills`, with paths under `targetDir`.
 */
const finishGeneratedPlugin = (name: string, description: string, staged: string, targetDir: string): InstalledPlugin => {
  fs.mkdirSync(path.dirname(path.join(staged, PLUGIN_FILE)), { recursive: true });
  fs.writeFileSync(path.join(staged, PLUGIN_FILE), `${JSON.stringify({ name, description }, null, 2)}\n`);
  const finalDir = path.join(targetDir, name);
  return {
    name,
    dir: finalDir,
    skillDirs: [path.join(finalDir, "skills")],
    skills: skillNamesIn(path.join(staged, "skills")),
    repo: null,
    ref: null,
    commit: null,
  };
};

const hasSkill = (dir: string): boolean => fs.existsSync(path.join(dir, "SKILL.md"));

/**
 * Generates the `agent-skills` plugin at `<stageDir>/agent-skills`: a plugin.json and a copy of
 * each selected skill under skills/. Symlinks are copied as what they point at, and must stay
 * inside their source folder. Returns its manifest entry with paths under `targetDir`, or null
 * when no skill is selected. Throws naming the plugin and, for a missing or unknown skill, the skill.
 */
export const stageAgentSkills = (sources: AgentSkillsSources, stageDir: string, targetDir: string): InstalledPlugin | null => {
  const what = `plugin ${AGENT_SKILLS_PLUGIN}`;
  const brainOn = sources.brainSkillsDir !== null;
  const wanted = sources.skills === undefined ? null : new Set([...sources.skills, ...(brainOn ? [BRAIN_CLI_SKILL] : [])]);
  const selected = (name: string): boolean => wanted === null || wanted.has(name);
  for (const name of wanted ?? []) {
    if (!(VENDORED_SKILLS as readonly string[]).includes(name) && !(brainOn && name.startsWith("brain-"))) {
      throw new Error(`${what}: no skill ${name}${name.startsWith("brain-") ? " (brain is off)" : ""}`);
    }
  }
  const copies: { name: string; from: string; sourceDir: string }[] = [];
  if (sources.brainSkillsDir !== null) {
    const dir = sources.brainSkillsDir;
    if (!isDir(dir)) throw new Error(`${what}: brain skills folder ${dir} does not exist`);
    const names = fs.readdirSync(dir)
      .filter((name) => name.startsWith("brain-") && hasSkill(path.join(dir, name)))
      .sort();
    if (names.length === 0) throw new Error(`${what}: brain skills folder ${dir} has no brain-* skills`);
    for (const name of wanted ?? []) {
      if (name.startsWith("brain-") && !names.includes(name)) throw new Error(`${what}: brain skill ${name} is missing from ${dir}`);
    }
    for (const name of names.filter(selected)) copies.push({ name, from: path.join(dir, name), sourceDir: dir });
  }
  for (const name of VENDORED_SKILLS.filter(selected)) {
    const from = path.join(sources.localSkillsDir, name);
    if (!hasSkill(from)) throw new Error(`${what}: skill ${name} is missing from ${sources.localSkillsDir}`);
    copies.push({ name, from, sourceDir: sources.localSkillsDir });
  }
  if (copies.length === 0) return null;

  const staged = newGeneratedPlugin(AGENT_SKILLS_PLUGIN, stageDir);
  const stagedSkills = path.join(staged, "skills");
  for (const copy of copies) {
    copyPlugin(copy.from, path.join(stagedSkills, copy.name), copy.sourceDir, AGENT_SKILLS_PLUGIN, "its source folder");
  }
  return finishGeneratedPlugin(
    AGENT_SKILLS_PLUGIN,
    "Skills the agent workflows install from local folders: the brain skills and the vendored build-ticket, build-feature-map and find-docs (Context7).",
    staged,
    targetDir,
  );
};

/**
 * Generates the `repo-skills` plugin at `<stageDir>/repo-skills` from the consumer repo's skills:
 * a plugin.json and each skill's files under skills/<name>/. Returns its manifest entry with paths
 * under `targetDir`. `skills` is already checked (checkRepoSkills), so every path is relative and
 * stays inside its skill folder.
 */
export const stageRepoSkills = (skills: RepoSkills, stageDir: string, targetDir: string): InstalledPlugin => {
  const staged = newGeneratedPlugin(REPO_SKILLS_PLUGIN, stageDir);
  const stagedSkills = path.join(staged, "skills");
  for (const skill of skills.skills) {
    const skillDir = path.join(stagedSkills, skill.name);
    for (const file of skill.files) {
      const target = path.join(skillDir, ...file.path.split("/"));
      if (!isInside(skillDir, target)) throw new Error(`plugin ${REPO_SKILLS_PLUGIN}: skill ${skill.name}: ${file.path} is outside its folder`);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(file.content, "base64"), { mode: file.executable ? 0o755 : 0o644 });
    }
  }
  return finishGeneratedPlugin(REPO_SKILLS_PLUGIN, "The consumer repository's own skills, from its default branch.", staged, targetDir);
};

/** Writes `<stageDir>/manifest.json`, checked first. */
export const writePluginManifest = (stageDir: string, plugins: readonly InstalledPlugin[]): PluginManifest => {
  const manifest = checkPluginManifest({ version: PLUGIN_MANIFEST_VERSION, plugins });
  fs.writeFileSync(path.join(stageDir, PLUGIN_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
};

/** A generated plugin lists its skills by name in the summary, a fetched one by count. */
const summarySkills = (plugin: InstalledPlugin): string =>
  plugin.repo === null && plugin.skills.length > 0 ? `${plugin.skills.length}: ${plugin.skills.join(", ")}` : String(plugin.skills.length);

/** The step-summary table: plugin, repo, ref and commit, headed by the prompts when given. */
export const pluginSummary = (plugins: readonly InstalledPlugin[], ids: readonly string[] = []): string =>
  [
    ids.length > 0 ? `### Agent plugins for ${ids.join(", ")}` : "### Agent plugins",
    "",
    "| Plugin | Repo | Ref | Commit | Skills |",
    "| --- | --- | --- | --- | --- |",
    ...plugins.map((plugin) =>
      `| ${plugin.name} | ${plugin.repo ?? "(generated)"} | ${plugin.ref ?? "default branch"} | ${plugin.commit ? `\`${plugin.commit}\`` : "-"} | ${summarySkills(plugin)} |`),
    "",
  ].join("\n");

export interface InstallPluginsOptions {
  readonly entries: readonly PluginEntry[];
  /** Scratch folder for fetches and staging; removed afterwards. */
  readonly workDir: string;
  /** The final plugins folder. */
  readonly targetDir: string;
  /** install-plugins.sh. */
  readonly script: string;
  /** Extra env for install-plugins.sh (tests set INSTALL_SUDO and INSTALL_OWNER). */
  readonly scriptEnv?: NodeJS.ProcessEnv;
  readonly gitUrl?: (repo: string) => string;
  readonly allowFileUrls?: boolean;
  /**
   * Where the generated `agent-skills` plugin's skills come from, and which; omitted, or with no
   * skill selected, it is not generated.
   */
  readonly agentSkills?: AgentSkillsSources;
  /** The consumer repo's own skills; omitted, null or empty, `repo-skills` is not generated. */
  readonly repoSkills?: RepoSkills | null;
}

/**
 * Stages every entry, then the generated `agent-skills` plugin when `agentSkills` is given, then
 * `repo-skills` when `repoSkills` has any, writes the manifest, then runs install-plugins.sh to
 * copy the tree into `targetDir` root-owned and read-only. Throws naming the plugin; nothing is installed then.
 */
export const installPlugins = (options: InstallPluginsOptions): PluginManifest => {
  const stageDir = path.join(options.workDir, "stage");
  fs.mkdirSync(stageDir, { recursive: true });
  try {
    const plugins = options.entries.map((entry, index) =>
      stagePlugin(entry, {
        workDir: path.join(options.workDir, "fetch", String(index)),
        stageDir,
        targetDir: options.targetDir,
        gitUrl: options.gitUrl,
        allowFileUrls: options.allowFileUrls,
      }));
    const agentSkills = options.agentSkills ? stageAgentSkills(options.agentSkills, stageDir, options.targetDir) : null;
    if (agentSkills) plugins.push(agentSkills);
    if (options.repoSkills && options.repoSkills.skills.length > 0) {
      plugins.push(stageRepoSkills(options.repoSkills, stageDir, options.targetDir));
    }
    const manifest = writePluginManifest(stageDir, plugins);
    try {
      execFileSync("bash", [options.script, stageDir], {
        env: { ...process.env, ...options.scriptEnv, AGENT_PLUGINS_DIR: options.targetDir },
        stdio: ["ignore", "inherit", "pipe"],
        encoding: "utf8",
      });
    } catch (error) {
      throw new Error(`installing the plugins into ${options.targetDir} failed: ${gitError(error)}`);
    }
    return manifest;
  } finally {
    fs.rmSync(options.workDir, { recursive: true, force: true });
  }
};

const isCli = process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  const { fail } = await import("./common");
  try {
    const runnerTemp = process.env.RUNNER_TEMP;
    if (!runnerTemp) throw new Error("RUNNER_TEMP is not set");
    if (!process.argv[2]) throw new Error("usage: install-plugins.ts <prompt-id>[,<prompt-id>...]");
    const ids = parsePromptIds(process.argv[2]);
    const configDir = agentsConfigDir();
    const selection = selectInstall(parsePluginList(process.env.PLUGINS ?? ""), ids, readPromptAdditions(configDir));
    const targetDir = agentPluginsDir();
    const manifest = installPlugins({
      entries: selection.entries,
      workDir: fs.mkdtempSync(path.join(runnerTemp, "agent-plugins-")),
      targetDir,
      script: path.join(process.env.AGENT_TOOLS_DIR || "/opt/agent-tools", "install-plugins.sh"),
      agentSkills: {
        brainSkillsDir: process.env.BRAIN_SKILLS_DIR || null,
        localSkillsDir: process.env.LOCAL_SKILLS_DIR || DEFAULT_LOCAL_SKILLS_DIR,
        skills: selection.agentSkills,
      },
      repoSkills: readRepoSkillsFile(configDir),
    });
    console.log(`Plugins for ${ids.join(", ")}:`);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, pluginSummary(manifest.plugins, ids));
    for (const plugin of manifest.plugins) {
      const from = plugin.repo ? `${plugin.repo}@${plugin.commit}` : "generated";
      console.log(`plugin ${plugin.name}: ${from}, ${plugin.skills.length} skill(s)${plugin.skills.length ? `: ${plugin.skills.join(", ")}` : ""}`);
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
