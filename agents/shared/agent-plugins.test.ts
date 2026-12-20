// Run: npx tsx --test agents/shared/agent-plugins.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkPromptAdditions,
  INSTALLED_EXTRAS,
  parsePromptIds,
  selectInstall,
  type PromptAdditionsContext,
} from "./agent-plugins";
import { mergePlugins, REQUIRED_PLUGINS, type PluginEntry, type PromptAdditions } from "./agents-config";
import { PROMPT_IDS, type PromptId } from "./prompts";

const entry = (text: string): PluginEntry => {
  const [repo, rest] = text.split(":");
  const [plugin, ref] = rest.split("@");
  return { repo, plugin, ref: ref ?? null };
};
const names = (entries: readonly PluginEntry[]) => entries.map((item) => item.plugin);
const DEFAULT = mergePlugins([]);
const additions = (plugins: string[] = [], skills: string[] = []): PromptAdditions => ({
  plugins: plugins.map(entry),
  skills: skills.map((text) => {
    const [plugin, skill] = text.split(":");
    return { plugin, skill };
  }),
});

describe("selectInstall", () => {
  const expected: Record<PromptId, { plugins: string[]; agentSkills: string[] }> = {
    plan: { plugins: ["compound-engineering"], agentSkills: ["find-docs"] },
    implement: { plugins: ["compound-engineering", "mattpocock-skills", "ponytail"], agentSkills: ["find-docs"] },
    "implement-pr": { plugins: ["compound-engineering", "ponytail"], agentSkills: ["find-docs"] },
    "bug-fix": { plugins: ["compound-engineering", "mattpocock-skills", "ponytail"], agentSkills: ["find-docs"] },
    review: { plugins: ["compound-engineering", "ponytail"], agentSkills: ["find-docs"] },
    verify: { plugins: [], agentSkills: [] },
    "update-branch": { plugins: [], agentSkills: [] },
    "feature-map": { plugins: [], agentSkills: ["build-feature-map"] },
    "triage-format": { plugins: [], agentSkills: ["build-ticket"] },
    "triage-dedupe": { plugins: [], agentSkills: [] },
  };
  for (const id of PROMPT_IDS) {
    it(`installs only what ${id} declares, by default`, () => {
      const install = selectInstall(DEFAULT, [id], {});
      assert.deepEqual(names(install.entries), expected[id].plugins);
      assert.deepEqual(install.agentSkills, expected[id].agentSkills);
    });
  }

  it("gives ponytail's hook to the code-writing agents only, plus review for its skill", () => {
    const withPonytail = PROMPT_IDS.filter((id) => names(selectInstall(DEFAULT, [id], {}).entries).includes("ponytail"));
    assert.deepEqual(withPonytail.sort(), ["bug-fix", "implement", "implement-pr", "review"]);
    assert.deepEqual(INSTALLED_EXTRAS.plan.plugins, []);
  });

  it("gives every agent the pinned copy of a skill the repo committed its own copy of", () => {
    assert.deepEqual(selectInstall(DEFAULT, ["verify"], {}, ["find-docs"]).agentSkills, ["find-docs"]);
    assert.deepEqual(selectInstall(DEFAULT, ["plan"], {}, ["build-ticket", "find-docs"]).agentSkills, ["build-ticket", "find-docs"]);
  });

  it("installs the union for triage's two prompts", () => {
    assert.deepEqual(selectInstall(DEFAULT, ["triage-format", "triage-dedupe"], {}).agentSkills, ["build-ticket"]);
  });

  it("keeps every global extra for every agent, and a global replacement of a required plugin where needed", () => {
    const global = mergePlugins([entry("me/fork:compound-engineering@v2"), entry("o/extra:context7")]);
    assert.deepEqual(selectInstall(global, ["verify"], {}).entries, [entry("o/extra:context7")]);
    assert.deepEqual(selectInstall(global, ["plan"], {}).entries, [entry("me/fork:compound-engineering@v2"), entry("o/extra:context7")]);
  });

  it("adds a prompt's plugins for that agent only, replacing a same-name entry in place", () => {
    const added = { plan: additions(["me/fork:compound-engineering@v3", "o/x:extra"]) };
    assert.deepEqual(selectInstall(DEFAULT, ["plan"], added).entries, [entry("me/fork:compound-engineering@v3"), entry("o/x:extra")]);
    assert.deepEqual(selectInstall(DEFAULT, ["review"], added).entries, [REQUIRED_PLUGINS[0], REQUIRED_PLUGINS[2]]);
  });

  it("installs a central plugin a declared skill uses, and agent-skills skills it names", () => {
    const install = selectInstall(DEFAULT, ["plan"], { plan: additions([], ["mattpocock-skills:tdd", "agent-skills:build-ticket"]) });
    assert.deepEqual(names(install.entries), ["compound-engineering", "mattpocock-skills"]);
    assert.deepEqual(install.agentSkills, ["find-docs", "build-ticket"]);
  });

  it("keeps central plugins for a replaced prompt", () => {
    assert.deepEqual(names(selectInstall(DEFAULT, ["implement-pr"], { "implement-pr": additions() }).entries), ["compound-engineering", "ponytail"]);
  });

  it("fails when triage's two prompts add one plugin name from different sources", () => {
    assert.throws(
      () => selectInstall(DEFAULT, ["triage-format", "triage-dedupe"], {
        "triage-format": additions(["o/a:x"]),
        "triage-dedupe": additions(["o/b:x"]),
      }),
      /triage-format\/config\.yaml and .*triage-dedupe\/config\.yaml .* plugin x from different sources/,
    );
    assert.doesNotThrow(() => selectInstall(DEFAULT, ["triage-format", "triage-dedupe"], {
      "triage-format": additions(["o/a:x"]),
      "triage-dedupe": additions(["o/a:x"]),
    }));
  });
});

describe("parsePromptIds", () => {
  it("reads one id or a comma-separated list", () => {
    assert.deepEqual(parsePromptIds("plan"), ["plan"]);
    assert.deepEqual(parsePromptIds("triage-format,triage-dedupe"), ["triage-format", "triage-dedupe"]);
  });
  it("rejects an unknown, empty or repeated id", () => {
    assert.throws(() => parsePromptIds("nope"), /`nope` is not a prompt id/);
    assert.throws(() => parsePromptIds(undefined), /`` is not a prompt id/);
    assert.throws(() => parsePromptIds("plan,plan"), /`plan` is listed twice/);
  });
});

describe("checkPromptAdditions", () => {
  const context: PromptAdditionsContext = { plugins: DEFAULT, brain: true, repoSkills: ["deploy"], hasPromptFile: true };

  it("accepts skills from the resolved plugins, its own plugins and the generated plugins", () => {
    const valid = additions(["o/x:extra"], [
      "mattpocock-skills:tdd", "extra:s", "agent-skills:find-docs", "agent-skills:brain-page", "repo-skills:deploy",
    ]);
    assert.deepEqual(checkPromptAdditions("plan", valid, context), []);
  });

  it("needs a prompt.md or append.md beside it", () => {
    assert.match(checkPromptAdditions("plan", additions(), { ...context, hasPromptFile: false }).join(),
      /\.agents\/prompts\/plan\/config\.yaml: needs a prompt\.md or append\.md/);
  });

  it("names the file and entry for a skill whose plugin isn't installed for the agent", () => {
    const problems = checkPromptAdditions("review", additions([], ["ce-work:x", "agent-skills:nope", "repo-skills:missing"]), { ...context, brain: false });
    assert.match(problems[0], /\.agents\/prompts\/review\/config\.yaml: `skills\[0\]` `ce-work:x`: plugin ce-work is not installed for review/);
    assert.match(problems[1], /`skills\[1\]` `agent-skills:nope`: agent-skills has no skill nope/);
    assert.match(problems[2], /`skills\[2\]` `repo-skills:missing`: the repo has no skill missing/);
    assert.match(checkPromptAdditions("plan", additions([], ["agent-skills:brain-page"]), { ...context, brain: false }).join(), /brain skills need `brain: true`/);
  });
});
