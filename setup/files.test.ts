// Run: npx tsx --test setup/files.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { parse, parseAllDocuments } from "yaml";
import {
  DEFAULT_MODEL,
  DEFAULT_PLUGINS,
  HARNESS_NAMES,
  REQUIRED_PLUGINS,
  defaultSettings,
  formatPluginEntry,
} from "../agents/shared/agents-config";
import { AGENT_NAMES, LEGACY_PLUGIN_IDS, parseAgentsConfig } from "../agents/shared/parse-agents-config";
import { PROMPT_IDS } from "../agents/shared/prompts";
import {
  DEFAULTS,
  HARNESS_NAMES as SETUP_HARNESS_NAMES,
  LEGACY_PLUGIN_IDS as SETUP_LEGACY_PLUGIN_IDS,
  codingStandardsStarter,
  configStarter,
  migratePlugins as migrateConfigPlugins,
  promptIdReadme,
  promptsReadme,
  readConfiguredAgents,
  readConfiguredHarness,
  rewriteHarness,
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
    assert.equal(readConfiguredHarness(text), "claude");
    for (const key of ["setup", "harness", "model", "plugins", "brain", "agents"]) {
      assert.match(text, new RegExp(`^# ${key}:`, "m"));
    }
    assert.ok(DEFAULT_PLUGINS.every((entry) => text.includes(`#   - "${formatPluginEntry(entry)}"`)));
    const example = /^# plugins:\n((?:#   - .*\n)+)/m.exec(text);
    assert.ok(example, "the plugins key shows an example entry");
    const uncommented = parseAgentsConfig(`plugins:\n${example[1].replaceAll(/^# /gm, "")}`);
    assert.deepEqual(uncommented.plugins.at(-1)?.plugin, "context7", "the example entry is valid when uncommented");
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

describe("harness", () => {
  it("mirrors HARNESS_NAMES from agents-config.ts", () => {
    assert.deepEqual([...SETUP_HARNESS_NAMES], [...HARNESS_NAMES]);
    assert.equal(DEFAULTS.harness, defaultSettings().harness);
  });

  it("writes active opencode keys that parse, and keeps the claude keys commented", () => {
    const claude = configStarter({});
    assert.match(claude, /^# harness: claude$/m);
    assert.doesNotMatch(claude, /^harness:/m);

    const opencode = configStarter({ harness: "opencode" });
    assert.match(opencode, /^harness: opencode$/m);
    assert.match(opencode, /^model: provider\/model$/m);
    const parsed = parseAgentsConfig(opencode);
    assert.equal(parsed.harness, "opencode");
    assert.equal(parsed.model, "provider/model");
  });

  it("reads the configured harness, defaulting to claude", () => {
    assert.equal(readConfiguredHarness(""), "claude");
    assert.equal(readConfiguredHarness("model: x\n"), "claude");
    assert.equal(readConfiguredHarness("harness: opencode\n"), "opencode");
    assert.throws(() => readConfiguredHarness("harness: nope\n"), /`harness` must be one of/);
  });

  it("rewrites harness and model when switching, uncommenting the starter keys", () => {
    const toOpencode = rewriteHarness(configStarter({}), "opencode");
    assert.match(toOpencode, /^harness: opencode$/m);
    assert.match(toOpencode, /^model: provider\/model$/m);
    assert.doesNotMatch(toOpencode, /^# harness:/m);
    assert.equal(parseAgentsConfig(toOpencode).harness, "opencode");

    const back = rewriteHarness(toOpencode, "claude");
    assert.match(back, /^harness: claude$/m);
    assert.match(back, new RegExp(`^model: ${DEFAULT_MODEL}$`, "m"));
    assert.equal(parseAgentsConfig(back).harness, "claude");

    // Appends the keys when the file has neither.
    const appended = rewriteHarness("setup: npm ci\n", "opencode");
    assert.match(appended, /^harness: opencode$/m);
    assert.match(appended, /^model: provider\/model$/m);
    assert.match(appended, /^setup: npm ci$/m);
  });

  it("planFiles writes active opencode keys on create", () => {
    const dir = tempRepo();
    const actions = planFiles({ repoDir: dir, agents: ["review"], ref: "v1", writeAgentsToConfig: false, harness: "opencode" });
    const config = byPath(actions)[".agents/config.yaml"];
    assert.equal(config.kind, "create");
    assert.match(config.content!, /^harness: opencode$/m);
    assert.match(config.content!, /^model: provider\/model$/m);
  });

  it("planFiles switches the harness on an existing config", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", "harness: claude\nmodel: claude-opus-4-8\nbrain: false\n");
    const actions = planFiles({ repoDir: dir, agents: ["review"], ref: "v1", writeAgentsToConfig: false, switchHarness: "opencode" });
    const config = byPath(actions)[".agents/config.yaml"];
    assert.equal(config.kind, "update");
    assert.match(config.reason!, /switched harness to opencode/);
    assert.match(config.content!, /^harness: opencode$/m);
    assert.match(config.content!, /^model: provider\/model$/m);
    assert.match(config.content!, /^brain: false$/m);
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
  it("defaults to every agent, with no configured harness", () => {
    assert.deepEqual(readSelection({ repoDir: tempRepo(), agentsFlag: undefined }), {
      agents: [...AGENT_NAMES],
      source: "default",
      harness: null,
    });
  });

  it("uses --agents when there is no config.yaml, in manifest order", () => {
    assert.deepEqual(readSelection({ repoDir: tempRepo(), agentsFlag: ["verify", "review"] }), {
      agents: ["review", "verify"],
      source: "flag",
      harness: null,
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
      harness: "claude",
    });
    write(dir, ".agents/config.yaml", "model: x\n");
    assert.deepEqual(readSelection({ repoDir: dir, agentsFlag: undefined }), {
      agents: [...AGENT_NAMES],
      source: "config",
      harness: "claude",
    });
    write(dir, ".agents/config.yaml", "agents: [revew]\n");
    assert.throws(() => readSelection({ repoDir: dir, agentsFlag: undefined }), /revew/);
  });

  it("reports the configured harness from config.yaml", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", "harness: opencode\nmodel: anthropic/claude-opus-4-8\n");
    assert.equal(readSelection({ repoDir: dir, agentsFlag: undefined }).harness, "opencode");
    write(dir, ".agents/config.yaml", "harness: nonsense\n");
    assert.throws(() => readSelection({ repoDir: dir, agentsFlag: undefined }), /`harness` must be one of/);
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

describe("migratePlugins", () => {
  const OLD = {
    ce: "@EveryInc/every-marketplace/compound-engineering",
    mp: "@mattpocock/mattpocock/mattpocock-skills",
    pt: "@MoxyWolfLLC/moxywolf-plugins/ponytail",
    c7: "@anthropics/claude-plugins-official/context7",
  };
  const C7 = "anthropics/claude-plugins-official:context7";
  /** Every input this suite migrates, for the YAML check at the end. */
  const fixtures: string[] = [];
  const migratePlugins = (text: string) => {
    fixtures.push(text);
    return migrateConfigPlugins(text);
  };

  it("mirrors LEGACY_PLUGIN_IDS", () => {
    assert.deepEqual(SETUP_LEGACY_PLUGIN_IDS, LEGACY_PLUGIN_IDS);
    assert.deepEqual(Object.keys(SETUP_LEGACY_PLUGIN_IDS).sort(), Object.values(OLD).sort());
  });

  it("drops a list of only the four former defaults, keeping every other byte", () => {
    const before = [
      "# Our agent settings",
      "setup: npm ci",
      "",
      "plugins: # extras",
      `  - "${OLD.ce}"`,
      `  - "${OLD.mp}"   # skills`,
      "  # context7 for docs lookups",
      `  - "${OLD.c7}"  # docs`,
      `  - "${OLD.pt}"`,
      "",
      "brain: false",
      "",
    ].join("\n");
    const after = ["# Our agent settings", "setup: npm ci", "", "", "brain: false", ""].join("\n");
    const result = migratePlugins(before);
    assert.equal(result.text, after);
    assert.equal(result.migrated, 4);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(parseAgentsConfig(result.text).plugins, defaultSettings().plugins);
    assert.deepEqual(migratePlugins(result.text), { text: result.text, migrated: 0, warnings: [] });
  });

  it("keeps the rewritten context7 line when the list holds another extra", () => {
    const before = [
      "plugins:",
      `  - "${OLD.ce}"`,
      `  - "${OLD.mp}"`,
      `  - "${OLD.pt}"`,
      `  - "${OLD.c7}"  # docs`,
      "  - owner/repo:thing@v1.2",
      "brain: false",
      "",
    ].join("\n");
    const result = migratePlugins(before);
    assert.equal(result.text, `plugins:\n  - "${C7}"  # docs\n  - owner/repo:thing@v1.2\nbrain: false\n`);
    assert.equal(result.migrated, 4);
    const parsed = parseAgentsConfig(result.text).plugins.map((entry) => entry.plugin);
    assert.deepEqual(parsed, [...DEFAULTS.requiredPlugins, "context7", "thing"]);
    assert.deepEqual(migratePlugins(result.text), { text: result.text, migrated: 0, warnings: [] });
  });

  it("leaves a new-form context7 the user wrote, even alone", () => {
    const before = `plugins:\n  - ${C7}\n`;
    assert.deepEqual(migratePlugins(before), { text: before, migrated: 0, warnings: [] });
  });

  it("writes plugins: [] when only the required plugins were listed", () => {
    const before = `model: x\nplugins:   # ours\n- '${OLD.ce}'\n- '${OLD.mp}'\n- '${OLD.pt}'\nbrain: true\n`;
    const result = migratePlugins(before);
    assert.equal(result.text, "model: x\nplugins: []   # ours\nbrain: true\n");
    assert.equal(result.migrated, 3);
    assert.deepEqual(parseAgentsConfig(result.text).plugins.map((entry) => entry.plugin), DEFAULTS.requiredPlugins);
  });

  it("handles single, double and no quotes, inline comments and CRLF", () => {
    const before = [
      "plugins:",
      `    - ${OLD.ce}`,
      `    -   '${OLD.c7}' # docs`,
      `    - "${OLD.pt}"#not a comment, part of the line`,
      "agents: [review]",
      "",
    ].join("\r\n");
    const result = migratePlugins(before);
    // The third line isn't a valid item (no space before #), so the whole list is left for a hand edit.
    assert.equal(result.text, before);
    assert.match(result.warnings.join("\n"), /edit it by hand/i);

    const clean = ["plugins:", `    - ${OLD.ce}`, `    -   '${OLD.c7}' # docs`, `    - "${OLD.pt}"`, "    - o/r:x", "agents: [review]", ""].join("\r\n");
    const migrated = migratePlugins(clean);
    assert.equal(migrated.text, ["plugins:", `    -   '${C7}' # docs`, "    - o/r:x", "agents: [review]", ""].join("\r\n"));
    assert.equal(migrated.migrated, 3);

    const plain = migratePlugins(`plugins:\n  - ${OLD.c7}\n  - o/r:x\n`);
    assert.equal(plain.text, `plugins:\n  - ${C7}\n  - o/r:x\n`);

    const dropped = migratePlugins(["a: 1", "plugins:", `  - ${OLD.ce}`, `  - '${OLD.c7}'`, "b: 2", ""].join("\r\n"));
    assert.equal(dropped.text, "a: 1\r\nb: 2\r\n");
  });

  it("leaves an unknown old ID and warns about it", () => {
    const before = `plugins:\n  - "${OLD.ce}"\n  - "@x/y/z" # ours\n`;
    const result = migratePlugins(before);
    assert.equal(result.text, `plugins:\n  - "@x/y/z" # ours\n`);
    assert.equal(result.migrated, 1);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /`@x\/y\/z` is an old plugin ID/);
    assert.match(result.warnings[0], /<owner>\/<repo>:<plugin>\[@<ref>\]/);
    assert.match(result.warnings[0], /docs\/SETUP\.md#plugins/);
  });

  it("leaves new-form entries alone", () => {
    const before = `plugins:\n  - owner/repo:thing@v1.2\n  - "${C7}@main"\n`;
    assert.deepEqual(migratePlugins(before), { text: before, migrated: 0, warnings: [] });
    const mixed = migratePlugins(`plugins:\n  - "${OLD.mp}"\n  - owner/repo:thing@v1.2\n`);
    assert.equal(mixed.text, "plugins:\n  - owner/repo:thing@v1.2\n");
  });

  it("doesn't edit a flow list, and warns only when it holds an old ID", () => {
    const flow = `plugins: ["${OLD.ce}", "${OLD.c7}"]\n`;
    const result = migratePlugins(flow);
    assert.equal(result.text, flow);
    assert.equal(result.migrated, 0);
    assert.match(result.warnings[0], /Edit it by hand/);
    assert.ok(Object.entries(LEGACY_PLUGIN_IDS).every(([old]) => result.warnings[0].includes(old)));
    assert.ok(result.warnings[0].includes(C7));

    const multiline = `plugins: [\n  "${OLD.ce}",\n]\n`;
    assert.equal(migratePlugins(multiline).warnings.length, 1);

    for (const fine of ["plugins: []\n", `plugins: [${C7}]\n`, "plugins:\n", "plugins: # none\nbrain: true\n"]) {
      assert.deepEqual(migratePlugins(fine), { text: fine, migrated: 0, warnings: [] }, fine);
    }
  });

  it("changes nothing without a plugins: key, or in the starter", () => {
    for (const text of ["model: x\n", "", configStarter({}), configStarter({ agents: ["review"] }), `# plugins:\n#   - "${OLD.ce}"\n`]) {
      assert.deepEqual(migratePlugins(text), { text, migrated: 0, warnings: [] });
    }
  });

  it("is idempotent", () => {
    const before = `plugins:\n  - "${OLD.ce}"\n  - "${OLD.c7}"\n  - "@x/y/z"\n`;
    const once = migratePlugins(before);
    const twice = migratePlugins(once.text);
    assert.equal(twice.text, once.text);
    assert.equal(twice.migrated, 0);
    const empty = migratePlugins(`plugins:\n  - "${OLD.ce}"\n`);
    assert.deepEqual(migratePlugins(empty.text), { text: empty.text, migrated: 0, warnings: [] });
  });

  it("drops the key's indented comments so they can't join a block scalar above it", () => {
    const before = `notes: |\n  hello\nplugins:\n  # pinned by us\n  - "${OLD.ce}"\n  - "${OLD.c7}"\n`;
    const result = migratePlugins(before);
    assert.equal(result.text, "notes: |\n  hello\n");
    assert.equal(result.migrated, 2);
    assert.equal(parse(result.text).notes, parse(before).notes);
    assert.equal(parse(result.text).notes, "hello\n");

    const column0 = `# about plugins\nplugins:\n  - "${OLD.ce}"\n  - "${OLD.c7}"\nbrain: true\n`;
    assert.equal(migratePlugins(column0).text, "# about plugins\nbrain: true\n");
  });

  it("leaves a list for a hand edit when the edit would change another setting", () => {
    // The blank line under the key would join the |+ scalar, which keeps trailing blank lines.
    const before = `notes: |+\n  hello\nplugins:\n\n  - "${OLD.ce}"\n  - "${OLD.c7}"\nbrain: true\n`;
    const result = migratePlugins(before);
    assert.equal(result.text, before);
    assert.equal(result.migrated, 0);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /Edit it by hand/);
  });

  it("keeps a leading BOM", () => {
    const before = `\uFEFFplugins:\n  - "${OLD.ce}"\n  - "${OLD.c7}"\n  - o/r:x\n`;
    const result = migratePlugins(before);
    assert.equal(result.text, `\uFEFFplugins:\n  - "${C7}"\n  - o/r:x\n`);
    assert.equal(result.migrated, 2);
    assert.deepEqual(migratePlugins(result.text), { text: result.text, migrated: 0, warnings: [] });
    assert.equal(migratePlugins(`\uFEFFa: 1\nplugins:\n  - "${OLD.c7}"\n`).text, "\uFEFFa: 1\n");
  });

  it("accepts a quoted key", () => {
    const single = migratePlugins(`'plugins':\n  - "${OLD.ce}"\n  - "${OLD.c7}"\n  - o/r:x\n`);
    assert.equal(single.text, `'plugins':\n  - "${C7}"\n  - o/r:x\n`);
    assert.equal(single.migrated, 2);
    const double = migratePlugins(`"plugins":  # ours\n  - "${OLD.ce}"\nbrain: true\n`);
    assert.equal(double.text, '"plugins": []  # ours\nbrain: true\n');
    assert.deepEqual(parseAgentsConfig(double.text).plugins.map((entry) => entry.plugin), DEFAULTS.requiredPlugins);
    const flow = migratePlugins(`"plugins": ["${OLD.ce}"]\n`);
    assert.equal(flow.warnings.length, 1);
  });

  it("deletes a former context7 whose v2 entry is already listed", () => {
    const half = `plugins:\n  - "${C7}"\n  - "${OLD.c7}"\n  - o/r:x\n`;
    const result = migratePlugins(half);
    assert.equal(result.text, `plugins:\n  - "${C7}"\n  - o/r:x\n`);
    assert.equal(result.migrated, 1);
    assert.deepEqual(parseAgentsConfig(result.text).plugins.map((entry) => entry.plugin), [...DEFAULTS.requiredPlugins, "context7", "x"]);

    const later = migratePlugins(`plugins:\n  - "${OLD.c7}"\n  - ${C7}@main\n`);
    assert.equal(later.text, `plugins:\n  - ${C7}@main\n`);

    const twice = migratePlugins(`plugins:\n  - "${OLD.c7}"\n  - '${OLD.c7}'\n  - o/r:x\n`);
    assert.equal(twice.text, `plugins:\n  - "${C7}"\n  - o/r:x\n`);
    assert.equal(twice.migrated, 2);
  });

  it("drops the key for a list of only the former context7", () => {
    const result = migratePlugins(`model: x\nplugins:\n  - "${OLD.c7}"\n`);
    assert.equal(result.text, "model: x\n");
    assert.equal(result.migrated, 1);
    assert.deepEqual(parseAgentsConfig(result.text).plugins, defaultSettings().plugins);
  });

  it("handles a list at the end of a file with no trailing newline", () => {
    assert.equal(migratePlugins(`a: 1\nplugins:\n  - "${OLD.ce}"`).text, "a: 1\nplugins: []\n");
    assert.equal(migratePlugins(`a: 1\nplugins:\n  - "${OLD.ce}"\n  - "${OLD.c7}"`).text, "a: 1\n");
    assert.equal(migratePlugins(`a: 1\nplugins:\n  - "${OLD.c7}"\n  - o/r:x`).text, `a: 1\nplugins:\n  - "${C7}"\n  - o/r:x`);
  });

  it("stops the list at a document marker or a column-0 comment", () => {
    const docs = migratePlugins(`plugins:\n  - "${OLD.ce}"\n  - "${OLD.c7}"\n  - o/r:x\n---\nother: 1\n`);
    assert.equal(docs.text, `plugins:\n  - "${C7}"\n  - o/r:x\n---\nother: 1\n`);
    const end = migratePlugins(`plugins:\n- "${OLD.ce}"\n...\n`);
    assert.equal(end.text, "plugins: []\n...\n");
    const comment = migratePlugins(`plugins:\n  - "${OLD.ce}"\n  - "${OLD.c7}"\n# trailing note\nbrain: true\n`);
    assert.equal(comment.text, "# trailing note\nbrain: true\n");
  });

  it("gives no warning for a list it can't edit that holds no old ID", () => {
    for (const text of ["plugins:\n  - name: x\n    ref: y\n", "plugins:\n  - o/r:x\n    more\n"]) {
      assert.deepEqual(migratePlugins(text), { text, migrated: 0, warnings: [] }, text);
    }
  });

  it("never changes another top-level setting (checked with a YAML parser)", () => {
    const settings = (text: string) => {
      const docs = parseAllDocuments(text);
      if (docs.length === 0) return [{}];
      if (docs.some((doc) => doc.errors.length > 0)) return null;
      return docs.map((doc) => {
        const { plugins: _plugins, ...rest } = (doc.toJS() ?? {}) as Record<string, unknown>;
        return rest;
      });
    };
    let checked = 0;
    for (const before of fixtures) {
      const expected = settings(before);
      if (expected === null) continue; // not valid YAML to begin with
      assert.deepEqual(settings(migrateConfigPlugins(before).text), expected, before);
      checked += 1;
    }
    assert.ok(checked >= 30, `checked ${checked} fixtures`);
  });
});

describe("planFiles and an existing config.yaml", () => {
  const v1 = [
    "# ours",
    "plugins:",
    '  - "@EveryInc/every-marketplace/compound-engineering"',
    '  - "@mattpocock/mattpocock/mattpocock-skills"',
    '  - "@MoxyWolfLLC/moxywolf-plugins/ponytail"',
    '  - "@anthropics/claude-plugins-official/context7"',
    "",
  ].join("\r\n");

  it("plans an update, writes it, then finds it unchanged", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", v1);
    const plan = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v2", writeAgentsToConfig: false }));
    const config = plan[".agents/config.yaml"];
    assert.equal(config.kind, "update");
    assert.equal(config.reason, "migrated 4 `plugins:` entries to v2");
    assert.equal(read(dir, ".agents/config.yaml"), v1, "planning wrote");

    applyFiles(dir, Object.values(plan));
    assert.equal(read(dir, ".agents/config.yaml"), "# ours\r\n");

    const again = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v2", writeAgentsToConfig: false }));
    assert.equal(again[".agents/config.yaml"].kind, "unchanged");
  });

  it("reports a config with nothing to migrate as unchanged, and never rewrites it", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", "setup: npm ci\n");
    const config = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v2", writeAgentsToConfig: true }))[".agents/config.yaml"];
    assert.equal(config.kind, "unchanged");
    assert.equal(config.content, undefined);
  });

  it("keeps a BOM in the written file", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", `\uFEFFmodel: x\r\nplugins:\r\n  - "@EveryInc/every-marketplace/compound-engineering"\r\n`);
    const plan = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v2", writeAgentsToConfig: false }));
    assert.equal(plan[".agents/config.yaml"].kind, "update");
    applyFiles(dir, Object.values(plan));
    assert.equal(read(dir, ".agents/config.yaml"), "\uFEFFmodel: x\r\nplugins: []\r\n");
  });

  it("warns about an old ID the line reader can't find", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", '{ plugins: ["@x/y/z"] }\n');
    const config = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v2", writeAgentsToConfig: false }))[".agents/config.yaml"];
    assert.equal(config.kind, "unchanged");
    assert.equal(config.warnings?.length, 1);
    assert.match(config.warnings![0], /Edit it by hand/);

    write(dir, ".agents/config.yaml", "{ plugins: [o/r:x] }\n");
    const fine = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v2", writeAgentsToConfig: false }))[".agents/config.yaml"];
    assert.equal(fine.warnings, undefined);
  });

  it("carries warnings on the action", () => {
    const dir = tempRepo();
    write(dir, ".agents/config.yaml", 'plugins: ["@x/y/z"]\n');
    const config = byPath(planFiles({ repoDir: dir, agents: ["review"], ref: "v2", writeAgentsToConfig: false }))[".agents/config.yaml"];
    assert.equal(config.kind, "unchanged");
    assert.equal(config.warnings?.length, 1);
  });
});
