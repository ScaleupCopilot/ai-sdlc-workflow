// Run: npx tsx --test setup/cli.test.ts
//
// Runs the whole command against a real temporary git repo and a fake, stateful `gh`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { main, parseOptions } from "./cli.mjs";
import { AGENTS, CENTRAL_REPO, LABELS } from "./manifest.mjs";
import { classifyShim } from "./shims.mjs";

type Result = { code: number; stdout: string; stderr: string };

const ok = (stdout = ""): Result => ({ code: 0, stdout, stderr: "" });
const fail = (stderr: string): Result => ({ code: 1, stdout: "", stderr });

const tempRepo = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-cli-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  return fs.realpathSync(dir);
};

/** A fake gh holding the repo's labels, variables and secrets, so a second run sees the first's writes. */
const fakeGh = (options: { nameWithOwner?: string; refs?: string[]; labels?: string[]; visibility?: string } = {}) => {
  const nameWithOwner = options.nameWithOwner ?? "acme/widgets";
  const labels = new Set(options.labels ?? []);
  const secrets = new Set<string>();
  const variables = new Set<string>();
  const calls: string[][] = [];
  const run = (args: string[], opts?: { input?: string }): Result => {
    calls.push(args);
    const [a, b] = args;
    if (a === "repo" && b === "view") {
      return ok(JSON.stringify({
        nameWithOwner,
        owner: { login: nameWithOwner.split("/")[0] },
        isInOrganization: false,
        visibility: options.visibility ?? "PRIVATE",
        defaultBranchRef: { name: "main" },
      }));
    }
    if (a === "api" && b.startsWith(`repos/${CENTRAL_REPO}/commits/`)) {
      const ref = b.slice(`repos/${CENTRAL_REPO}/commits/`.length);
      return (options.refs ?? ["v1", "v1.1"]).includes(ref) ? ok() : fail("gh: Not Found (HTTP 404)");
    }
    if (a === "label" && b === "list") return ok(JSON.stringify([...labels].map((name) => ({ name }))));
    if (a === "label" && b === "create") {
      labels.add(args[2]);
      return ok();
    }
    if (a === "secret" && b === "list") return ok(JSON.stringify([...secrets].map((name) => ({ name }))));
    if (a === "variable" && b === "list") return ok(JSON.stringify([...variables].map((name) => ({ name }))));
    if (a === "secret" && b === "set") {
      assert.ok(opts?.input, "secret value must come on stdin");
      secrets.add(args[2]);
      return ok();
    }
    if (a === "variable" && b === "get") return fail("variable not found");
    return fail(`fake gh: no answer for ${args.join(" ")}`);
  };
  return Object.assign(run, { calls, labels });
};

const run = async (cwd: string, argv: string[], gh: ReturnType<typeof fakeGh>, extra: { isTTY?: boolean; ask?: (question: string) => Promise<string> } = {}) => {
  const lines: string[] = [];
  const code = await main({
    argv,
    cwd,
    gh,
    isTTY: extra.isTTY ?? false,
    ask: extra.ask ?? (async () => ""),
    out: (line) => lines.push(line),
    version: "1.1.0",
  });
  return { code, output: lines.join("\n") };
};

/** Every file under dir, relative, with its content. */
const snapshot = (dir: string): Record<string, string> => {
  const files: Record<string, string> = {};
  const walk = (sub: string) => {
    for (const entry of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      if (entry.name === ".git") continue;
      const rel = path.join(sub, entry.name);
      if (entry.isDirectory()) walk(rel);
      else files[rel] = fs.readFileSync(path.join(dir, rel), "utf8");
    }
  };
  walk("");
  return files;
};

describe("parseOptions", () => {
  it("reads every option", () => {
    assert.deepEqual(parseOptions(["setup", "--dry-run", "--pin", "minor", "--ref", "v2", "--repo", "acme/widgets", "--agents", "review, verify", "--harness", "opencode", "--no-input"]), {
      help: false, dryRun: true, pin: "minor", ref: "v2", repo: "acme/widgets", agents: ["review", "verify"], harness: "opencode", noInput: true, skillsOnly: false,
    });
  });

  it("rejects an unknown --harness value", () => {
    assert.throws(() => parseOptions(["setup", "--harness", "bogus"]), /--harness must be one of: claude, opencode/);
    assert.equal(parseOptions(["setup"]).harness, undefined);
  });

  it("reads --skills-only", () => {
    assert.equal(parseOptions(["setup", "--skills-only"]).skillsOnly, true);
    assert.equal(parseOptions(["setup"]).skillsOnly, false);
  });

  it("shows help with no command or --help", () => {
    assert.equal(parseOptions([]).help, true);
    assert.equal(parseOptions(["setup", "--help"]).help, true);
  });

  it("rejects an unknown option, an unknown command, a bad --pin and a bad --ref", () => {
    assert.throws(() => parseOptions(["setup", "--force"]), /--force/);
    assert.throws(() => parseOptions(["install"]), /Unknown command `install`/);
    assert.throws(() => parseOptions(["setup", "--pin", "patch"]), /--pin must be major or minor/);
    assert.throws(() => parseOptions(["setup", "--ref", "v1 x"]), /not a valid git ref/);
    assert.throws(() => parseOptions(["setup", "--repo", "widgets"]), /--repo must be owner\/name/);
  });
});

describe("setup command", () => {
  it("sets up an empty repo, then reports everything unchanged on a second run", async () => {
    const repo = tempRepo();
    const gh = fakeGh();
    const first = await run(repo, ["setup"], gh);
    assert.equal(first.code, 0, first.output);
    for (const agent of AGENTS) {
      const text = fs.readFileSync(path.join(repo, ".github/workflows", agent.shim), "utf8");
      assert.equal(classifyShim(text).state, "managed");
      assert.match(text, new RegExp(`${agent.workflow}@v1$`, "m"));
    }
    assert.ok(fs.existsSync(path.join(repo, ".agents/config.yaml")));
    assert.deepEqual([...gh.labels].sort(), LABELS.map((label) => label.name).sort());
    assert.match(first.output, /created\s+\.github\/workflows\/agent-review\.yaml/);
    assert.match(first.output, /secret CLAUDE_CODE_OAUTH_TOKEN\s+missing/);

    const second = await run(repo, ["setup"], gh);
    assert.equal(second.code, 0, second.output);
    assert.doesNotMatch(second.output, /^\s+(created|updated|removed)\s/m);
    assert.match(second.output, /unchanged\s+13 label\(s\) already on the repo/);
  });

  it("pins the minor tag with --pin minor, and any ref with --ref", async () => {
    const repo = tempRepo();
    await run(repo, ["setup", "--pin", "minor", "--agents", "review"], fakeGh());
    assert.match(fs.readFileSync(path.join(repo, ".github/workflows/agent-review.yaml"), "utf8"), /review\.yaml@v1\.1$/m);
    assert.ok(!fs.existsSync(path.join(repo, ".github/workflows/agent-verify.yaml")));

    const sha = "0123456789abcdef0123456789abcdef01234567";
    await run(repo, ["setup", "--ref", sha], fakeGh({ refs: [sha] }));
    assert.match(fs.readFileSync(path.join(repo, ".github/workflows/agent-review.yaml"), "utf8"), new RegExp(`@${sha}$`, "m"));
  });

  it("keeps a SHA pin on a re-run without --ref", async () => {
    const repo = tempRepo();
    const sha = "0123456789abcdef0123456789abcdef01234567";
    await run(repo, ["setup", "--ref", sha, "--agents", "review"], fakeGh({ refs: [sha] }));
    const result = await run(repo, ["setup"], fakeGh());
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /skipped\s+\.github\/workflows\/agent-review\.yaml \(pinned to a commit; pass --ref to change it\)/);
    assert.match(fs.readFileSync(path.join(repo, ".github/workflows/agent-review.yaml"), "utf8"), new RegExp(`@${sha}$`, "m"));
  });

  it("writes nothing on a dry run", async () => {
    const repo = tempRepo();
    const gh = fakeGh();
    const before = snapshot(repo);
    const result = await run(repo, ["setup", "--dry-run"], gh);
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(snapshot(repo), before);
    assert.equal(gh.labels.size, 0);
    assert.match(result.output, /would create\s+\.github\/workflows\/agent-review\.yaml/);
    assert.match(result.output, /would create\s+agent:review/);
    assert.ok(!gh.calls.some((args) => args[1] === "create" || args[1] === "set"));
  });

  it("migrates a v1 plugins: list, warns about an unknown old ID, and writes nothing on a dry run", async () => {
    const repo = tempRepo();
    fs.mkdirSync(path.join(repo, ".agents"));
    const v1 = [
      "plugins:",
      '  - "@EveryInc/every-marketplace/compound-engineering"',
      '  - "@acme/market/widget"',
      "",
    ].join("\n");
    fs.writeFileSync(path.join(repo, ".agents/config.yaml"), v1);

    const dry = await run(repo, ["setup", "--dry-run"], fakeGh());
    assert.equal(dry.code, 0, dry.output);
    assert.match(dry.output, /would update\s+\.agents\/config\.yaml \(migrated 1 `plugins:` entry to v2\)/);
    assert.match(dry.output, /Warning: .*`@acme\/market\/widget` is an old plugin ID.*docs\/SETUP\.md#plugins/);
    assert.equal(fs.readFileSync(path.join(repo, ".agents/config.yaml"), "utf8"), v1);

    const real = await run(repo, ["setup"], fakeGh());
    assert.equal(real.code, 0, real.output);
    assert.match(real.output, /updated\s+\.agents\/config\.yaml \(migrated 1 `plugins:` entry to v2\)/);
    assert.equal(fs.readFileSync(path.join(repo, ".agents/config.yaml"), "utf8"), 'plugins:\n  - "@acme/market/widget"\n');

    const again = await run(repo, ["setup"], fakeGh());
    assert.match(again.output, /unchanged\s+\.agents\/config\.yaml/);
    assert.match(again.output, /Warning: .*`@acme\/market\/widget`/);
  });

  it("stops before writing when the ref doesn't exist", async () => {
    const repo = tempRepo();
    const result = await run(repo, ["setup"], fakeGh({ refs: [] }));
    assert.equal(result.code, 1);
    assert.match(result.output, /has no ref `v1`.*--ref/s);
    assert.deepEqual(snapshot(repo), {});
  });

  it("asks for --repo when remotes point at several repos", async () => {
    const repo = tempRepo();
    execFileSync("git", ["remote", "add", "origin", "git@github.com:acme/widgets.git"], { cwd: repo });
    execFileSync("git", ["remote", "add", "upstream", "https://github.com/upstream/widgets.git"], { cwd: repo });
    const gh = fakeGh();
    const result = await run(repo, ["setup"], gh);
    assert.equal(result.code, 1);
    assert.match(result.output, /several repos .* Pass --repo owner\/name/);
    assert.deepEqual(snapshot(repo), {});

    const chosen = await run(repo, ["setup", "--repo", "acme/widgets", "--no-input"], fakeGh());
    assert.equal(chosen.code, 0, chosen.output);
  });

  it("exits 1 when creating a label fails, after printing the summary", async () => {
    const repo = tempRepo();
    const gh = fakeGh();
    const failing = Object.assign(
      (args: string[], opts?: { input?: string }) =>
        args[0] === "label" && args[1] === "create" && args[2] === "agent:review" ? fail("HTTP 403: forbidden") : gh(args, opts),
      { calls: gh.calls, labels: gh.labels },
    );
    const result = await run(repo, ["setup"], failing);
    assert.equal(result.code, 1);
    assert.match(result.output, /failed\s+agent:review \(HTTP 403: forbidden\)/);
    assert.match(result.output, /Next steps/);
  });

  it("refuses to run in the central repo", async () => {
    const result = await run(tempRepo(), ["setup"], fakeGh({ nameWithOwner: CENTRAL_REPO }));
    assert.equal(result.code, 1);
    assert.match(result.output, /dogfood wrappers/);
  });

  it("refuses --agents once .agents/config.yaml exists", async () => {
    const repo = tempRepo();
    fs.mkdirSync(path.join(repo, ".agents"));
    fs.writeFileSync(path.join(repo, ".agents/config.yaml"), "setup: npm ci\n");
    const result = await run(repo, ["setup", "--agents", "review"], fakeGh());
    assert.equal(result.code, 1);
    assert.match(result.output, /edit `agents:`/);
  });

  it("asks for missing secrets only in a terminal, and never with --no-input", async () => {
    const asked: string[] = [];
    const ask = async (question: string) => {
      asked.push(question);
      return question.includes("CLAUDE_CODE_OAUTH_TOKEN") ? "token-value" : "";
    };
    const gh = fakeGh();
    await run(tempRepo(), ["setup", "--no-input"], gh, { isTTY: true, ask });
    await run(tempRepo(), ["setup"], gh, { isTTY: false, ask });
    assert.deepEqual(asked, []);

    const result = await run(tempRepo(), ["setup"], gh, { isTTY: true, ask });
    assert.ok(asked.length > 0);
    assert.match(result.output, /secret CLAUDE_CODE_OAUTH_TOKEN\s+set now/);
    assert.doesNotMatch(result.output, /token-value/);
  });

  it("reminds a public repo about the pull_request_target policy", async () => {
    const result = await run(tempRepo(), ["setup", "--dry-run"], fakeGh({ visibility: "PUBLIC" }));
    assert.match(result.output, /public: allow pull_request_target/);
  });
});

describe("setup --harness", () => {
  const config = (repo: string) => fs.readFileSync(path.join(repo, ".agents/config.yaml"), "utf8");

  it("writes active opencode keys on a first run, checks OPENCODE_API_KEY, and nags about the model", async () => {
    const repo = tempRepo();
    const result = await run(repo, ["setup", "--harness", "opencode", "--no-input"], fakeGh());
    assert.equal(result.code, 0, result.output);
    assert.match(config(repo), /^harness: opencode$/m);
    assert.match(config(repo), /^model: provider\/model$/m);
    assert.match(result.output, /harness opencode;/);
    assert.match(result.output, /secret OPENCODE_API_KEY\s+missing/);
    assert.doesNotMatch(result.output, /CLAUDE_CODE_OAUTH_TOKEN/);
    assert.match(result.output, /provider\/model.*placeholder/);
  });

  it("defaults to claude without a terminal and without --harness", async () => {
    const repo = tempRepo();
    const result = await run(repo, ["setup"], fakeGh(), { isTTY: false });
    assert.match(config(repo), /^# harness: claude$/m);
    assert.doesNotMatch(config(repo), /^harness:/m);
    assert.match(result.output, /harness claude;/);
  });

  it("asks for the harness in a terminal, and sets up opencode when chosen", async () => {
    const repo = tempRepo();
    const asked: string[] = [];
    const ask = async (question: string) => {
      asked.push(question);
      if (question.includes("Harness")) return "opencode";
      if (question.includes("OPENCODE_API_KEY")) return "key-value";
      return "";
    };
    const result = await run(repo, ["setup"], fakeGh(), { isTTY: true, ask });
    assert.ok(asked.some((q) => q.includes("Harness")));
    assert.match(config(repo), /^harness: opencode$/m);
    assert.match(result.output, /secret OPENCODE_API_KEY\s+set now/);
    assert.doesNotMatch(result.output, /key-value/);
  });

  it("switches the harness on an existing config, rewriting harness and model", async () => {
    const repo = tempRepo();
    await run(repo, ["setup", "--no-input"], fakeGh());
    assert.match(config(repo), /^# harness: claude$/m);

    const result = await run(repo, ["setup", "--harness", "opencode", "--no-input"], fakeGh());
    assert.equal(result.code, 0, result.output);
    assert.match(config(repo), /^harness: opencode$/m);
    assert.match(config(repo), /^model: provider\/model$/m);
    assert.match(result.output, /switched harness to opencode/);
    assert.match(result.output, /secret OPENCODE_API_KEY\s+missing/);
  });

  it("switches opencode back to claude: reverts model, re-checks CLAUDE_CODE_OAUTH_TOKEN, no model nag, warns on orphaned provider:", async () => {
    const repo = tempRepo();
    await run(repo, ["setup", "--harness", "opencode", "--no-input"], fakeGh());
    // A hand-added opencode-only provider: block that must not silently survive the switch.
    fs.appendFileSync(
      path.join(repo, ".agents/config.yaml"),
      "provider:\n  myorg:\n    options:\n      baseURL: https://example.com\n",
    );

    const result = await run(repo, ["setup", "--harness", "claude", "--no-input"], fakeGh());
    assert.equal(result.code, 0, result.output);
    assert.match(config(repo), /^harness: claude$/m);
    assert.match(config(repo), /^model: claude-opus-4-8$/m);
    assert.match(result.output, /switched harness to claude/);
    assert.match(result.output, /secret CLAUDE_CODE_OAUTH_TOKEN\s+missing/);
    assert.doesNotMatch(result.output, /OPENCODE_API_KEY/);
    assert.doesNotMatch(result.output, /provider\/model/);
    assert.match(result.output, /`provider:` only applies to opencode; remove it by hand/);
  });

  it("leaves the config alone when --harness matches the configured harness", async () => {
    const repo = tempRepo();
    await run(repo, ["setup", "--no-input"], fakeGh());
    const before = config(repo);
    const result = await run(repo, ["setup", "--harness", "claude", "--no-input"], fakeGh());
    assert.equal(config(repo), before);
    assert.match(result.output, /unchanged\s+\.agents\/config\.yaml/);
  });

  it("writes nothing on a dry run and never prompts for the harness", async () => {
    const repo = tempRepo();
    const asked: string[] = [];
    const ask = async (question: string) => {
      asked.push(question);
      return "";
    };
    const before = snapshot(repo);
    const result = await run(repo, ["setup", "--dry-run", "--harness", "opencode"], fakeGh(), { isTTY: true, ask });
    assert.deepEqual(snapshot(repo), before);
    assert.deepEqual(asked, []);
    assert.match(result.output, /harness opencode;/);
    assert.match(result.output, /secret OPENCODE_API_KEY\s+missing/);
  });
});

describe("setup --skills-only", () => {
  const skillPaths = (dir: string) =>
    Object.keys(snapshot(dir)).filter((p) => p.startsWith(path.join(".claude", "skills") + path.sep));

  it("installs the vendored skills under .claude/skills/ and nothing else, with no gh calls", async () => {
    const repo = tempRepo();
    const gh = fakeGh();
    const result = await run(repo, ["setup", "--skills-only"], gh);
    assert.equal(result.code, 0, result.output);

    // The real vendored skills land under .claude/skills/.
    assert.ok(fs.existsSync(path.join(repo, ".claude/skills/build-ticket/SKILL.md")), result.output);
    assert.ok(fs.existsSync(path.join(repo, ".claude/skills/build-feature-map/SKILL.md")), result.output);

    // No shims, no .agents/, no labels, no GitHub.
    assert.ok(!fs.existsSync(path.join(repo, ".github")), "wrote a shim");
    assert.ok(!fs.existsSync(path.join(repo, ".agents")), "seeded .agents/");
    assert.deepEqual(gh.calls, [], "made a gh call");
    assert.equal(gh.labels.size, 0);
    assert.match(result.output, /Skills/);
    assert.match(result.output, /created\s+\.claude\/skills\/build-ticket\/SKILL\.md/);

    // A second run reports everything unchanged.
    const second = await run(repo, ["setup", "--skills-only"], gh);
    assert.equal(second.code, 0, second.output);
    assert.doesNotMatch(second.output, /^\s+(created|updated)\s/m);
  });

  it("writes nothing on a dry run", async () => {
    const repo = tempRepo();
    const gh = fakeGh();
    const before = snapshot(repo);
    const result = await run(repo, ["setup", "--skills-only", "--dry-run"], gh);
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(snapshot(repo), before);
    assert.deepEqual(gh.calls, []);
    assert.match(result.output, /would create\s+\.claude\/skills\/build-ticket\/SKILL\.md/);
  });

  it("a normal run installs no skills (out-of-scope guard)", async () => {
    const repo = tempRepo();
    const result = await run(repo, ["setup"], fakeGh());
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(skillPaths(repo), []);
  });
});
