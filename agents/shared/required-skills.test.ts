// Run: npx tsx --test agents/shared/required-skills.test.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { selectInstall } from "./agent-plugins";
import { AGENTS_CONFIG_FILE, mergePlugins } from "./agents-config";
import { checkRequiredSkills } from "./check-required-skills";
import { PLUGIN_MANIFEST_FILE, type InstalledPlugin, type PluginManifest } from "./plugin-manifest";
import { PROMPT_IDS, centralPromptPath, overrideFileName, type PromptId } from "./prompts";
import {
  REQUIRED_SKILLS,
  SKILL_UNAVAILABLE_FILE,
  assertSkillsLoaded,
  clearSkillUnavailable,
  promptSkills,
  qualifiedName,
  requiredSkillsBlock,
  type RequiredSkill,
} from "./required-skills";

const tempDir = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

const plugin = (name: string, skills: string[]): InstalledPlugin => ({
  name,
  dir: `/opt/agent-plugins/${name}`,
  skillDirs: skills.length ? [`/opt/agent-plugins/${name}/skills`] : [],
  skills,
  repo: name === "agent-skills" ? null : `o/${name}`,
  ref: null,
  commit: null,
});

const manifest = (...plugins: InstalledPlugin[]): PluginManifest => ({ version: 1, plugins });

/** The plugins a default install provides, with the skills the prompts use. */
const DEFAULT_INSTALL = [
  plugin("compound-engineering", ["ce-plan", "ce-work", "ce-code-review", "ce-debug"]),
  plugin("mattpocock-skills", ["pr", "tdd"]),
  plugin("ponytail", ["ponytail-review"]),
  plugin("context7", []),
  plugin("agent-skills", ["build-ticket", "build-feature-map"]),
];

const without = (name: string) => DEFAULT_INSTALL.filter((entry) => entry.name !== name);

const configDir = (files: Record<string, string> = {}): string => {
  const dir = tempDir("required-skills-config-");
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  return dir;
};

const check = (
  id: PromptId,
  plugins: InstalledPlugin[],
  options: { harness?: "claude" | "opencode"; configDir?: string; added?: RequiredSkill[] } = {},
) =>
  checkRequiredSkills({ id, harness: options.harness ?? "claude", manifest: manifest(...plugins), configDir: options.configDir, added: options.added });

const problemsOf = (result: ReturnType<typeof check>): readonly string[] =>
  result.status === "failed" ? result.problems : [];

describe("checkRequiredSkills", () => {
  it("passes plan when compound-engineering is installed", () => {
    assert.deepEqual(check("plan", DEFAULT_INSTALL), { status: "ok", checked: ["compound-engineering:ce-plan"] });
  });

  it("passes every prompt on a default install, on both harnesses", () => {
    for (const harness of ["claude", "opencode"] as const) {
      for (const id of PROMPT_IDS) assert.equal(check(id, DEFAULT_INSTALL, { harness }).status, "ok", `${id} on ${harness}`);
    }
  });

  it("fails plan naming compound-engineering:ce-plan when compound-engineering is missing", () => {
    const result = check("plan", without("compound-engineering"));
    assert.equal(result.status, "failed");
    assert.match(problemsOf(result).join("\n"), /compound-engineering:ce-plan: plugin compound-engineering is not installed/);
  });

  it("fails review naming ponytail:ponytail-review when ponytail is missing", () => {
    const problems = problemsOf(check("review", without("ponytail")));
    assert.deepEqual(problems.length, 1);
    assert.match(problems[0], /ponytail:ponytail-review: plugin ponytail is not installed/);
  });

  it("fails naming the skill when its plugin is installed without it", () => {
    const problems = problemsOf(check("implement", [...without("mattpocock-skills"), plugin("mattpocock-skills", ["tdd"])]));
    assert.match(problems.join("\n"), /mattpocock-skills:pr: plugin mattpocock-skills is installed but has no skill pr/);
  });

  it("names every missing skill, not just the first", () => {
    const problems = problemsOf(check("bug-fix", without("compound-engineering").filter((entry) => entry.name !== "mattpocock-skills")));
    assert.equal(problems.length, 2);
    assert.match(problems[0], /compound-engineering:ce-debug/);
    assert.match(problems[1], /mattpocock-skills:pr/);
  });

  it("on claude, matches plugin:skill, so another plugin with the same bare name is fine", () => {
    assert.equal(check("plan", [...DEFAULT_INSTALL, plugin("other", ["ce-plan"])]).status, "ok");
  });

  it("on claude, does not accept the bare name from another plugin", () => {
    const result = check("plan", [...without("compound-engineering"), plugin("other", ["ce-plan"])]);
    assert.match(problemsOf(result).join("\n"), /compound-engineering:ce-plan: plugin compound-engineering is not installed/);
  });

  it("on opencode, names the bare skill in what it checked", () => {
    assert.deepEqual(check("review", DEFAULT_INSTALL, { harness: "opencode" }), {
      status: "ok",
      checked: ["ce-code-review", "ponytail-review"],
    });
  });

  it("on opencode, two plugins with a code-review skill do not fail review, which requires ce-code-review", () => {
    const plugins = [...DEFAULT_INSTALL, plugin("a", ["code-review"]), plugin("b", ["code-review"])];
    assert.equal(check("review", plugins, { harness: "opencode" }).status, "ok");
  });

  it("on opencode, fails when a required bare name is provided by two plugins", () => {
    const problems = problemsOf(check("plan", [...DEFAULT_INSTALL, plugin("other", ["ce-plan"])], { harness: "opencode" }));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /compound-engineering:ce-plan: opencode loads skills by bare name, and 2 installed plugins provide `ce-plan` \(compound-engineering, other\)/);
  });

  it("on opencode, tells the consumer to rename a repo skill that shares a required bare name", () => {
    const problems = problemsOf(check("plan", [...DEFAULT_INSTALL, plugin("repo-skills", ["ce-plan"])], { harness: "opencode" }));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /provide `ce-plan` \(compound-engineering, repo-skills\); rename the repo's own `ce-plan` skill \(in \.claude\/skills, \.agents\/skills, \.opencode\/skills\) on the default branch/);
  });

  it("is skipped when a consumer prompt.md replaces the prompt, even with compound-engineering missing", () => {
    const dir = configDir({ [overrideFileName("plan", "prompt.md")]: "Plan {{ISSUE_CONTEXT}}.\n" });
    const result = check("plan", without("compound-engineering"), { configDir: dir });
    assert.equal(result.status, "skipped");
    assert.match(result.status === "skipped" ? result.reason : "", /\.agents\/prompts\/plan\/prompt\.md/);
  });

  it("still runs with only an append.md", () => {
    const dir = configDir({ [overrideFileName("plan", "append.md")]: "Be brief.\n" });
    assert.equal(check("plan", without("compound-engineering"), { configDir: dir }).status, "failed");
  });

  it("is not skipped by another id's prompt.md", () => {
    const dir = configDir({ [overrideFileName("review", "prompt.md")]: "Review.\n" });
    assert.equal(check("plan", without("compound-engineering"), { configDir: dir }).status, "failed");
  });

  it("passes a prompt that requires no skills with no plugins at all", () => {
    assert.deepEqual(check("verify", []), { status: "ok", checked: [] });
  });

  it("checks the consumer's declared skills after the central ones", () => {
    const added = [{ plugin: "mattpocock-skills", skill: "tdd" }];
    assert.deepEqual(check("plan", DEFAULT_INSTALL, { added }), { status: "ok", checked: ["compound-engineering:ce-plan", "mattpocock-skills:tdd"] });
    assert.match(problemsOf(check("verify", [], { added })).join(), /mattpocock-skills:tdd: plugin mattpocock-skills is not installed/);
  });

  it("with a replacement prompt.md, checks only the declared skills", () => {
    const dir = configDir({ [overrideFileName("plan", "prompt.md")]: "Plan.\n" });
    const added = [{ plugin: "mattpocock-skills", skill: "tdd" }];
    assert.deepEqual(check("plan", without("compound-engineering"), { configDir: dir, added }), { status: "ok", checked: ["mattpocock-skills:tdd"] });
    assert.equal(check("plan", without("mattpocock-skills"), { configDir: dir, added }).status, "failed");
  });

  it("checks each prompt with only the plugins selectInstall() gives its agent, on both harnesses", () => {
    // The install keeps only the selected plugins; the check must still pass on that set.
    const installed = (id: PromptId) => {
      const { entries, agentSkills } = selectInstall(mergePlugins([]), [id], {});
      const fetched = DEFAULT_INSTALL.filter((entry) => entries.some((selected) => selected.plugin === entry.name));
      return agentSkills.length > 0 ? [...fetched, plugin("agent-skills", [...agentSkills])] : fetched;
    };
    for (const harness of ["claude", "opencode"] as const) {
      for (const id of PROMPT_IDS) assert.equal(check(id, installed(id), { harness }).status, "ok", `${id} on ${harness}`);
    }
  });
});

describe("promptSkills", () => {
  const tdd = { plugin: "mattpocock-skills", skill: "tdd" };
  it("is the central skills then the declared ones, without repeats", () => {
    assert.deepEqual(promptSkills("implement", { replaced: false, added: [tdd, { plugin: "mattpocock-skills", skill: "pr" }] }),
      [...REQUIRED_SKILLS.implement, tdd]);
  });
  it("drops the central skills for a replaced prompt", () => {
    assert.deepEqual(promptSkills("implement", { replaced: true, added: [tdd] }), [tdd]);
    assert.deepEqual(promptSkills("implement", { replaced: true, added: [] }), []);
  });
});

describe("check-required-skills CLI", () => {
  const cli = path.join(import.meta.dirname, "check-required-skills.ts");
  const tsx = path.join(import.meta.dirname, "../../node_modules/.bin/tsx");
  const pluginsDir = (plugins: InstalledPlugin[]) => {
    const dir = tempDir("required-skills-plugins-");
    fs.writeFileSync(path.join(dir, PLUGIN_MANIFEST_FILE), JSON.stringify(manifest(...plugins)));
    return dir;
  };
  const runCli = (args: string[], env: Record<string, string>) => {
    const out = tempDir("required-skills-out-");
    const { AGENTS_CONFIG_DIR: _drop, ...base } = process.env;
    const result = spawnSync(tsx, [cli, ...args], { env: { ...base, OUTPUT_DIR: out, ...env }, encoding: "utf8" });
    const reasonFile = path.join(out, "failure_reason.txt");
    return { ...result, reason: fs.existsSync(reasonFile) ? fs.readFileSync(reasonFile, "utf8") : "" };
  };

  it("exits 0 when the prompt's skills are installed", () => {
    const result = runCli(["plan", "claude"], { AGENT_PLUGINS_DIR: pluginsDir(DEFAULT_INSTALL) });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /compound-engineering:ce-plan/);
  });

  it("exits non-zero naming each missing skill and its plugin, in failure_reason.txt too", () => {
    const result = runCli(["review", "claude"], { AGENT_PLUGINS_DIR: pluginsDir(without("ponytail")) });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ponytail:ponytail-review: plugin ponytail is not installed/);
    assert.match(result.reason, /ponytail:ponytail-review: plugin ponytail is not installed/);
  });

  it("reads the harness from the resolved config when no harness arg is given", () => {
    const dir = configDir({
      [AGENTS_CONFIG_FILE]: JSON.stringify({
        setup: null,
        harness: "opencode",
        model: "anthropic/claude-opus-4-8",
        plugins: [],
        brain: false,
        provider: null,
        baseBranch: "main",
        codingStandardsFile: null,
      }),
    });
    const result = runCli(["plan"], {
      AGENTS_CONFIG_DIR: dir,
      AGENT_PLUGINS_DIR: pluginsDir([...DEFAULT_INSTALL, plugin("other", ["ce-plan"])]),
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /opencode loads skills by bare name/);
  });

  it("checks every comma-separated prompt with the consumer's declared skills from the resolved config", () => {
    const dir = configDir({
      [AGENTS_CONFIG_FILE]: JSON.stringify({
        setup: null, harness: "claude", model: "m", plugins: [], brain: false, provider: null, baseBranch: "main",
        codingStandardsFile: null, prompts: { "triage-dedupe": { plugins: [], skills: [{ plugin: "mattpocock-skills", skill: "tdd" }] } },
      }),
    });
    const ok = runCli(["triage-format,triage-dedupe", "claude"], { AGENTS_CONFIG_DIR: dir, AGENT_PLUGINS_DIR: pluginsDir(DEFAULT_INSTALL) });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /triage-format prompt's required skills are installed .*agent-skills:build-ticket/);
    assert.match(ok.stdout, /triage-dedupe prompt's required skills are installed .*mattpocock-skills:tdd/);
    const failed = runCli(["triage-format,triage-dedupe", "claude"], { AGENTS_CONFIG_DIR: dir, AGENT_PLUGINS_DIR: pluginsDir(without("mattpocock-skills")) });
    assert.equal(failed.status, 1);
    assert.match(failed.reason, /triage-dedupe prompt needs skills .*\n.*mattpocock-skills:tdd: plugin mattpocock-skills is not installed/);
  });

  it("skips when AGENTS_CONFIG_DIR holds a replacement prompt.md for the id", () => {
    const dir = configDir({ [overrideFileName("plan", "prompt.md")]: "Plan {{ISSUE_CONTEXT}}.\n" });
    const result = runCli(["plan", "claude"], { AGENTS_CONFIG_DIR: dir, AGENT_PLUGINS_DIR: pluginsDir([]) });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /skipped/);
  });

  it("fails on an unknown prompt id, a bad harness or a missing manifest", () => {
    const plugins = pluginsDir(DEFAULT_INSTALL);
    assert.match(runCli(["nope"], { AGENT_PLUGINS_DIR: plugins }).stderr, /usage: check-required-skills\.ts/);
    assert.match(runCli(["plan", "codex"], { AGENT_PLUGINS_DIR: plugins }).stderr, /harness `codex` must be one of/);
    const missing = runCli(["plan", "claude"], { AGENT_PLUGINS_DIR: tempDir("no-manifest-") });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /plugin manifest .* is missing/);
  });
});

describe("requiredSkillsBlock", () => {
  it("names plugin:skill on claude and the bare name on opencode, with the concrete report path", () => {
    const claude = requiredSkillsBlock(REQUIRED_SKILLS["review"], "claude", "/out/skill-unavailable.txt") ?? "";
    assert.match(claude, /^## Required skills\n/);
    assert.match(claude, /- `compound-engineering:ce-code-review`\n- `ponytail:ponytail-review`\n/);
    assert.match(claude, /Write `\/out\/skill-unavailable\.txt` with the name of each skill that did not load/);
    assert.match(claude, /then stop/);
    assert.match(claude, /These are the exact names to load on this runner: do not try other spellings of them or substitute other skills\./);
    const opencode = requiredSkillsBlock(REQUIRED_SKILLS["review"], "opencode", "/out/skill-unavailable.txt") ?? "";
    assert.match(opencode, /- `ce-code-review`\n- `ponytail-review`\n/);
    assert.doesNotMatch(opencode, /compound-engineering:/);
  });

  it("is null for a prompt that requires no skills", () => {
    for (const id of ["verify", "update-branch", "triage-dedupe"] as const) assert.equal(requiredSkillsBlock(REQUIRED_SKILLS[id], "claude"), null);
  });
});

describe("clearSkillUnavailable", () => {
  it("removes a report left by an earlier run, so it cannot fail this one", () => {
    const file = path.join(tempDir("skills-stale-"), SKILL_UNAVAILABLE_FILE);
    fs.writeFileSync(file, "ce-plan: Unknown skill\n");
    clearSkillUnavailable(file);
    assert.equal(fs.existsSync(file), false);
    assert.doesNotThrow(() => assertSkillsLoaded(file));
  });

  it("does nothing when there is no report", () => {
    assert.doesNotThrow(() => clearSkillUnavailable(path.join(tempDir("skills-none-"), SKILL_UNAVAILABLE_FILE)));
  });
});

describe("assertSkillsLoaded", () => {
  it("does nothing when the agent wrote no report", () => {
    assert.doesNotThrow(() => assertSkillsLoaded(path.join(tempDir("skills-ok-"), SKILL_UNAVAILABLE_FILE)));
  });

  it("throws quoting the agent's report", () => {
    const file = path.join(tempDir("skills-bad-"), SKILL_UNAVAILABLE_FILE);
    fs.writeFileSync(file, "  mattpocock-skills:pr: Unknown skill\n");
    assert.throws(() => assertSkillsLoaded(file), /required skill did not load: mattpocock-skills:pr: Unknown skill$/);
  });

  it("still throws for an empty report", () => {
    const file = path.join(tempDir("skills-empty-"), SKILL_UNAVAILABLE_FILE);
    fs.writeFileSync(file, "");
    assert.throws(() => assertSkillsLoaded(file), /required skill did not load: \(the file is empty\)/);
  });

  it("reads OUTPUT_DIR by default", () => {
    const previous = process.env.OUTPUT_DIR;
    const out = tempDir("skills-out-");
    process.env.OUTPUT_DIR = out;
    try {
      fs.writeFileSync(path.join(out, SKILL_UNAVAILABLE_FILE), "ce-plan");
      assert.throws(() => assertSkillsLoaded(), /ce-plan/);
    } finally {
      if (previous === undefined) delete process.env.OUTPUT_DIR;
      else process.env.OUTPUT_DIR = previous;
    }
  });
});

// The table must match the skills the central prompts tell the agent to load, the way
// prompt-args.test.ts checks placeholders against the scripts.
describe("REQUIRED_SKILLS matches the central prompts", () => {
  const promptText = (id: PromptId) => fs.readFileSync(centralPromptPath(id), "utf8");

  /**
   * The `plugin:skill` names a prompt tells the agent to load: a backticked qualified name followed
   * by the word "skill" (the two-form wording prompts.test.ts enforces). Other backticked
   * `a:b` text, such as the `agent:implement` label, is not a skill.
   */
  const qualifiedIn = (text: string): string[] =>
    [...text.replace(/\s+/g, " ").matchAll(/`([A-Za-z0-9_-]+):([A-Za-z0-9._-]+)` skill/g)].map((match) => `${match[1]}:${match[2]}`);

  const namedSkills = (id: PromptId): string[] => [...new Set(qualifiedIn(promptText(id)))].sort();

  for (const id of PROMPT_IDS) {
    it(`${id}: the table lists exactly the skills its prompt names`, () => {
      assert.deepEqual([...REQUIRED_SKILLS[id].map(qualifiedName)].sort(), namedSkills(id));
    });
  }

  it("found the skills the prompts name", () => {
    assert.ok(PROMPT_IDS.flatMap(namedSkills).length >= 9);
  });
});

// The agents that call sandcastle.run directly (no runWithExtraction) must check for
// skill-unavailable.txt straight after the run, before the commit checks that would otherwise
// fail with "no commits" and hide the agent's reason. The scripts run on import, so this reads
// their source, like prompt-args.test.ts.
describe("agents that call sandcastle.run directly", () => {
  const agentsDir = path.join(import.meta.dirname, "..");
  const scripts = fs
    .readdirSync(agentsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "shared")
    .flatMap((entry) =>
      fs
        .readdirSync(path.join(agentsDir, entry.name))
        .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
        .map((file) => path.join(agentsDir, entry.name, file)),
    )
    .filter((file) => fs.readFileSync(file, "utf8").includes("sandcastle.run("));

  it("are implement, bug-fix and feature-map", () => {
    assert.deepEqual(scripts.map((file) => path.relative(agentsDir, file)).sort(), [
      "bug-fix/bug-fix.ts",
      "feature-map/feature-map.ts",
      "implement/implement.ts",
    ]);
  });

  for (const script of scripts) {
    it(`${path.relative(agentsDir, script)} calls assertSkillsLoaded() as the first statement after each sandcastle.run`, () => {
      const source = fs.readFileSync(script, "utf8");
      for (const match of source.matchAll(/sandcastle\.run\(/g)) {
        let depth = 0;
        let end = match.index + match[0].length - 1;
        for (; end < source.length; end++) {
          if (source[end] === "(") depth++;
          if (source[end] === ")" && --depth === 0) break;
        }
        const next = source
          .slice(end + 1)
          .split("\n")
          .slice(1)
          .map((line) => line.trim())
          .find((line) => line !== "" && !line.startsWith("//"));
        assert.equal(next, "assertSkillsLoaded();");
      }
    });

    it(`${path.relative(agentsDir, script)} calls clearSkillUnavailable() as the statement right before each sandcastle.run`, () => {
      const lines = fs.readFileSync(script, "utf8").split("\n");
      lines.forEach((line, index) => {
        if (!line.includes("sandcastle.run(")) return;
        const previous = lines
          .slice(0, index)
          .reverse()
          .map((text) => text.trim())
          .find((text) => text !== "" && !text.startsWith("//"));
        assert.equal(previous, "clearSkillUnavailable();");
      });
    });
  }
});
