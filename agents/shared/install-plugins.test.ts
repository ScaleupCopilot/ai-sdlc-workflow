// Run: npx tsx --test agents/shared/install-plugins.test.ts
// Every repo is a local git fixture fetched over file://; nothing touches the network.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { AGENTS_CONFIG_FILE, formatPluginEntry, mergePlugins, type PluginEntry } from "./agents-config";
import { type AgentSkillsSources, DEFAULT_GIT_TIMEOUT_MS, gitTimeoutMs, installPlugins, parsePluginList, pluginSummary } from "./install-plugins";
import { checkPluginManifest, readPluginManifest, type InstalledPlugin } from "./plugin-manifest";
import { checkRepoSkills, readRepoSkillsFile, type RepoSkills } from "./repo-skills";

const temps: string[] = [];
const tempDir = (prefix: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
};
after(() => {
  for (const dir of temps) {
    if (!fs.existsSync(dir)) continue; // installPlugins removes its own work folder
    execFileSync("chmod", ["-R", "u+w", dir]);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
};

const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** Fixture repos live at `<root>/<owner>/<repo>`; `url` maps `<owner>/<repo>` to them. */
const fixtures = () => {
  const root = tempDir("plugin-repos-");
  const dirOf = (repo: string) => path.join(root, repo);
  return {
    url: (repo: string) => `file://${dirOf(repo)}`,
    /** Commits `files` (path -> content, objects as JSON) to `repo`, creating it; returns the SHA. */
    commit: (repo: string, files: Record<string, unknown>, symlinks: Record<string, string> = {}) => {
      const dir = dirOf(repo);
      if (!fs.existsSync(path.join(dir, ".git"))) {
        fs.mkdirSync(dir, { recursive: true });
        git(dir, "init", "--quiet");
      }
      for (const [file, content] of Object.entries(files)) write(path.join(dir, file), content);
      for (const [link, target] of Object.entries(symlinks)) {
        fs.mkdirSync(path.dirname(path.join(dir, link)), { recursive: true });
        fs.symlinkSync(target, path.join(dir, link));
      }
      git(dir, "add", "-A");
      git(dir, "commit", "--quiet", "-m", "c");
      return git(dir, "rev-parse", "HEAD");
    },
    tag: (repo: string, name: string) => git(dirOf(repo), "tag", name),
    branch: (repo: string, name: string) => git(dirOf(repo), "branch", name),
  };
};

const pluginJson = (name: string) => ({ name, version: "1.0.0" });
const SCRIPT = path.join(import.meta.dirname, "../../agent-tools/install-plugins.sh");

interface InstallSetup {
  /** The fixture repos entries are fetched from; default: a fresh, empty set. */
  readonly repos?: ReturnType<typeof fixtures>;
  /** The generated agent-skills plugin's sources; omitted, it is not generated. */
  readonly agentSkills?: AgentSkillsSources;
  /** The repo's own skills; omitted, repo-skills is not generated. */
  readonly repoSkills?: RepoSkills | null;
}

/** installPlugins options for a fresh target and scratch folder, fetching over file://. */
const installOptions = ({ repos = fixtures(), agentSkills, repoSkills }: InstallSetup, entries: PluginEntry[]) => ({
  entries,
  workDir: tempDir("plugin-work-"),
  targetDir: path.join(tempDir("agent-plugins-"), "opt", "agent-plugins"),
  script: SCRIPT,
  scriptEnv: { INSTALL_SUDO: "", INSTALL_OWNER: "" },
  gitUrl: repos.url,
  allowFileUrls: true,
  agentSkills,
  repoSkills,
});

/** Runs installPlugins into a fresh target; returns the target and the manifest. */
const install = (setup: InstallSetup, entries: PluginEntry[] = []) => {
  const options = installOptions(setup, entries);
  return { targetDir: options.targetDir, manifest: installPlugins(options) };
};

/**
 * Runs installPlugins expecting a failure; checks that no plugins folder appeared and the scratch
 * folder is gone, and returns the message.
 */
const installFails = (setup: InstallSetup, entries: PluginEntry[] = []) => {
  const options = installOptions(setup, entries);
  const { targetDir, workDir } = options;
  try {
    installPlugins(options);
  } catch (error) {
    assert.equal(fs.existsSync(targetDir), false, "a failed install leaves no plugins folder");
    assert.equal(fs.existsSync(workDir), false, "a failed install removes its scratch folder");
    return (error as Error).message;
  }
  assert.fail("expected installPlugins to throw");
};

const entry = (repo: string, plugin: string, ref: string | null = null): PluginEntry => ({ repo, plugin, ref });
const only = (plugins: readonly InstalledPlugin[]): InstalledPlugin => {
  assert.equal(plugins.length, 1);
  return plugins[0];
};

describe("installPlugins", () => {
  it("installs a relative-path plugin, listing its skills and commit in the manifest", () => {
    const repos = fixtures();
    const sha = repos.commit("moxy/plugins", {
      ".claude-plugin/marketplace.json": { name: "moxy", plugins: [{ name: "ponytail", source: "./plugins/ponytail" }] },
      "plugins/ponytail/.claude-plugin/plugin.json": pluginJson("ponytail"),
      "plugins/ponytail/skills/ponytail-review/SKILL.md": "# review",
      "plugins/ponytail/skills/ponytail-fix/SKILL.md": "# fix",
      "plugins/ponytail/skills/not-a-skill/README.md": "x",
      "plugins/other/skills/x/SKILL.md": "# other",
    });
    const { targetDir, manifest } = install({ repos }, [entry("moxy/plugins", "ponytail")]);
    const dir = path.join(targetDir, "ponytail");
    assert.deepEqual(only(manifest.plugins), {
      name: "ponytail",
      dir,
      skillDirs: [path.join(dir, "skills")],
      skills: ["ponytail-fix", "ponytail-review"],
      repo: "moxy/plugins",
      ref: null,
      commit: sha,
    });
    assert.ok(fs.existsSync(path.join(dir, "skills", "ponytail-review", "SKILL.md")));
    assert.equal(fs.existsSync(path.join(targetDir, "other")), false, "only the plugin folder is copied");
    assert.deepEqual(readPluginManifest(targetDir), manifest, "the installed manifest reads back");
    assert.throws(() => fs.writeFileSync(path.join(dir, "skills", "ponytail-review", "SKILL.md"), "x"), /EACCES|EPERM/);
  });

  it("resolves a bare source under metadata.pluginRoot", () => {
    const repos = fixtures();
    repos.commit("o/m", {
      ".claude-plugin/marketplace.json": { metadata: { pluginRoot: "./plugins" }, plugins: [{ name: "bare", source: "bare" }] },
      "plugins/bare/.claude-plugin/plugin.json": pluginJson("bare"),
      "plugins/bare/skills/a/SKILL.md": "# a",
    });
    const { manifest } = install({ repos }, [entry("o/m", "bare")]);
    assert.deepEqual(only(manifest.plugins).skills, ["a"]);
  });

  it("installs a plugin whose source is the marketplace root, without its .git folder", () => {
    const repos = fixtures();
    repos.commit("every/ce", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "compound-engineering", source: "./" }] },
      ".claude-plugin/plugin.json": pluginJson("compound-engineering"),
      "skills/ce-plan/SKILL.md": "# plan",
    });
    const { targetDir, manifest } = install({ repos }, [entry("every/ce", "compound-engineering")]);
    assert.deepEqual(only(manifest.plugins).skills, ["ce-plan"]);
    assert.equal(fs.existsSync(path.join(targetDir, "compound-engineering", ".git")), false);
  });

  it("fetches a {source: url, sha} plugin from the second repo at that sha", () => {
    const repos = fixtures();
    const old = repos.commit("matt/skills", { ".claude-plugin/plugin.json": pluginJson("mattpocock-skills"), "skills/pr/SKILL.md": "# old" });
    repos.commit("matt/skills", { "skills/later/SKILL.md": "# new" });
    repos.commit("anthropics/official", {
      ".claude-plugin/marketplace.json": {
        plugins: [{ name: "mattpocock-skills", source: { source: "url", url: repos.url("matt/skills"), sha: old } }],
      },
    });
    const { targetDir, manifest } = install({ repos }, [entry("anthropics/official", "mattpocock-skills")]);
    const plugin = only(manifest.plugins);
    assert.equal(plugin.commit, old);
    assert.deepEqual(plugin.skills, ["pr"]);
    assert.equal(fs.readFileSync(path.join(targetDir, "mattpocock-skills", "skills", "pr", "SKILL.md"), "utf8"), "# old");
  });

  it("fetches a {source: github, repo} plugin with no sha at its default branch, and records the commit", () => {
    const repos = fixtures();
    repos.commit("gh/plugin", { ".claude-plugin/plugin.json": pluginJson("ghp") });
    const head = repos.commit("gh/plugin", { "skills/s/SKILL.md": "# s" });
    repos.commit("o/m", { ".claude-plugin/marketplace.json": { plugins: [{ name: "ghp", source: { source: "github", repo: "gh/plugin" } }] } });
    const plugin = only(install({ repos }, [entry("o/m", "ghp")]).manifest.plugins);
    assert.equal(plugin.commit, head);
    assert.deepEqual(plugin.skills, ["s"]);
  });

  it("installs a {source: url, url, path, sha} plugin from that subfolder of the fetched repo", () => {
    const repos = fixtures();
    const sha = repos.commit("mono/repo", {
      "packages/p/.claude-plugin/plugin.json": pluginJson("sub"),
      "packages/p/skills/inner/SKILL.md": "# inner",
      "skills/outer/SKILL.md": "# outer",
    });
    repos.commit("o/m", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "sub", source: { source: "url", url: repos.url("mono/repo"), path: "packages/p", sha } }] },
    });
    const { targetDir, manifest } = install({ repos }, [entry("o/m", "sub")]);
    assert.deepEqual(only(manifest.plugins).skills, ["inner"]);
    assert.equal(fs.existsSync(path.join(targetDir, "sub", "packages")), false);
  });

  it("fetches the marketplace at a ref given as a full SHA, a tag or a branch", () => {
    const repos = fixtures();
    const files = (skill: string) => ({
      ".claude-plugin/marketplace.json": { plugins: [{ name: "p", source: "./" }] },
      ".claude-plugin/plugin.json": pluginJson("p"),
      [`skills/${skill}/SKILL.md`]: "# s",
    });
    const first = repos.commit("o/m", files("first"));
    repos.tag("o/m", "v1");
    repos.branch("o/m", "stable");
    repos.commit("o/m", files("second"));
    for (const ref of [first, "v1", "stable"]) {
      const plugin = only(install({ repos }, [entry("o/m", "p", ref)]).manifest.plugins);
      assert.equal(plugin.commit, first, ref);
      assert.equal(plugin.ref, ref);
      assert.deepEqual(plugin.skills, ["first"], ref);
    }
    assert.deepEqual(only(install({ repos }, [entry("o/m", "p")]).manifest.plugins).skills, ["first", "second"]);
  });

  it("installs a plugin with no skills, with empty skill lists", () => {
    const repos = fixtures();
    repos.commit("anthropics/official", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "context7", source: "./external_plugins/context7" }] },
      "external_plugins/context7/.claude-plugin/plugin.json": pluginJson("context7"),
      "external_plugins/context7/.mcp.json": { mcpServers: {} },
    });
    const plugin = only(install({ repos }, [entry("anthropics/official", "context7")]).manifest.plugins);
    assert.deepEqual([plugin.skillDirs, plugin.skills], [[], []]);
  });

  it("uses the declared skills paths, including single skill folders, and skips missing ones", () => {
    const repos = fixtures();
    repos.commit("o/m", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "m", source: "./" }] },
      ".claude-plugin/plugin.json": { name: "m", skills: ["./skills/engineering/pr", "./skills/missing"] },
      "skills/engineering/pr/SKILL.md": "# pr",
      "skills/in-progress/ea/SKILL.md": "# ea",
    });
    const { targetDir, manifest } = install({ repos }, [entry("o/m", "m")]);
    const plugin = only(manifest.plugins);
    assert.deepEqual(plugin.skillDirs, [path.join(targetDir, "m", "skills", "engineering", "pr")]);
    assert.deepEqual(plugin.skills, ["pr"]);
  });

  it("writes a marketplace entry's differing skills into the staged plugin.json, so --plugin-dir loads the same set", () => {
    const repos = fixtures();
    repos.commit("o/m", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "m", source: "./", skills: ["./extra/a", "skills/b"] }] },
      ".claude-plugin/plugin.json": { name: "m", version: "1.0.0", skills: ["./skills/b"] },
      "skills/b/SKILL.md": "# b",
      "extra/a/SKILL.md": "# a",
    });
    const { targetDir, manifest } = install({ repos }, [entry("o/m", "m")]);
    assert.deepEqual(only(manifest.plugins).skills, ["a", "b"]);
    const json = JSON.parse(fs.readFileSync(path.join(targetDir, "m", ".claude-plugin", "plugin.json"), "utf8"));
    assert.deepEqual(json, { name: "m", version: "1.0.0", skills: ["./extra/a", "./skills/b"] });
  });

  it("writes the entry's skills into plugin.json when plugin.json has none and relies on skills/", () => {
    const repos = fixtures();
    repos.commit("o/m", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "m", source: "./", skills: "./skills/one" }] },
      ".claude-plugin/plugin.json": pluginJson("m"),
      "skills/one/SKILL.md": "# one",
      "skills/two/SKILL.md": "# two",
    });
    const { targetDir, manifest } = install({ repos }, [entry("o/m", "m")]);
    assert.deepEqual(only(manifest.plugins).skills, ["one"]);
    const json = JSON.parse(fs.readFileSync(path.join(targetDir, "m", ".claude-plugin", "plugin.json"), "utf8"));
    assert.deepEqual(json.skills, ["./skills/one"]);
  });

  it("leaves plugin.json untouched when the entry's skills resolve to the same paths, or it has none", () => {
    const repos = fixtures();
    const original = JSON.stringify({ name: "m", skills: ["./skills/a"] });
    repos.commit("o/m", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "m", source: "./", skills: ["skills/a/", "./skills/a"] }, { name: "n", source: "./n" }] },
      ".claude-plugin/plugin.json": original,
      "skills/a/SKILL.md": "# a",
      "n/.claude-plugin/plugin.json": original.replace('"m"', '"n"'),
      "n/skills/a/SKILL.md": "# a",
    });
    const { targetDir } = install({ repos }, [entry("o/m", "m"), entry("o/m", "n")]);
    assert.equal(fs.readFileSync(path.join(targetDir, "m", ".claude-plugin", "plugin.json"), "utf8"), original);
    assert.equal(fs.readFileSync(path.join(targetDir, "n", ".claude-plugin", "plugin.json"), "utf8"), original.replace('"m"', '"n"'));
  });

  it("installs several plugins in order, and copies a symlink inside the repo as its target", () => {
    const repos = fixtures();
    repos.commit("o/a", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "a", source: "./plugin" }] },
      "plugin/.claude-plugin/plugin.json": pluginJson("a"),
      "shared/s/SKILL.md": "# shared",
    }, { "plugin/skills/s": "../../shared/s" });
    repos.commit("o/b", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "b", source: "./" }] },
      ".claude-plugin/plugin.json": pluginJson("b"),
    });
    const { targetDir, manifest } = install({ repos }, [entry("o/a", "a"), entry("o/b", "b")]);
    assert.deepEqual(manifest.plugins.map((plugin) => plugin.name), ["a", "b"]);
    assert.deepEqual(manifest.plugins[0].skills, ["s"]);
    const copied = path.join(targetDir, "a", "skills", "s");
    assert.equal(fs.lstatSync(copied).isSymbolicLink(), false);
    assert.equal(fs.readFileSync(path.join(copied, "SKILL.md"), "utf8"), "# shared");
  });

  describe("fails naming the plugin, and installs nothing", () => {
    const marketplace = (repos: ReturnType<typeof fixtures>, plugins: unknown[], files: Record<string, unknown> = {}) =>
      repos.commit("o/m", { ".claude-plugin/marketplace.json": { plugins }, ...files });

    it("when the ref is missing", () => {
      const repos = fixtures();
      marketplace(repos, [{ name: "p", source: "./" }], { ".claude-plugin/plugin.json": pluginJson("p") });
      assert.match(installFails({ repos }, [entry("o/m", "p", "no-such-branch")]), /plugin p .*ref no-such-branch not found/);
      assert.match(installFails({ repos }, [entry("o/m", "p", "0".repeat(40))]), new RegExp(`plugin p .*ref ${"0".repeat(40)} not found`));
    });

    it("when the repo is missing, as not found or private", () => {
      assert.match(installFails({}, [entry("ghost/repo", "p")]), /plugin p .*not found or private/);
    });

    it("when a later plugin fails, leaving the earlier one uninstalled too", () => {
      const repos = fixtures();
      marketplace(repos, [{ name: "p", source: "./" }], { ".claude-plugin/plugin.json": pluginJson("p") });
      assert.match(installFails({ repos }, [entry("o/m", "p"), entry("ghost/repo", "q")]), /plugin q /);
    });

    it("when the marketplace has no such plugin", () => {
      const repos = fixtures();
      marketplace(repos, [{ name: "other", source: "./" }]);
      assert.match(installFails({ repos }, [entry("o/m", "p")]), /plugin p .*marketplace has no plugin named p/);
    });

    it("when the repo is not a marketplace", () => {
      const repos = fixtures();
      repos.commit("o/m", { "README.md": "x" });
      assert.match(installFails({ repos }, [entry("o/m", "p")]), /plugin p .*no valid \.claude-plugin\/marketplace\.json/);
    });

    it("when a strict: false entry has no plugin.json", () => {
      const repos = fixtures();
      marketplace(repos, [{ name: "p", source: "./p", strict: false }], { "p/skills/s/SKILL.md": "# s" });
      assert.match(installFails({ repos }, [entry("o/m", "p")]), /plugin p .*no valid \.claude-plugin\/plugin\.json.*strict: false/);
    });

    it("when the source is npm or git-subdir", () => {
      const repos = fixtures();
      marketplace(repos, [
        { name: "n", source: { source: "npm", package: "x" } },
        { name: "g", source: { source: "git-subdir", url: "https://example.com/x.git", path: "p" } },
      ]);
      assert.match(installFails({ repos }, [entry("o/m", "n")]), /plugin n: source type "npm" is not supported/);
      assert.match(installFails({ repos }, [entry("o/m", "g")]), /plugin g: source type "git-subdir" is not supported/);
    });

    it("when plugin.json's name differs from the entry name", () => {
      const repos = fixtures();
      marketplace(repos, [{ name: "p", source: "./" }], { ".claude-plugin/plugin.json": pluginJson("renamed") });
      assert.match(installFails({ repos }, [entry("o/m", "p")]), /plugin p .*plugin\.json name "renamed" must equal the entry name p/);
    });

    it("when a source or skills path leaves its repo, or a url is not https", () => {
      const repos = fixtures();
      marketplace(repos, [
        { name: "up", source: "../elsewhere" },
        { name: "skills", source: "./", skills: "../outside" },
        { name: "http", source: { source: "url", url: "http://example.com/x.git" } },
        { name: "sha", source: { source: "github", repo: "o/m", sha: "abc" } },
      ], { ".claude-plugin/plugin.json": pluginJson("skills") });
      assert.match(installFails({ repos }, [entry("o/m", "up")]), /plugin up: source \.\.\/elsewhere is outside the marketplace repo/);
      assert.match(installFails({ repos }, [entry("o/m", "skills")]), /plugin skills .*skills path \.\.\/outside is outside the plugin folder/);
      const strictRepos = fixtures();
      strictRepos.commit("o/m", { ".claude-plugin/marketplace.json": { plugins: [{ name: "file", source: { source: "url", url: repos.url("o/m") } }] } });
      assert.throws(
        () => installPlugins({ entries: [entry("o/m", "file")], workDir: tempDir("w-"), targetDir: path.join(tempDir("t-"), "p"), script: SCRIPT, gitUrl: strictRepos.url }),
        /plugin file .*source url file:.* is not https:\/\//,
      );
      assert.match(installFails({ repos }, [entry("o/m", "http")]), /plugin http .*source url http:\/\/example\.com\/x\.git is not https:\/\//);
      assert.match(installFails({ repos }, [entry("o/m", "sha")]), /plugin sha: source sha must be a full 40-character commit SHA/);
    });

    it("when a symlink points outside its repo", () => {
      const repos = fixtures();
      const outside = tempDir("outside-");
      write(path.join(outside, "secret", "SKILL.md"), "x");
      repos.commit("o/m", {
        ".claude-plugin/marketplace.json": { plugins: [{ name: "p", source: "./" }] },
        ".claude-plugin/plugin.json": pluginJson("p"),
      }, { "skills/leak": path.join(outside, "secret") });
      assert.match(installFails({ repos }, [entry("o/m", "p")]), /plugin p: symlink skills\/leak points outside its repo/);
    });

    it("when the plugin root is reached through a symlinked parent folder outside its repo", () => {
      const repos = fixtures();
      const outside = tempDir("outside-");
      write(path.join(outside, "sub", ".claude-plugin", "plugin.json"), pluginJson("p"));
      write(path.join(outside, "sub", "skills", "secret", "SKILL.md"), "x");
      repos.commit("o/m", { ".claude-plugin/marketplace.json": { plugins: [{ name: "p", source: "./link/sub" }] } }, { link: outside });
      assert.match(installFails({ repos }, [entry("o/m", "p")]), /plugin p: link\/sub resolves through a symlink to outside its repo/);
    });

    it("when a url or github source path is outside its repo, absolute or empty", () => {
      const repos = fixtures();
      repos.commit("x/plugin", { ".claude-plugin/plugin.json": pluginJson("up") });
      marketplace(repos, [
        { name: "up", source: { source: "url", url: repos.url("x/plugin"), path: "../x" } },
        { name: "abs", source: { source: "github", repo: "x/plugin", path: "/etc" } },
        { name: "empty", source: { source: "url", url: repos.url("x/plugin"), path: "" } },
      ]);
      assert.match(installFails({ repos }, [entry("o/m", "up")]), /plugin up .*source path \.\.\/x is outside file:.*x\/plugin/);
      assert.match(installFails({ repos }, [entry("o/m", "abs")]), /plugin abs: source path must be a relative path, got "\/etc"/);
      assert.match(installFails({ repos }, [entry("o/m", "empty")]), /plugin empty: source path must be a relative path, got ""/);
    });

    it("when the plugins folder already exists", () => {
      const repos = fixtures();
      marketplace(repos, [{ name: "p", source: "./" }], { ".claude-plugin/plugin.json": pluginJson("p") });
      const targetDir = tempDir("existing-");
      assert.throws(
        () => installPlugins({ entries: [entry("o/m", "p")], workDir: tempDir("w-"), targetDir, script: SCRIPT, scriptEnv: { INSTALL_SUDO: "", INSTALL_OWNER: "" }, gitUrl: repos.url }),
        /already exists; refusing to overwrite it/,
      );
    });
  });
});

describe("installPlugins: the generated agent-skills plugin", () => {
  const BRAIN_SKILLS = ["brain-bootstrap", "brain-ingest", "brain-page", "brain-setup"];

  /** A brain checkout's skills folder and a vendored skills folder, as local fixture folders. */
  const sources = (options: { brain?: boolean; vendored?: string[] } = {}): AgentSkillsSources => {
    const brainSkillsDir = path.join(tempDir("brain-"), "skills");
    for (const name of BRAIN_SKILLS) write(path.join(brainSkillsDir, name, "SKILL.md"), `# ${name}`);
    write(path.join(brainSkillsDir, "brain-page", "bin", "brain.mjs"), "// cli");
    write(path.join(brainSkillsDir, "not-brain", "SKILL.md"), "# other");
    const localSkillsDir = path.join(tempDir("agent-code-"), "skills");
    for (const name of options.vendored ?? ["build-ticket", "build-feature-map", "find-docs"]) {
      write(path.join(localSkillsDir, name, "SKILL.md"), `# ${name}`);
    }
    return { brainSkillsDir: options.brain === false ? null : brainSkillsDir, localSkillsDir };
  };

  it("with brain on, holds the brain skills and the vendored skills, listed last in the manifest", () => {
    const repos = fixtures();
    repos.commit("o/m", {
      ".claude-plugin/marketplace.json": { plugins: [{ name: "p", source: "./" }] },
      ".claude-plugin/plugin.json": pluginJson("p"),
    });
    const { targetDir, manifest } = install({ agentSkills: sources(), repos }, [entry("o/m", "p")]);
    assert.deepEqual(manifest.plugins.map((plugin) => plugin.name), ["p", "agent-skills"]);
    const dir = path.join(targetDir, "agent-skills");
    assert.deepEqual(manifest.plugins[1], {
      name: "agent-skills",
      dir,
      skillDirs: [path.join(dir, "skills")],
      skills: ["brain-bootstrap", "brain-ingest", "brain-page", "brain-setup", "build-feature-map", "build-ticket", "find-docs"],
      repo: null,
      ref: null,
      commit: null,
    });
    assert.equal(fs.readFileSync(path.join(dir, "skills", "brain-page", "bin", "brain.mjs"), "utf8"), "// cli");
    assert.equal(fs.existsSync(path.join(dir, "skills", "not-brain")), false, "only brain-* skills come from the brain checkout");
    assert.deepEqual(readPluginManifest(targetDir), manifest, "the installed manifest reads back");
    assert.throws(() => fs.writeFileSync(path.join(dir, "skills", "build-ticket", "SKILL.md"), "x"), /EACCES|EPERM/);
  });

  it("with brain off, holds only the vendored skills", () => {
    const { targetDir, manifest } = install({ agentSkills: sources({ brain: false }) });
    const plugin = only(manifest.plugins);
    assert.deepEqual(plugin.skills, ["build-feature-map", "build-ticket", "find-docs"]);
    assert.deepEqual(fs.readdirSync(path.join(targetDir, "agent-skills", "skills")).sort(), ["build-feature-map", "build-ticket", "find-docs"]);
  });

  it("with a selection, holds only the selected skills, plus brain-page when brain is on", () => {
    const brainOn = install({ agentSkills: { ...sources(), skills: ["find-docs"] } });
    assert.deepEqual(only(brainOn.manifest.plugins).skills, ["brain-page", "find-docs"]);
    assert.equal(fs.existsSync(path.join(brainOn.targetDir, "agent-skills", "skills", "brain-page", "bin", "brain.mjs")), true,
      "the brain command's script is there");
    const brainOff = install({ agentSkills: { ...sources({ brain: false }), skills: ["build-ticket"] } });
    assert.deepEqual(only(brainOff.manifest.plugins).skills, ["build-ticket"]);
    assert.deepEqual(only(install({ agentSkills: { ...sources(), skills: ["brain-ingest"] } }).manifest.plugins).skills,
      ["brain-ingest", "brain-page"]);
  });

  it("is left out when nothing is selected and brain is off", () => {
    assert.deepEqual(install({ agentSkills: { ...sources({ brain: false }), skills: [] } }).manifest.plugins, []);
  });

  it("generates a plugin.json named agent-skills, in the shape fetched plugins must have", () => {
    const { targetDir } = install({ agentSkills: sources({ brain: false }) });
    const json = JSON.parse(fs.readFileSync(path.join(targetDir, "agent-skills", ".claude-plugin", "plugin.json"), "utf8"));
    assert.equal(json.name, "agent-skills");
    assert.equal(typeof json.description, "string");
  });

  it("copies whatever brain-* skills the checkout has", () => {
    const agentSkills = sources();
    fs.rmSync(path.join(agentSkills.brainSkillsDir!, "brain-setup"), { recursive: true });
    assert.deepEqual(only(install({ agentSkills }).manifest.plugins).skills,
      ["brain-bootstrap", "brain-ingest", "brain-page", "build-feature-map", "build-ticket", "find-docs"]);
  });

  it("copies a symlink inside its source folder as its target", () => {
    const agentSkills = sources({ vendored: ["build-ticket", "find-docs"] });
    write(path.join(agentSkills.localSkillsDir, "shared", "feature-map", "SKILL.md"), "# linked");
    fs.symlinkSync(path.join("shared", "feature-map"), path.join(agentSkills.localSkillsDir, "build-feature-map"));
    const { targetDir } = install({ agentSkills });
    const copied = path.join(targetDir, "agent-skills", "skills", "build-feature-map");
    assert.equal(fs.lstatSync(copied).isSymbolicLink(), false);
    assert.equal(fs.readFileSync(path.join(copied, "SKILL.md"), "utf8"), "# linked");
  });

  it("installs from a read-only skills folder, as /opt/agent-code/skills is, and removes its scratch folder", () => {
    const agentSkills = sources({ brain: false });
    execFileSync("chmod", ["-R", "a-w", agentSkills.localSkillsDir]);
    const options = installOptions({ agentSkills }, []);
    const manifest = installPlugins(options);
    assert.deepEqual(only(manifest.plugins).skills, ["build-feature-map", "build-ticket", "find-docs"]);
    assert.equal(fs.existsSync(options.workDir), false, "the scratch folder is removed");
  });

  it("installs from this repo's skills folder, where the vendored find-docs pins the ctx7 CLI", () => {
    const localSkillsDir = path.resolve(import.meta.dirname, "../../skills");
    const { manifest } = install({ agentSkills: { brainSkillsDir: null, localSkillsDir } });
    assert.deepEqual(only(manifest.plugins).skills, ["build-feature-map", "build-ticket", "find-docs"]);
    const skill = fs.readFileSync(path.join(localSkillsDir, "find-docs", "SKILL.md"), "utf8");
    const versions = [...skill.matchAll(/ctx7@([^\s"`]+)/g)].map((match) => match[1]);
    assert.ok(versions.length > 0, "find-docs runs the ctx7 CLI");
    for (const version of versions) assert.match(version, /^\d+\.\d+\.\d+$/, `ctx7@${version} must be an exact version`);
    assert.equal(new Set(versions).size, 1, "every ctx7 command uses the same version");
    assert.ok(fs.existsSync(path.join(localSkillsDir, "find-docs", "LICENSE")), "the vendored skill keeps its licence");
  });

  describe("fails naming the plugin, and installs nothing", () => {
    it("when a vendored skill is missing, naming the skill", () => {
      assert.match(installFails({ agentSkills: sources({ vendored: ["build-feature-map"] }) }), /plugin agent-skills: skill build-ticket is missing from /);
      assert.match(installFails({ agentSkills: sources({ brain: false, vendored: ["build-ticket"] }) }), /plugin agent-skills: skill build-feature-map is missing from /);
      assert.match(installFails({ agentSkills: sources({ brain: false, vendored: ["build-ticket", "build-feature-map"] }) }), /plugin agent-skills: skill find-docs is missing from /);
    });

    it("when a selected skill is unknown, a brain skill with brain off, or missing from the checkout", () => {
      assert.match(installFails({ agentSkills: { ...sources(), skills: ["nope"] } }), /plugin agent-skills: no skill nope/);
      assert.match(installFails({ agentSkills: { ...sources({ brain: false }), skills: ["brain-page"] } }), /plugin agent-skills: no skill brain-page \(brain is off\)/);
      assert.match(installFails({ agentSkills: { ...sources(), skills: ["brain-missing"] } }), /plugin agent-skills: brain skill brain-missing is missing from/);
    });

    it("when the brain skills folder is missing or has no brain-* skills", () => {
      const agentSkills = sources();
      assert.match(installFails({ agentSkills: { ...agentSkills, brainSkillsDir: path.join(tempDir("brain-"), "nope") } }), /plugin agent-skills: brain skills folder .*nope does not exist/);
      const empty = tempDir("brain-");
      assert.match(installFails({ agentSkills: { ...agentSkills, brainSkillsDir: empty } }), /plugin agent-skills: brain skills folder .* has no brain-\* skills/);
    });

    it("when a symlink points outside its source folder", () => {
      const agentSkills = sources();
      const outside = tempDir("outside-");
      write(path.join(outside, "SKILL.md"), "x");
      fs.symlinkSync(outside, path.join(agentSkills.brainSkillsDir!, "brain-page", "leak"));
      assert.match(installFails({ agentSkills }), /plugin agent-skills: symlink brain-page\/leak points outside its source folder/);
    });

    it("when a plugins: entry uses the reserved name agent-skills", () => {
      assert.match(installFails({ agentSkills: sources() }, [entry("o/m", "agent-skills")]), /plugin agent-skills: that name is reserved/);
    });
  });
});

describe("installPlugins: the generated repo-skills plugin", () => {
  const b64 = (text: string) => Buffer.from(text).toString("base64");
  const skill = (name: string, extra: { path: string; content: string; executable?: boolean }[] = []) => ({
    name,
    description: `Use ${name}.`,
    source: `.claude/skills/${name}`,
    files: [
      { path: "SKILL.md", executable: false, content: b64(`---\nname: ${name}\ndescription: Use ${name}.\n---\n`) },
      ...extra.map((file) => ({ path: file.path, executable: file.executable ?? false, content: b64(file.content) })),
    ],
  });
  const repoSkills = (...skills: ReturnType<typeof skill>[]): RepoSkills => ({ version: 1, skills });

  it("installs the repo's skills after agent-skills, listed in the manifest", () => {
    const localSkillsDir = path.join(tempDir("agent-code-"), "skills");
    for (const name of ["build-ticket", "build-feature-map", "find-docs"]) write(path.join(localSkillsDir, name, "SKILL.md"), `# ${name}`);
    const { targetDir, manifest } = install({
      agentSkills: { brainSkillsDir: null, localSkillsDir },
      repoSkills: repoSkills(
        skill("conventions", [{ path: "references/style.md", content: "style\n" }, { path: "bin/run.sh", content: "#!/bin/sh\n", executable: true }]),
        skill("deploy"),
      ),
    });
    assert.deepEqual(manifest.plugins.map((plugin) => plugin.name), ["agent-skills", "repo-skills"]);
    const dir = path.join(targetDir, "repo-skills");
    assert.deepEqual(manifest.plugins[1], {
      name: "repo-skills",
      dir,
      skillDirs: [path.join(dir, "skills")],
      skills: ["conventions", "deploy"],
      repo: null,
      ref: null,
      commit: null,
    });
    assert.equal(fs.readFileSync(path.join(dir, "skills", "conventions", "references", "style.md"), "utf8"), "style\n");
    assert.ok(fs.statSync(path.join(dir, "skills", "conventions", "bin", "run.sh")).mode & 0o100, "keeps the executable bit");
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, ".claude-plugin", "plugin.json"), "utf8")).name, "repo-skills");
    assert.deepEqual(readPluginManifest(targetDir), manifest);
    assert.throws(() => fs.writeFileSync(path.join(dir, "skills", "deploy", "SKILL.md"), "x"), /EACCES|EPERM/);
  });

  it("generates nothing for a repo without skills", () => {
    assert.deepEqual(install({ repoSkills: null }).manifest.plugins, []);
    assert.deepEqual(install({ repoSkills: repoSkills() }).manifest.plugins, []);
  });

  it("refuses a plugins: entry named repo-skills", () => {
    assert.match(installFails({ repoSkills: repoSkills(skill("one")) }, [entry("o/m", "repo-skills")]), /plugin repo-skills: that name is reserved/);
  });

  it("rejects a repo-skills.json path that would leave its skill folder", () => {
    const bad = { version: 1, skills: [{ ...skill("one"), files: [...skill("one").files, { path: "../escape", executable: false, content: "" }] }] };
    assert.throws(() => checkRepoSkills(bad), /one: file path "\.\.\/escape" is not a safe relative path/);
    const absolute = { version: 1, skills: [{ ...skill("one"), files: [...skill("one").files, { path: "/etc/x", executable: false, content: "" }] }] };
    assert.throws(() => checkRepoSkills(absolute), /not a safe relative path/);
  });
});

describe("checkRepoSkills", () => {
  const file = (filePath: string, content = "") => ({ path: filePath, executable: false, content });
  const skill = (files = [file("SKILL.md")], name = "one") => ({ name, description: "d", source: `.claude/skills/${name}`, files });
  const rejects: [string, unknown, RegExp][] = [
    ["a wrong version", { version: 2, skills: [] }, /version must be 1/],
    ["a skill listed twice", { version: 1, skills: [skill(), skill()] }, /skill one is listed twice/],
    ["a file listed twice", { version: 1, skills: [skill([file("SKILL.md"), file("SKILL.md")])] }, /file SKILL\.md is listed twice/],
    ["content that is not base64", { version: 1, skills: [skill([file("SKILL.md", "not base64!")])] }, /content must be base64/],
    ["a path that is both a file and a folder", { version: 1, skills: [skill([file("SKILL.md"), file("a"), file("a/b")])] }, /a is both a file and a folder/],
    ["a skill without SKILL.md", { version: 1, skills: [skill([file("notes.md")])] }, /one: has no SKILL\.md/],
    ["an empty description", { version: 1, skills: [{ ...skill(), description: " " }] }, /description must be a non-empty string/],
  ];
  for (const [what, value, pattern] of rejects) {
    it(`rejects ${what}`, () => assert.throws(() => checkRepoSkills(value), pattern));
  }
});

describe("readRepoSkillsFile", () => {
  it("is null with no config dir or no repo-skills.json, and fails closed on a malformed one", () => {
    assert.equal(readRepoSkillsFile(undefined), null);
    const dir = tempDir("agents-config-");
    assert.equal(readRepoSkillsFile(dir), null);
    fs.writeFileSync(path.join(dir, "repo-skills.json"), "{");
    assert.throws(() => readRepoSkillsFile(dir), /not valid JSON/);
    fs.writeFileSync(path.join(dir, "repo-skills.json"), JSON.stringify({ version: 1, skills: [{ name: "Bad Name" }] }));
    assert.throws(() => readRepoSkillsFile(dir), /is not a skill name/);
  });
});

describe("parsePluginList", () => {
  it("reads one entry per line, skipping blank lines", () => {
    assert.deepEqual(parsePluginList("a/b:c\n\n  d/e:f@v1  \n"), [
      { repo: "a/b", plugin: "c", ref: null },
      { repo: "d/e", plugin: "f", ref: "v1" },
    ]);
    assert.deepEqual(parsePluginList(""), []);
  });

  it("refuses a malformed line or a repeated plugin, naming the line", () => {
    assert.throws(() => parsePluginList("a/b:c\n@old/id/x"), /plugins line 2: "@old\/id\/x" is not <owner>\/<repo>:<plugin>\[@<ref>\]/);
    assert.throws(() => parsePluginList("a/b:c\nd/e:c"), /plugins line 2: plugin c is listed twice/);
  });
});

describe("gitTimeoutMs", () => {
  it("defaults to 120000 ms when PLUGIN_GIT_TIMEOUT_MS is unset or blank", () => {
    assert.equal(DEFAULT_GIT_TIMEOUT_MS, 120_000);
    assert.equal(gitTimeoutMs({}), 120_000);
    assert.equal(gitTimeoutMs({ PLUGIN_GIT_TIMEOUT_MS: "  " }), 120_000);
  });

  it("reads a positive integer from PLUGIN_GIT_TIMEOUT_MS", () => {
    assert.equal(gitTimeoutMs({ PLUGIN_GIT_TIMEOUT_MS: "300000" }), 300_000);
    assert.equal(gitTimeoutMs({ PLUGIN_GIT_TIMEOUT_MS: " 5 " }), 5);
  });

  it("refuses anything but a positive integer", () => {
    for (const bad of ["0", "-1", "1.5", "1e5", "abc", "10s", "0x10", "99999999999999999999"]) {
      assert.throws(() => gitTimeoutMs({ PLUGIN_GIT_TIMEOUT_MS: bad }), /PLUGIN_GIT_TIMEOUT_MS ".*" must be a positive integer/, bad);
    }
  });
});

describe("pluginSummary", () => {
  it("tabulates plugin, repo, ref and commit", () => {
    const summary = pluginSummary([
      { name: "p", dir: "/x/p", skillDirs: [], skills: ["a", "b"], repo: "o/r", ref: null, commit: "a".repeat(40) },
      { name: "g", dir: "/x/g", skillDirs: [], skills: [], repo: null, ref: null, commit: null },
    ]);
    assert.match(summary, /\| Plugin \| Repo \| Ref \| Commit \| Skills \|/);
    assert.match(summary, new RegExp(`\\| p \\| o/r \\| default branch \\| \`${"a".repeat(40)}\` \\| 2 \\|`));
    assert.match(summary, /\| g \| \(generated\) \| default branch \| - \| 0 \|/);
  });

  it("heads the table with the prompts and names a generated plugin's skills", () => {
    const summary = pluginSummary([
      { name: "agent-skills", dir: "/x/a", skillDirs: [], skills: ["brain-page", "find-docs"], repo: null, ref: null, commit: null },
    ], ["triage-format", "triage-dedupe"]);
    assert.match(summary, /^### Agent plugins for triage-format, triage-dedupe\n/);
    assert.match(summary, /\| agent-skills \| \(generated\) \| default branch \| - \| 2: brain-page, find-docs \|/);
  });
});

describe("readPluginManifest", () => {
  const good = { version: 1, plugins: [{ name: "p", dir: "/x/p", skillDirs: ["/x/p/skills"], skills: ["s"], repo: "o/r", ref: null, commit: "b".repeat(40) }] };

  it("reads a valid manifest", () => {
    const dir = tempDir("manifest-");
    write(path.join(dir, "manifest.json"), good);
    assert.deepEqual(readPluginManifest(dir), good);
  });

  it("defaults to AGENT_PLUGINS_DIR", () => {
    const dir = tempDir("manifest-");
    write(path.join(dir, "manifest.json"), good);
    const saved = process.env.AGENT_PLUGINS_DIR;
    process.env.AGENT_PLUGINS_DIR = dir;
    try {
      assert.deepEqual(readPluginManifest(), good);
    } finally {
      if (saved === undefined) delete process.env.AGENT_PLUGINS_DIR;
      else process.env.AGENT_PLUGINS_DIR = saved;
    }
  });

  it("fails closed on a missing, non-JSON or malformed manifest", () => {
    assert.throws(() => readPluginManifest(tempDir("manifest-")), /missing or unreadable/);
    const dir = tempDir("manifest-");
    write(path.join(dir, "manifest.json"), "{");
    assert.throws(() => readPluginManifest(dir), /not valid JSON/);
    const plugin = good.plugins[0];
    for (const [bad, pattern] of [
      [{ ...good, version: 2 }, /version must be 1/],
      [{ version: 1 }, /plugins is not a list/],
      [{ version: 1, plugins: [{ ...plugin, name: "../x" }] }, /name "\.\.\/x" is not a plugin name/],
      [{ version: 1, plugins: [plugin, plugin] }, /plugin p is listed twice/],
      [{ version: 1, plugins: [{ ...plugin, dir: "relative" }] }, /\(p\)\.dir must be an absolute path/],
      [{ version: 1, plugins: [{ ...plugin, skillDirs: ["skills"] }] }, /skillDirs must be a list of absolute paths/],
      [{ version: 1, plugins: [{ ...plugin, skills: ["a b"] }] }, /skills must be a list of skill names/],
      [{ version: 1, plugins: [{ ...plugin, commit: "abc" }] }, /commit must be a full commit SHA or null/],
    ] as const) {
      assert.throws(() => checkPluginManifest(bad), pattern);
    }
  });
});

describe("install-plugins CLI", () => {
  const CLI = path.join(import.meta.dirname, "install-plugins.ts");
  const REPO = path.resolve(import.meta.dirname, "../..");
  /** Runs the CLI with the default plugin list; the prompts chosen need no fetched plugin. */
  const runCli = (args: string[], prompts: unknown = {}) => {
    const configDir = tempDir("cli-config-");
    fs.writeFileSync(path.join(configDir, AGENTS_CONFIG_FILE), JSON.stringify({
      setup: null, harness: "claude", model: "m", plugins: [], brain: false, provider: null,
      baseBranch: "main", codingStandardsFile: null, prompts,
    }));
    const runnerTemp = tempDir("cli-runner-");
    const targetDir = path.join(tempDir("cli-target-"), "plugins");
    const summary = path.join(runnerTemp, "summary.md");
    const result = spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        RUNNER_TEMP: runnerTemp,
        AGENT_PLUGINS_DIR: targetDir,
        AGENT_TOOLS_DIR: path.join(REPO, "agent-tools"),
        LOCAL_SKILLS_DIR: path.join(REPO, "skills"),
        AGENTS_CONFIG_DIR: configDir,
        BRAIN_SKILLS_DIR: "",
        OUTPUT_DIR: runnerTemp,
        GITHUB_STEP_SUMMARY: summary,
        INSTALL_SUDO: "",
        INSTALL_OWNER: "",
        PLUGINS: mergePlugins([]).map(formatPluginEntry).join("\n"),
      },
    });
    return { result, targetDir, summary };
  };

  it("installs only the agent-skills skills triage's two prompts declare, with the consumer's additions", () => {
    const { result, targetDir, summary } = runCli(["triage-format,triage-dedupe"], {
      "triage-dedupe": { plugins: [], skills: [{ plugin: "agent-skills", skill: "find-docs" }] },
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const manifest = readPluginManifest(targetDir);
    assert.deepEqual(manifest.plugins.map((plugin) => [plugin.name, plugin.skills]), [["agent-skills", ["build-ticket", "find-docs"]]]);
    assert.match(fs.readFileSync(summary, "utf8"), /### Agent plugins for triage-format, triage-dedupe/);
  });

  it("installs nothing for a prompt with no skills and no extras", () => {
    const { result, targetDir } = runCli(["verify"]);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.deepEqual(readPluginManifest(targetDir).plugins, []);
  });

  it("fails without a prompt id, or with an unknown one", () => {
    const output = (args: string[]) => {
      const { result } = runCli(args);
      assert.notEqual(result.status, 0);
      return result.stdout + result.stderr;
    };
    assert.match(output([]), /usage: install-plugins\.ts <prompt-id>/);
    assert.match(output(["nope"]), /`nope` is not a prompt id/);
  });
});
