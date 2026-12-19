// Run: npx tsx --test setup/files.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import {
  DEFAULT_MODEL,
  DEFAULT_PLUGINS,
  REQUIRED_PLUGINS,
  defaultSettings,
  formatPluginEntry,
} from "../agents/shared/agents-config";
import { AGENT_NAMES, parseAgentsConfig } from "../agents/shared/parse-agents-config";
import { PROMPT_IDS } from "../agents/shared/prompts";
import {
  DEFAULTS,
  codingStandardsStarter,
  configStarter,
  promptIdReadme,
  promptsReadme,
  readConfiguredAgents,
} from "./agents-dir.mjs";
import { applyFiles, planFiles, readSelection } from "./files.mjs";
import { AGENTS, agentByName } from "./manifest.mjs";
import { renderShim } from "./shims.mjs";

type Action = import("./files.mjs").Action;

const tempRepo = () => fs.mkdtempSync(path.join(os.tmpdir(), "setup-files-"));

const write = (dir: string, rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};

const read = (dir: string, rel: string) => fs.readFileSync(path.join(dir, rel), "utf8");

/** Every file under `dir`, as { relative path: content }. */
const snapshot = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    out[path.relative(dir, full)] = fs.readFileSync(full, "utf8");
  }
  return out;
};

const byPath = (actions: Action[]) => Object.fromEntries(actions.map((a) => [a.path, a]));

const shimPath = (name: string) => `.github/workflows/${agentByName(name)!.shim}`;

const allStarterPaths = [
  ".agents/CODING_STANDARDS.md",
  ".agents/config.yaml",
  ".agents/prompts/README.md",
  ...PROMPT_IDS.map((id) => `.agents/prompts/${id}/README.md`),
];

describe("starter defaults", () => {
  it("match agents-config.ts and the resolver's agent names", () => {
    assert.equal(DEFAULTS.model, DEFAULT_MODEL);
    assert.deepEqual(DEFAULTS.plugins, DEFAULT_PLUGINS.map(formatPluginEntry));
    assert.deepEqual(DEFAULTS.requiredPlugins, REQUIRED_PLUGINS.map((entry) => entry.plugin));
    assert.deepEqual(DEFAULTS.brain, defaultSettings().brain);
    assert.deepEqual(DEFAULTS.agents, [...AGENT_NAMES]);
  });

  it("a fully commented config.yaml parses to the defaults", () => {
    const text = configStarter({});
    assert.deepEqual(parseAgentsConfig(text), defaultSettings());
    assert.equal(readConfiguredAgents(text), null);
    for (const key of ["setup", "model", "plugins", "brain", "agents"]) {
      assert.match(text, new RegExp(`^# ${key}:`, "m"));
    }
    assert.ok(DEFAULT_PLUGINS.every((entry) => text.includes(`#   - "${formatPluginEntry(entry)}"`)));
    assert.ok(REQUIRED_PLUGINS.every((entry) => text.includes(entry.plugin)));
    assert.doesNotMatch(text, /"@/);
    assert.ok(text.includes(DEFAULT_MODEL));
  });

  it("a config.yaml with agents: parses and lists them", () => {
    const text = configStarter({ agents: ["review", "verify"] });
    assert.deepEqual(parseAgentsConfig(text), defaultSettings());
    assert.deepEqual(readConfiguredAgents(text), ["review", "verify"]);
  });

  it("the READMEs name the files and the id", () => {
    assert.match(promptsReadme(), /append\.md/);
    assert.match(promptsReadme(), /prompt\.md/);
    assert.match(promptsReadme(), /#prompt-overrides-agentsprompts/);
    assert.match(promptIdReadme("review"), /`review`/);
    assert.match(codingStandardsStarter(), /^# /);
    assert.doesNotMatch(promptsReadme() + promptIdReadme("review"), /\{\{/);
  });
});

describe("readConfiguredAgents", () => {
  it("returns null without agents: and the list with it", () => {
    assert.equal(readConfiguredAgents("model: x\n"), null);
    assert.equal(readConfiguredAgents(""), null);
    assert.deepEqual(readConfiguredAgents("agents: [review]\n"), ["review"]);
    assert.deepEqual(readConfiguredAgents("agents: []\n"), []);
  });

  it("rejects bad lists like the resolver does", () => {
    assert.throws(() => readConfiguredAgents("agents: review\n"), /`agents` must be a list/);
    assert.throws(() => readConfiguredAgents("agents: [revew]\n"), /`agents\[0\]`: `revew` is not an agent/);
    assert.throws(() => readConfiguredAgents("agents: [review, review]\n"), /listed more than once/);
    assert.throws(() => readConfiguredAgents("agents: [\n"), /not valid YAML/);
  });
});

describe("readSelection", () => {
  it("defaults to every agent", () => {
    assert.deepEqual(readSelection({ repoDir: tempRepo(), agentsFlag: undefined }), {
      agents: [...AGENT_NAMES],
      source: "default",
    });
  });

  it("uses --agents when there is no config.yaml, in manifest order", () => {
    assert.deepEqual(readSelection({ repoDir: tempRepo(), agentsFlag: ["verify", "review"] }), {
      agents: ["review", "verify"],
      source: "flag",
    });
    assert.throws(() => readSelection({ repoDir: tempRepo(), agentsFlag: ["revew"] }), /revew/);
    assert.throws(
      () => readSelection({ repoDir: tempRepo(), agentsFlag: ["review", "review"] }),
      /more than once/,
    );
  });

  it("stops when config.yaml exists and --agents is given", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", "model: x\n");
    assert.throws(
      () => readSelection({ repoDir: dir, agentsFlag: ["review"] }),
      /edit `agents:` in `\.agents\/config\.yaml`/,
    );
  });

  it("reads agents: from config.yaml, or all when it is absent", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", "agents: [review]\n");
    assert.deepEqual(readSelection({ repoDir: dir, agentsFlag: undefined }), {
      agents: ["review"],
      source: "config",
    });
    write(dir, ".agents/config.yaml", "model: x\n");
    assert.deepEqual(readSelection({ repoDir: dir, agentsFlag: undefined }), {
      agents: [...AGENT_NAMES],
      source: "config",
    });
    write(dir, ".agents/config.yaml", "agents: [revew]\n");
    assert.throws(() => readSelection({ repoDir: dir, agentsFlag: undefined }), /revew/);
  });
});

describe("planFiles", () => {
  it("creates everything in an empty repo, then reports it all unchanged", () => {
    const dir = tempRepo();
    const actions: Action[] = planFiles({ repoDir: dir, agents: [...AGENT_NAMES], ref: "v1", writeAgentsToConfig: false });
    const expected = [...AGENTS.map((a) => `.github/workflows/${a.shim}`), ...allStarterPaths];
    assert.deepEqual(actions.map((a) => a.path).sort(), [...expected].sort());
    assert.ok(actions.every((a) => a.kind === "create"));

    applyFiles(dir, actions);
    assert.equal(read(dir, shimPath("review")), renderShim(agentByName("review")!, "v1"));
    assert.equal(read(dir, ".agents/config.yaml"), configStarter({}));

    const again: Action[] = planFiles({ repoDir: dir, agents: [...AGENT_NAMES], ref: "v1", writeAgentsToConfig: false });
    assert.equal(again.length, expected.length);
    assert.ok(again.every((a) => a.kind === "unchanged"), JSON.stringify(again.filter((a) => a.kind !== "unchanged")));
  });

  it("writes only the chosen agents, and lists them in config.yaml", () => {
    const dir = tempRepo();
    const actions: Action[] = planFiles({ repoDir: dir, agents: ["review", "verify"], ref: "v1", writeAgentsToConfig: true });
    const paths = actions.map((a) => a.path);
    assert.deepEqual(paths.filter((p) => p.startsWith(".github/")).sort(), [shimPath("review"), shimPath("verify")].sort());
    assert.deepEqual(
      paths.filter((p) => /^\.agents\/prompts\/[^/]+\/README\.md$/.test(p)).sort(),
      [".agents/prompts/review/README.md", ".agents/prompts/verify/README.md"],
    );
    const config = byPath(actions)[".agents/config.yaml"];
    assert.match(config.content!, /^agents:/m);
    assert.deepEqual(readConfiguredAgents(config.content!), ["review", "verify"]);
  });

  it("leaves an existing CODING_STANDARDS.md alone", () => {
    const dir = tempRepo();
    write(dir, ".agents/CODING_STANDARDS.md", "# Ours\n");
    const actions: Action[] = planFiles({ repoDir: dir, agents: ["review"], ref: "v1", writeAgentsToConfig: false });
    const standards = byPath(actions)[".agents/CODING_STANDARDS.md"];
    assert.equal(standards.kind, "skip");
    assert.match(standards.reason!, /already exists/);
    applyFiles(dir, actions);
    assert.equal(read(dir, ".agents/CODING_STANDARDS.md"), "# Ours\n");
  });

  it("keeps shims pinned to a commit SHA unless --ref is given", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    const dir = tempRepo();
    applyFiles(dir, planFiles({ repoDir: dir, agents: ["review", "verify"], ref: sha, writeAgentsToConfig: true }));
    const handCopied = renderShim(agentByName("verify")!, sha).split("\n").slice(1).join("\n");
    write(dir, shimPath("verify"), handCopied);

    const kept = byPath(planFiles({ repoDir: dir, agents: ["review", "verify"], ref: "v1", writeAgentsToConfig: false }));
    for (const name of ["review", "verify"]) {
      assert.equal(kept[shimPath(name)].kind, "skip", name);
      assert.match(kept[shimPath(name)].reason!, /pinned to a commit; pass --ref to change it/);
    }

    const sameSha = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: sha, writeAgentsToConfig: false }));
    assert.equal(sameSha[shimPath("review")].kind, "unchanged");

    const moved = byPath(planFiles({ repoDir: dir, agents: ["review", "verify"], ref: "v1", writeAgentsToConfig: false, keepShaPins: false }));
    assert.equal(moved[shimPath("review")].kind, "update");
    assert.equal(moved[shimPath("verify")].kind, "update");
    assert.equal(moved[shimPath("verify")].content, handCopied.replace(`@${sha}`, "@v1"));
  });

  it("reads CRLF checkouts like LF ones", () => {
    const dir = tempRepo();
    applyFiles(dir, planFiles({ repoDir: dir, agents: ["review"], ref: "v1", writeAgentsToConfig: true }));
    write(dir, shimPath("review"), read(dir, shimPath("review")).replaceAll("\n", "\r\n"));

    const same = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v1", writeAgentsToConfig: false }));
    assert.equal(same[shimPath("review")].kind, "unchanged");
    const next = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v1.1", writeAgentsToConfig: false }));
    assert.equal(next[shimPath("review")].kind, "update");
    assert.equal(next[shimPath("review")].content, renderShim(agentByName("review")!, "v1.1"));
  });

  it("on a new ref, regenerates managed shims and changes only the ref in edited ones", () => {
    const dir = tempRepo();
    applyFiles(dir, planFiles({ repoDir: dir, agents: ["review", "verify"], ref: "v1", writeAgentsToConfig: true }));
    const edited = read(dir, shimPath("verify"))
      .replace("cancel-in-progress: false", "cancel-in-progress: true")
      .replace("# Generated by", "# Ours now. Generated by");
    write(dir, shimPath("verify"), edited);

    const actions: Action[] = planFiles({ repoDir: dir, agents: ["review", "verify"], ref: "v1.1", writeAgentsToConfig: false });
    const plan = byPath(actions);
    assert.equal(plan[shimPath("review")].kind, "update");
    assert.equal(plan[shimPath("verify")].kind, "update");
    assert.match(plan[shimPath("verify")].reason!, /edited locally; only the ref changed/);
    applyFiles(dir, actions);

    assert.equal(read(dir, shimPath("review")), renderShim(agentByName("review")!, "v1.1"));
    assert.equal(read(dir, shimPath("verify")), edited.replace("verify.yaml@v1\n", "verify.yaml@v1.1\n"));
  });

  it("removes deselected managed shims and leaves edited or hand-copied ones", () => {
    const dir = tempRepo();
    applyFiles(dir, planFiles({ repoDir: dir, agents: ["review", "verify", "plan"], ref: "v1", writeAgentsToConfig: false }));
    write(dir, shimPath("plan"), read(dir, shimPath("plan")).replace("cancel-in-progress", "cancel-in-progress "));

    let plan = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v1", writeAgentsToConfig: false }));
    assert.equal(plan[shimPath("verify")].kind, "remove");
    assert.equal(plan[shimPath("plan")].kind, "skip");
    assert.match(plan[shimPath("plan")].reason!, /delete it by hand/);
    applyFiles(dir, Object.values(plan));
    assert.equal(fs.existsSync(path.join(dir, shimPath("verify"))), false);
    assert.equal(fs.existsSync(path.join(dir, shimPath("plan"))), true);

    const handCopied = renderShim(agentByName("verify")!, "v1").split("\n").slice(1).join("\n");
    write(dir, shimPath("verify"), handCopied);
    plan = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v1", writeAgentsToConfig: false }));
    assert.equal(plan[shimPath("verify")].kind, "skip");
    assert.match(plan[shimPath("verify")].reason!, /not written by setup/);
    applyFiles(dir, Object.values(plan));
    assert.equal(read(dir, shimPath("verify")), handCopied);
  });

  it("skips a selected wrapper with no central uses: line", () => {
    const dir = tempRepo();
    const local = "name: Review\njobs:\n  review:\n    uses: ./.github/workflows/review.yaml\n";
    write(dir, shimPath("review"), local);
    const plan = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v1", writeAgentsToConfig: false }));
    assert.equal(plan[shimPath("review")].kind, "skip");
    assert.match(plan[shimPath("review")].reason!, /no central `uses:` line/);
  });

  it("writes nothing when it is only planned", () => {
    const dir = tempRepo();
    write(dir, ".agents/CODING_STANDARDS.md", "# Ours\n");
    write(dir, shimPath("verify"), renderShim(agentByName("verify")!, "v1"));
    const before = snapshot(dir);
    planFiles({ repoDir: dir, agents: ["review"], ref: "v2", writeAgentsToConfig: true });
    planFiles({ repoDir: dir, agents: [...AGENT_NAMES], ref: "v2", writeAgentsToConfig: false });
    assert.deepEqual(snapshot(dir), before);
  });
});
