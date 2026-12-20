// Run: npx tsx --test agents/shared/resolve-config.test.ts
// Uses real temporary git repos: the point is that the resolver ignores the working tree and
// the checked-out branch, and reads only the default branch's git objects.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import {
  AGENTS_CONFIG_FILE,
  CODING_STANDARDS_COPY,
  DEFAULT_MODEL,
  DEFAULT_PLUGINS,
  REQUIRED_PLUGINS,
  formatPluginEntry,
  readAgentsConfig,
} from "./agents-config";
import { MAX_OVERRIDE_BYTES, OVERRIDE_FILE_PREFIX, overrideFileName } from "./prompts";
import { MAX_REPO_SKILLS_BYTES, REPO_SKILLS_FILE, checkRepoSkills, type RepoSkills } from "./repo-skills";
import { parseGithubOutput, resolveAgentsConfig } from "./resolve-config";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const tempDir = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/**
 * Makes an upstream repo whose default branch `branch` holds `files`, and returns a clone of
 * it (so `origin/<branch>` exists), checked out on that branch.
 */
const makeClone = (
  branch: string,
  files: Record<string, string>,
  setup?: (upstream: string) => void,
): string => {
  const upstream = tempDir("resolve-upstream-");
  git(upstream, "init", "-q", "-b", branch);
  git(upstream, "config", "user.email", "t@example.com");
  git(upstream, "config", "user.name", "t");
  fs.writeFileSync(path.join(upstream, "README.md"), "x\n");
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(upstream, file)), { recursive: true });
    fs.writeFileSync(path.join(upstream, file), content);
  }
  setup?.(upstream);
  git(upstream, "add", "-A");
  git(upstream, "commit", "-q", "-m", "init");
  const clone = tempDir("resolve-clone-");
  git(os.tmpdir(), "clone", "-q", upstream, clone);
  git(clone, "config", "user.email", "t@example.com");
  git(clone, "config", "user.name", "t");
  return clone;
};

const run = (repoDir: string, defaultBranch: string, extra: { githubOutput?: string; ref?: string } = {}) => {
  const outputDir = tempDir("resolve-out-");
  const config = resolveAgentsConfig({ repoDir, outputDir, defaultBranch, ...extra });
  return { config, outputDir };
};

describe("resolveAgentsConfig", () => {
  it("reads the default branch, not the checked-out branch or the working tree", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "model: from-default\n" });
    git(repo, "checkout", "-q", "-b", "pr");
    fs.writeFileSync(path.join(repo, ".agents/config.yaml"), "model: from-pr\n");
    git(repo, "commit", "-q", "-am", "pr edits config");
    fs.writeFileSync(path.join(repo, ".agents/config.yaml"), "model: uncommitted\n");

    const { config, outputDir } = run(repo, "main");
    assert.equal(config.model, "from-default");
    assert.equal(readAgentsConfig(outputDir, {}).model, "from-default");
  });

  it("reads AGENTS_CONFIG_REF instead of the default branch when one is given", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "model: from-default\n" });
    git(repo, "checkout", "-q", "-b", "pinned");
    fs.writeFileSync(path.join(repo, ".agents/config.yaml"), "model: from-pinned\n");
    git(repo, "commit", "-q", "-am", "pinned config");
    git(repo, "tag", "pinned-config");
    const { config } = run(repo, "main", { ref: "pinned-config" });
    assert.equal(config.model, "from-pinned");
    assert.equal(config.baseBranch, "main");
  });

  it("gives the defaults when the default branch has no .agents folder", () => {
    const repo = makeClone("main", {});
    const outputDir = tempDir("resolve-out-");
    // A stale copy from an earlier run in the same directory must not survive.
    fs.writeFileSync(path.join(outputDir, CODING_STANDARDS_COPY), "stale standards\n");
    const config = resolveAgentsConfig({ repoDir: repo, outputDir, defaultBranch: "main" });
    assert.deepEqual(config, {
      setup: null,
      harness: "claude",
      model: DEFAULT_MODEL,
      plugins: [...REQUIRED_PLUGINS, ...DEFAULT_PLUGINS],
      brain: true,
      provider: null,
      baseBranch: "main",
      codingStandardsFile: null,
      prompts: {},
      repoSkillCopies: [],
    });
    assert.equal(fs.existsSync(path.join(outputDir, CODING_STANDARDS_COPY)), false);
  });

  it("copies the default branch's coding standards and records the copy", () => {
    const repo = makeClone("main", { ".agents/CODING_STANDARDS.md": "# Standards\nUse tabs.\n" });
    git(repo, "checkout", "-q", "-b", "pr");
    fs.writeFileSync(path.join(repo, ".agents/CODING_STANDARDS.md"), "# Changed by the PR\n");

    const { config, outputDir } = run(repo, "main");
    const copy = path.join(outputDir, CODING_STANDARDS_COPY);
    assert.equal(config.codingStandardsFile, copy);
    assert.equal(fs.readFileSync(copy, "utf8"), "# Standards\nUse tabs.\n");
    assert.equal(readAgentsConfig(outputDir, {}).codingStandardsFile, copy);
  });

  it("fails naming the ref when the default branch was not fetched", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "model: a\n" });
    const outputDir = tempDir("resolve-out-");
    assert.throws(
      () => resolveAgentsConfig({ repoDir: repo, outputDir, defaultBranch: "trunk" }),
      /origin\/trunk/,
    );
    assert.equal(fs.existsSync(path.join(outputDir, AGENTS_CONFIG_FILE)), false);
  });

  it("fails naming the field when the default branch's config is invalid", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "plugins: [owner/repo:ok, 3]\n" });
    assert.throws(() => run(repo, "main"), /`plugins\[1\]`/);
  });

  it("uses a default branch that is not main", () => {
    const repo = makeClone("trunk", { ".agents/config.yaml": "brain: false\n" });
    const { config } = run(repo, "trunk");
    assert.equal(config.baseBranch, "trunk");
    assert.equal(config.brain, false);
  });

  it("writes step outputs that survive multiline values", () => {
    const repo = makeClone("main", {
      ".agents/config.yaml": "setup: |\n  pip install -r a.txt\n  pip install -r b.txt\nplugins: [x/y:z, a/b:c@v1]\n",
    });
    const githubOutput = path.join(tempDir("resolve-gh-"), "output");
    run(repo, "main", { githubOutput });
    const outputs = parseGithubOutput(fs.readFileSync(githubOutput, "utf8"));
    assert.deepEqual(outputs, {
      base_branch: "main",
      brain: "true",
      harness: "claude",
      // A YAML `|` block keeps its trailing newline.
      setup: "pip install -r a.txt\npip install -r b.txt\n",
      plugins: [...REQUIRED_PLUGINS.map(formatPluginEntry), "x/y:z", "a/b:c@v1"].join("\n"),
    });
  });

  it("resolves an omitted plugins key to the required set alone", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "brain: true\n" });
    const githubOutput = path.join(tempDir("resolve-gh-"), "output");
    const { config, outputDir } = run(repo, "main", { githubOutput });
    const expected = [...REQUIRED_PLUGINS, ...DEFAULT_PLUGINS];
    assert.deepEqual(config.plugins, expected);
    assert.deepEqual(expected, [...REQUIRED_PLUGINS], "no default extras: Context7 comes as the find-docs skill");
    assert.deepEqual(readAgentsConfig(outputDir, {}).plugins, expected);
    assert.equal(
      parseGithubOutput(fs.readFileSync(githubOutput, "utf8")).plugins,
      expected.map(formatPluginEntry).join("\n"),
    );
  });

  it("resolves an empty plugins list to the required set only", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "plugins: []\n" });
    const { config, outputDir } = run(repo, "main");
    assert.deepEqual(config.plugins, [...REQUIRED_PLUGINS]);
    assert.deepEqual(readAgentsConfig(outputDir, {}).plugins, [...REQUIRED_PLUGINS]);
  });

  it("lets a consumer entry replace a required plugin's repo and ref", () => {
    const repo = makeClone("main", {
      ".agents/config.yaml": "plugins:\n  - fork/ce:compound-engineering@v9\n",
    });
    const { config } = run(repo, "main");
    const ce = config.plugins.filter((entry) => entry.plugin === "compound-engineering");
    assert.deepEqual(ce, [{ repo: "fork/ce", plugin: "compound-engineering", ref: "v9" }]);
    assert.equal(config.plugins.length, REQUIRED_PLUGINS.length);
  });

  it("fails on an old plugin ID, printing its replacement", () => {
    const repo = makeClone("main", {
      ".agents/config.yaml": 'plugins: ["@EveryInc/every-marketplace/compound-engineering"]\n',
    });
    assert.throws(() => run(repo, "main"), /EveryInc\/compound-engineering-plugin:compound-engineering/);
  });

  it("writes the harness output when the config sets opencode", () => {
    const repo = makeClone("main", {
      ".agents/config.yaml": "harness: opencode\nmodel: anthropic/claude-opus-4-8\n",
    });
    const githubOutput = path.join(tempDir("resolve-gh-"), "output");
    const { config } = run(repo, "main", { githubOutput });
    assert.equal(config.harness, "opencode");
    assert.equal(config.model, "anthropic/claude-opus-4-8");
    assert.equal(parseGithubOutput(fs.readFileSync(githubOutput, "utf8")).harness, "opencode");
  });

  it("writes an empty setup output when no setup command is set", () => {
    const repo = makeClone("main", {});
    const githubOutput = path.join(tempDir("resolve-gh-"), "output");
    run(repo, "main", { githubOutput });
    assert.equal(parseGithubOutput(fs.readFileSync(githubOutput, "utf8")).setup, "");
  });

  it("does not let a value inject another output", () => {
    const repo = makeClone("main", {
      ".agents/config.yaml": 'setup: "make deps\\nbase_branch=evil"\n',
    });
    const githubOutput = path.join(tempDir("resolve-gh-"), "output");
    run(repo, "main", { githubOutput });
    const outputs = parseGithubOutput(fs.readFileSync(githubOutput, "utf8"));
    assert.equal(outputs.base_branch, "main");
    assert.equal(outputs.setup, "make deps\nbase_branch=evil");
  });
});

describe("prompt overrides", () => {
  const overrideFiles = (outputDir: string) =>
    fs.readdirSync(outputDir).filter((name) => name.startsWith(OVERRIDE_FILE_PREFIX)).sort();
  const read = (outputDir: string, name: string) =>
    fs.readFileSync(path.join(outputDir, name), "utf8");

  it("copies the default branch's overrides under their flat names", () => {
    const repo = makeClone("main", {
      ".agents/prompts/implement/append.md": "Use pnpm.\n",
      ".agents/prompts/review/prompt.md": "Review {{DIFF_TO_MAIN}}.\n",
      ".agents/prompts/review/append.md": "Be terse.\n",
    });
    const { outputDir } = run(repo, "main");
    assert.deepEqual(overrideFiles(outputDir), [
      overrideFileName("implement", "append.md"),
      overrideFileName("review", "append.md"),
      overrideFileName("review", "prompt.md"),
    ]);
    assert.equal(read(outputDir, overrideFileName("implement", "append.md")), "Use pnpm.\n");
    assert.equal(read(outputDir, overrideFileName("review", "prompt.md")), "Review {{DIFF_TO_MAIN}}.\n");
  });

  it("ignores the PR's edits and additions to .agents/prompts", () => {
    const repo = makeClone("main", { ".agents/prompts/review/prompt.md": "from default\n" });
    git(repo, "checkout", "-q", "-b", "pr");
    fs.writeFileSync(path.join(repo, ".agents/prompts/review/prompt.md"), "from the PR\n");
    fs.mkdirSync(path.join(repo, ".agents/prompts/verify"));
    fs.writeFileSync(path.join(repo, ".agents/prompts/verify/append.md"), "added by the PR\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "pr edits prompts");
    fs.writeFileSync(path.join(repo, ".agents/prompts/review/prompt.md"), "uncommitted\n");

    const { outputDir } = run(repo, "main");
    assert.deepEqual(overrideFiles(outputDir), [overrideFileName("review", "prompt.md")]);
    assert.equal(read(outputDir, overrideFileName("review", "prompt.md")), "from default\n");
  });

  it("writes none, and removes stale ones, when the default branch has no overrides", () => {
    const repo = makeClone("main", {});
    const outputDir = tempDir("resolve-out-");
    fs.writeFileSync(path.join(outputDir, overrideFileName("review", "prompt.md")), "stale\n");
    resolveAgentsConfig({ repoDir: repo, outputDir, defaultBranch: "main" });
    assert.deepEqual(overrideFiles(outputDir), []);
  });

  const rejects = (
    files: Record<string, string>,
    pattern: RegExp,
    setup?: (upstream: string) => void,
  ) => {
    const repo = makeClone("main", files, setup);
    const outputDir = tempDir("resolve-out-");
    assert.throws(
      () => resolveAgentsConfig({ repoDir: repo, outputDir, defaultBranch: "main" }),
      pattern,
    );
    // Nothing is written when the overrides are invalid.
    assert.deepEqual(fs.readdirSync(outputDir), []);
  };

  it("rejects an extraction prompt override", () => {
    rejects(
      { ".agents/prompts/review/extraction.md": "x\n" },
      /\.agents\/prompts\/review\/extraction\.md.*prompt\.md, append\.md or config\.yaml/s,
    );
  });

  it("rejects an unknown agent folder and lists the valid ids", () => {
    rejects(
      { ".agents/prompts/implment/append.md": "x\n" },
      /\.agents\/prompts\/implment\/append\.md.*`implment`.*implement, bug-fix/s,
    );
  });

  it("rejects a file directly under .agents/prompts", () => {
    rejects({ ".agents/prompts/append.md": "x\n" }, /\.agents\/prompts\/append\.md/);
  });

  it("rejects a file nested below an agent folder", () => {
    rejects({ ".agents/prompts/review/extra/prompt.md": "x\n" }, /\.agents\/prompts\/review\/extra\/prompt\.md/);
  });

  it("rejects a symlink inside .agents/prompts", () => {
    rejects({ "elsewhere.md": "x\n" }, /\.agents\/prompts\/review\/prompt\.md.*regular file/s, (upstream) => {
      fs.mkdirSync(path.join(upstream, ".agents/prompts/review"), { recursive: true });
      fs.symlinkSync("../../../elsewhere.md", path.join(upstream, ".agents/prompts/review/prompt.md"));
    });
  });

  it("rejects .agents/prompts itself as a symlink rather than treating it as absent", () => {
    rejects({ "shared/review/append.md": "x\n" }, /\.agents\/prompts.*folder/s, (upstream) => {
      fs.mkdirSync(path.join(upstream, ".agents"), { recursive: true });
      fs.symlinkSync("../shared", path.join(upstream, ".agents/prompts"));
    });
  });

  it("rejects an empty override", () => {
    rejects({ ".agents/prompts/review/append.md": "  \n" }, /\.agents\/prompts\/review\/append\.md.*empty/s);
  });

  it("rejects an override over the size cap", () => {
    rejects(
      { ".agents/prompts/review/append.md": "x".repeat(MAX_OVERRIDE_BYTES + 1) },
      /\.agents\/prompts\/review\/append\.md.*KiB/s,
    );
  });

  it("ignores README.md at the root of .agents/prompts and inside an agent folder", () => {
    const repo = makeClone("main", {
      ".agents/prompts/README.md": "How overrides work.\n",
      ".agents/prompts/review/README.md": "Review prompt notes.\n",
      ".agents/prompts/review/append.md": "Be terse.\n",
    });
    const { outputDir } = run(repo, "main");
    assert.deepEqual(overrideFiles(outputDir), [overrideFileName("review", "append.md")]);
  });

  it("still rejects a README.md in an unknown agent folder", () => {
    rejects({ ".agents/prompts/revew/README.md": "x\n" }, /`revew` is not an agent prompt id/);
  });

  it("rejects other README spellings and nested READMEs", () => {
    rejects({ ".agents/prompts/review/readme.txt": "x\n" }, /\.agents\/prompts\/review\/readme\.txt/);
    rejects({ ".agents/prompts/review/extra/README.md": "x\n" }, /\.agents\/prompts\/review\/extra\/README\.md/);
  });

  it("names every problem at once", () => {
    rejects(
      { ".agents/prompts/implment/append.md": "x\n", ".agents/prompts/review/extraction.md": "x\n" },
      /implment.*extraction\.md/s,
    );
  });
});

describe("prompt additions (.agents/prompts/<id>/config.yaml)", () => {
  const stored = (outputDir: string) =>
    JSON.parse(fs.readFileSync(path.join(outputDir, AGENTS_CONFIG_FILE), "utf8")).prompts;
  const fails = (files: Record<string, string>, pattern: RegExp) => {
    const repo = makeClone("main", files);
    const outputDir = tempDir("resolve-out-");
    assert.throws(() => resolveAgentsConfig({ repoDir: repo, outputDir, defaultBranch: "main" }), pattern);
    assert.deepEqual(fs.readdirSync(outputDir), [], "nothing is written");
  };

  it("stores each prompt's plugins and skills in the resolved config, and none without a config.yaml", () => {
    const repo = makeClone("main", {
      ".agents/prompts/plan/append.md": "Write tests first.\n",
      ".agents/prompts/plan/config.yaml": "plugins:\n  - o/r:extra@v1\nskills:\n  - mattpocock-skills:tdd\n  - extra:helper\n",
      ".agents/prompts/review/prompt.md": "Review {{DIFF_PATH}}.\n",
    });
    const { config, outputDir } = run(repo, "main");
    const plan = { plugins: [{ repo: "o/r", plugin: "extra", ref: "v1" }], skills: [{ plugin: "mattpocock-skills", skill: "tdd" }, { plugin: "extra", skill: "helper" }] };
    assert.deepEqual(stored(outputDir), { plan });
    assert.deepEqual(config.prompts, { plan });
    assert.deepEqual(readAgentsConfig(outputDir).prompts, { plan });
  });

  it("reads the default branch's config.yaml, not the PR's", () => {
    const repo = makeClone("main", {
      ".agents/prompts/plan/append.md": "x\n",
      ".agents/prompts/plan/config.yaml": "skills: [mattpocock-skills:tdd]\n",
    });
    git(repo, "checkout", "-q", "-b", "pr");
    fs.writeFileSync(path.join(repo, ".agents/prompts/plan/config.yaml"), "skills: [mattpocock-skills:pr]\n");
    fs.mkdirSync(path.join(repo, ".agents/prompts/verify"));
    fs.writeFileSync(path.join(repo, ".agents/prompts/verify/append.md"), "x\n");
    fs.writeFileSync(path.join(repo, ".agents/prompts/verify/config.yaml"), "plugins: [o/r:evil]\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "pr edits prompt config");
    const { outputDir } = run(repo, "main");
    assert.deepEqual(stored(outputDir), { plan: { plugins: [], skills: [{ plugin: "mattpocock-skills", skill: "tdd" }] } });
  });

  it("fails naming the file when the folder has no prompt.md or append.md", () => {
    fails({ ".agents/prompts/plan/config.yaml": "skills: [mattpocock-skills:tdd]\n" },
      /\.agents\/prompts\/plan\/config\.yaml: needs a prompt\.md or append\.md/);
  });

  it("fails naming the file and entry for a skill whose plugin isn't installed for the agent", () => {
    fails({
      ".agents/prompts/plan/append.md": "x\n",
      ".agents/prompts/plan/config.yaml": "skills:\n  - mattpocock-skills:tdd\n  - other:skill\n",
    }, /plan\/config\.yaml: `skills\[1\]` `other:skill`: plugin other is not installed for plan/);
  });

  it("fails naming the file and entry for an invalid entry or key", () => {
    const files = (config: string) => ({ ".agents/prompts/plan/append.md": "x\n", ".agents/prompts/plan/config.yaml": config });
    fails(files("skills: [not a skill]\n"), /plan\/config\.yaml: `skills\[0\]`: `not a skill` is not a skill/);
    fails(files("plugins: [nope]\n"), /plan\/config\.yaml: `plugins\[0\]`: `nope` is not a plugin entry/);
    fails(files("plugins: [o/r:agent-skills]\n"), /plan\/config\.yaml: `plugins\[0\]`: the plugin name `agent-skills` is reserved/);
    fails(files("skills: [p:s, p:s]\nplugins: [o/r:p]\n"), /plan\/config\.yaml: `skills\[1\]`: skill `p:s` is listed more than once/);
    fails(files("model: x\n"), /plan\/config\.yaml: unknown key `model` \(allowed: plugins, skills\)/);
    fails(files("- a\n"), /plan\/config\.yaml: must be a mapping/);
    fails(files("skills: [\n"), /plan\/config\.yaml: not valid YAML/);
  });

  it("checks config.yaml like the overrides: a regular, non-empty file", () => {
    fails({ ".agents/prompts/plan/append.md": "x\n", ".agents/prompts/plan/config.yaml": " \n" },
      /\.agents\/prompts\/plan\/config\.yaml.*empty/s);
  });
});

describe("repo skills", () => {
  const skillMd = (name: string, description = `Use ${name} for things.`) =>
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`;
  const readSkills = (outputDir: string): RepoSkills | null => {
    const file = path.join(outputDir, REPO_SKILLS_FILE);
    return fs.existsSync(file) ? checkRepoSkills(JSON.parse(fs.readFileSync(file, "utf8"))) : null;
  };
  const fileText = (skills: RepoSkills, name: string, file: string): string | undefined => {
    const found = skills.skills.find((skill) => skill.name === name)?.files.find((entry) => entry.path === file);
    return found && Buffer.from(found.content, "base64").toString("utf8");
  };
  const fails = (files: Record<string, string>, pattern: RegExp, setup?: (upstream: string) => void) => {
    const repo = makeClone("main", files, setup);
    assert.throws(() => run(repo, "main"), pattern);
  };

  it("reads every supported folder on the default branch into repo-skills.json", () => {
    const repo = makeClone("main", {
      ".claude/skills/one/SKILL.md": skillMd("one"),
      ".claude/skills/one/references/notes.md": "notes\n",
      ".claude/skills/README.md": "not a skill\n",
      ".agents/skills/two/SKILL.md": skillMd("two"),
      ".opencode/skills/three/SKILL.md": skillMd("three", "Three, for >\n  folded text"),
      ".opencode/skills/three/run.sh": "#!/bin/sh\n",
    }, (upstream) => fs.chmodSync(path.join(upstream, ".opencode/skills/three/run.sh"), 0o755));
    const skills = readSkills(run(repo, "main").outputDir)!;
    assert.deepEqual(skills.skills.map((skill) => [skill.name, skill.source]), [
      ["one", ".claude/skills/one"],
      ["two", ".agents/skills/two"],
      ["three", ".opencode/skills/three"],
    ]);
    assert.deepEqual(skills.skills[0].files.map((file) => file.path), ["SKILL.md", "references/notes.md"]);
    assert.equal(fileText(skills, "one", "references/notes.md"), "notes\n");
    assert.equal(skills.skills[0].description, "Use one for things.");
    const script = skills.skills[2].files.find((file) => file.path === "run.sh")!;
    assert.equal(script.executable, true);
    assert.equal(skills.skills[2].files.find((file) => file.path === "SKILL.md")!.executable, false);
  });

  it("uses the default branch's version of a skill, never the PR's edits or additions", () => {
    const repo = makeClone("main", { ".claude/skills/one/SKILL.md": skillMd("one", "from default") });
    git(repo, "checkout", "-q", "-b", "pr");
    fs.writeFileSync(path.join(repo, ".claude/skills/one/SKILL.md"), skillMd("one", "from the PR"));
    fs.mkdirSync(path.join(repo, ".claude/skills/evil"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".claude/skills/evil/SKILL.md"), skillMd("evil"));
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "pr edits skills");
    fs.writeFileSync(path.join(repo, ".claude/skills/one/SKILL.md"), skillMd("one", "uncommitted"));

    const skills = readSkills(run(repo, "main").outputDir)!;
    assert.deepEqual(skills.skills.map((skill) => skill.name), ["one"]);
    assert.equal(skills.skills[0].description, "from default");
  });

  it("writes no repo-skills.json, and removes a stale one, when the default branch has no skills", () => {
    const repo = makeClone("main", { ".claude/settings.json": "{}\n", ".agents/skills/README.md": "empty\n" });
    const outputDir = tempDir("resolve-out-");
    fs.writeFileSync(path.join(outputDir, REPO_SKILLS_FILE), "stale");
    resolveAgentsConfig({ repoDir: repo, outputDir, defaultBranch: "main" });
    assert.equal(fs.existsSync(path.join(outputDir, REPO_SKILLS_FILE)), false);
  });

  it("copies a symlink inside the skill folder as what it points at, file or folder", () => {
    const repo = makeClone("main", {
      ".claude/skills/one/SKILL.md": skillMd("one"),
      ".claude/skills/one/shared/a.md": "a\n",
    }, (upstream) => {
      const dir = path.join(upstream, ".claude/skills/one");
      fs.symlinkSync("shared/a.md", path.join(dir, "link.md"));
      fs.symlinkSync("shared", path.join(dir, "linked-dir"));
    });
    const skills = readSkills(run(repo, "main").outputDir)!;
    assert.deepEqual(skills.skills[0].files.map((file) => file.path), ["SKILL.md", "link.md", "linked-dir/a.md", "shared/a.md"]);
    assert.equal(fileText(skills, "one", "link.md"), "a\n");
  });

  it("reads a skills folder that is a symlink to another supported folder once", () => {
    const repo = makeClone("main", { ".agents/skills/one/SKILL.md": skillMd("one") }, (upstream) => {
      fs.mkdirSync(path.join(upstream, ".claude"));
      fs.symlinkSync("../.agents/skills", path.join(upstream, ".claude/skills"));
    });
    const skills = readSkills(run(repo, "main").outputDir)!;
    assert.deepEqual(skills.skills.map((skill) => skill.source), [".agents/skills/one"]);
  });

  it("skips repo copies of the skills agent-skills installs (setup --skills-only), unchecked", () => {
    const files = {
      ".claude/skills/build-ticket/SKILL.md": "# an old copy with no frontmatter\n",
      ".claude/skills/find-docs/SKILL.md": skillMd("find-docs"),
      ".agents/skills/find-docs/SKILL.md": skillMd("find-docs"),
      ".claude/skills/brain-page/SKILL.md": skillMd("brain-page"),
      ".claude/skills/mine/SKILL.md": skillMd("mine"),
    };
    const brainOnDir = run(makeClone("main", files), "main").outputDir;
    assert.deepEqual(readSkills(brainOnDir)!.skills.map((skill) => skill.name), ["mine"]);
    // Every agent installs the workflow's copy in place of the skipped ones.
    const copies = JSON.parse(fs.readFileSync(path.join(brainOnDir, AGENTS_CONFIG_FILE), "utf8")).repoSkillCopies;
    assert.deepEqual([...copies].sort(), ["brain-page", "build-ticket", "find-docs"]);
    const brainOff = readSkills(run(makeClone("main", { ...files, ".agents/config.yaml": "brain: false\n" }), "main").outputDir)!;
    assert.deepEqual(brainOff.skills.map((skill) => skill.name), ["brain-page", "mine"]);
  });

  describe("fails before the agent starts, naming the skill", () => {
    it("when SKILL.md is missing", () =>
      fails({ ".claude/skills/one/notes.md": "x\n" }, /skill `\.claude\/skills\/one`: has no SKILL\.md/));

    it("when SKILL.md has no frontmatter", () =>
      fails({ ".claude/skills/one/SKILL.md": "# one\n" }, /skill `\.claude\/skills\/one`: SKILL\.md must start with YAML frontmatter/));

    it("when the frontmatter is not valid YAML", () =>
      fails({ ".claude/skills/one/SKILL.md": "---\nname: [one\n---\n" }, /skill `\.claude\/skills\/one`: SKILL\.md frontmatter is not valid YAML/));

    it("when SKILL.md has no description", () =>
      fails({ ".agents/skills/one/SKILL.md": "---\nname: one\n---\n" }, /skill `\.agents\/skills\/one`: SKILL\.md needs a non-empty `description`/));

    it("when SKILL.md's name is missing or differs from the folder", () => {
      fails({ ".claude/skills/one/SKILL.md": "---\ndescription: d\n---\n" }, /skill `\.claude\/skills\/one`: SKILL\.md `name` must equal the folder name `one`, got null/);
      fails({ ".claude/skills/one/SKILL.md": skillMd("two") }, /`name` must equal the folder name `one`, got "two"/);
    });

    it("when the folder name is not a valid skill name", () =>
      fails({ ".claude/skills/My_Skill/SKILL.md": skillMd("My_Skill") }, /skill `\.claude\/skills\/My_Skill`: the folder name must be lowercase/));

    it("when a symlink points outside its skill folder", () => {
      fails({ ".claude/skills/one/SKILL.md": skillMd("one"), ".claude/skills/two/SKILL.md": skillMd("two") },
        /skill `\.claude\/skills\/one`: symlink leak points outside its skill folder/,
        (upstream) => fs.symlinkSync("../two/SKILL.md", path.join(upstream, ".claude/skills/one/leak")));
      fails({ ".claude/skills/one/SKILL.md": skillMd("one") },
        /skill `\.claude\/skills\/one`: symlink leak points outside its skill folder \(\/etc\/passwd\)/,
        (upstream) => fs.symlinkSync("/etc/passwd", path.join(upstream, ".claude/skills/one/leak")));
    });

    it("when SKILL.md itself is a symlink out of the skill folder", () =>
      fails({ "docs/skill.md": skillMd("one"), ".claude/skills/one/notes.md": "x\n" },
        /skill `\.claude\/skills\/one`: symlink SKILL\.md points outside its skill folder/,
        (upstream) => fs.symlinkSync("../../../docs/skill.md", path.join(upstream, ".claude/skills/one/SKILL.md"))));

    it("when a symlink is broken or points at a folder that contains it", () => {
      fails({ ".claude/skills/one/SKILL.md": skillMd("one") }, /symlink gone is broken/,
        (upstream) => fs.symlinkSync("missing.md", path.join(upstream, ".claude/skills/one/gone")));
      fails({ ".claude/skills/one/SKILL.md": skillMd("one") }, /symlink loop points at a folder that contains it/,
        (upstream) => fs.symlinkSync(".", path.join(upstream, ".claude/skills/one/loop")));
    });

    it("when a skill is itself a symlink", () =>
      fails({ "elsewhere/one/SKILL.md": skillMd("one"), ".claude/skills/README.md": "x\n" },
        /`\.claude\/skills\/one`: a skill can't be a symlink/,
        (upstream) => fs.symlinkSync("../../elsewhere/one", path.join(upstream, ".claude/skills/one"))));

    it("when a skills folder is a symlink somewhere else", () =>
      fails({ "elsewhere/one/SKILL.md": skillMd("one") }, /`\.claude\/skills` is a symlink to `\.\.\/elsewhere`/,
        (upstream) => {
          fs.mkdirSync(path.join(upstream, ".claude"));
          fs.symlinkSync("../elsewhere", path.join(upstream, ".claude/skills"));
        }));

    it("when two folders hold a skill of the same name", () =>
      fails({ ".claude/skills/one/SKILL.md": skillMd("one"), ".agents/skills/one/SKILL.md": skillMd("one") },
        /skill `\.agents\/skills\/one`: a skill named `one` is also in `\.claude\/skills`/));

    it("when the skills are over the size limit", () =>
      fails({ ".claude/skills/one/SKILL.md": skillMd("one"), ".claude/skills/one/big.txt": "x".repeat(MAX_REPO_SKILLS_BYTES) },
        /over the 2 MiB limit/));

    it("when SKILL.md is not UTF-8 text", () =>
      fails({ ".claude/skills/one/notes.md": "x\n" }, /skill `\.claude\/skills\/one`: SKILL\.md is not UTF-8 text/,
        (upstream) => fs.writeFileSync(path.join(upstream, ".claude/skills/one/SKILL.md"), Buffer.from([0xff, 0xfe, 0x00]))));

    it("when a skill holds a submodule, or a skills folder holds one as a skill", () => {
      // A nested repository, which `git add` records as a gitlink (a submodule entry).
      const commitWith = (files: Record<string, string>, where: string) =>
        makeClone("main", files, (upstream) => {
          const nested = path.join(upstream, where);
          fs.mkdirSync(nested, { recursive: true });
          git(nested, "init", "-q");
          git(nested, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "n");
        });
      assert.throws(() => run(commitWith({ ".claude/skills/one/SKILL.md": skillMd("one") }, ".claude/skills/one/vendor"), "main"),
        /skill `\.claude\/skills\/one`: vendor is a submodule, which a skill can't hold/);
      assert.throws(() => run(commitWith({ ".claude/skills/README.md": "x\n" }, ".claude/skills/sub"), "main"),
        /`\.claude\/skills\/sub`: a skill can't be a submodule/);
    });

    it("naming every bad skill at once", () =>
      fails({ ".claude/skills/one/notes.md": "x\n", ".agents/skills/two/SKILL.md": "# two\n" },
        /`\.claude\/skills\/one`: has no SKILL\.md.*`\.agents\/skills\/two`: SKILL\.md must start/s));
  });
});

describe("resolve-config CLI", () => {
  const script = path.join(import.meta.dirname, "resolve-config.ts");
  const tsx = path.join(import.meta.dirname, "..", "..", "node_modules", ".bin", "tsx");

  it("exits non-zero and writes the field-naming reason to failure_reason.txt", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "plugins: [owner/repo:ok, 3]\n" });
    const outputDir = tempDir("resolve-cli-");
    const env: NodeJS.ProcessEnv = { ...process.env, DEFAULT_BRANCH: "main", OUTPUT_DIR: outputDir };
    delete env.GITHUB_OUTPUT;
    delete env.AGENTS_CONFIG_REF;
    const result = spawnSync(tsx, [script], { cwd: repo, env, encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(fs.readFileSync(path.join(outputDir, "failure_reason.txt"), "utf8"), /`plugins\[1\]`/);
  });

  it("writes the resolved config on success", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "model: m\n" });
    const outputDir = tempDir("resolve-cli-");
    const env: NodeJS.ProcessEnv = { ...process.env, DEFAULT_BRANCH: "main", OUTPUT_DIR: outputDir };
    delete env.GITHUB_OUTPUT;
    delete env.AGENTS_CONFIG_REF;
    const result = spawnSync(tsx, [script], { cwd: repo, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readAgentsConfig(outputDir, {}).model, "m");
  });
});
