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
  readAgentsConfig,
} from "./agents-config";
import { parseGithubOutput, resolveAgentsConfig } from "./resolve-config";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const tempDir = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/**
 * Makes an upstream repo whose default branch `branch` holds `files`, and returns a clone of
 * it (so `origin/<branch>` exists), checked out on that branch.
 */
const makeClone = (branch: string, files: Record<string, string>): string => {
  const upstream = tempDir("resolve-upstream-");
  git(upstream, "init", "-q", "-b", branch);
  git(upstream, "config", "user.email", "t@example.com");
  git(upstream, "config", "user.name", "t");
  fs.writeFileSync(path.join(upstream, "README.md"), "x\n");
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(upstream, file)), { recursive: true });
    fs.writeFileSync(path.join(upstream, file), content);
  }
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
      model: DEFAULT_MODEL,
      plugins: [...DEFAULT_PLUGINS],
      brain: true,
      baseBranch: "main",
      codingStandardsFile: null,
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
    const repo = makeClone("main", { ".agents/config.yaml": "plugins: [ok, 3]\n" });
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
      ".agents/config.yaml": "setup: |\n  pip install -r a.txt\n  pip install -r b.txt\nplugins: [x/y/z, a/b/c]\n",
    });
    const githubOutput = path.join(tempDir("resolve-gh-"), "output");
    run(repo, "main", { githubOutput });
    const outputs = parseGithubOutput(fs.readFileSync(githubOutput, "utf8"));
    assert.deepEqual(outputs, {
      base_branch: "main",
      brain: "true",
      // A YAML `|` block keeps its trailing newline.
      setup: "pip install -r a.txt\npip install -r b.txt\n",
      plugins: "x/y/z\na/b/c",
    });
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

describe("resolve-config CLI", () => {
  const script = path.join(import.meta.dirname, "resolve-config.ts");
  const tsx = path.join(import.meta.dirname, "..", "..", "node_modules", ".bin", "tsx");

  it("exits non-zero and writes the field-naming reason to failure_reason.txt", () => {
    const repo = makeClone("main", { ".agents/config.yaml": "plugins: [ok, 3]\n" });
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
