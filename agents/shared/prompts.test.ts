// Run: npx tsx --test agents/shared/prompts.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import {
  APPEND_HEADING,
  PROMPT_IDS,
  centralPromptPath,
  overrideFileName,
  placeholdersIn,
  resolvePrompt,
} from "./prompts";
import { AGENTS_CONFIG_FILE } from "./agents-config";
import { REPO_SKILLS_FILE, REPO_SKILLS_HEADING, repoSkillsBlock } from "./repo-skills";
import {
  REQUIRED_SKILLS,
  REQUIRED_SKILLS_HEADING,
  qualifiedName,
  requiredSkillsBlock,
  skillUnavailablePath,
} from "./required-skills";

const configDir = (files: Record<string, string> = {}): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prompts-config-"));
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
};

const read = (file: string) => fs.readFileSync(file, "utf8");
const central = (id: (typeof PROMPT_IDS)[number]) => read(centralPromptPath(id));
/** The central prompt as resolvePrompt() gives it with no overrides: its "Required skills" block after it. */
const centralWithBlock = (id: (typeof PROMPT_IDS)[number], harness: "claude" | "opencode" = "claude") => {
  const block = requiredSkillsBlock(REQUIRED_SKILLS[id], harness);
  return block === null ? central(id) : `${central(id).trimEnd()}\n\n${block}`;
};

describe("placeholdersIn", () => {
  it("finds placeholders the way sandcastle does, spaces and all", () => {
    assert.deepEqual(
      [...placeholdersIn("a {{ONE}} b {{ two_2 }} c {{ONE}}")].sort(),
      ["ONE", "two_2"],
    );
  });
});

describe("centralPromptPath", () => {
  it("points every id at a prompt file that exists", () => {
    for (const id of PROMPT_IDS) assert.ok(fs.existsSync(centralPromptPath(id)), id);
  });
});

describe("resolvePrompt", () => {
  it("uses the central prompt when no config dir is set", () => {
    const file = resolvePrompt("implement", { required: ["ISSUE_CONTEXT_PATH"], configDir: undefined, harness: "claude" });
    assert.equal(read(file), centralWithBlock("implement"));
  });

  it("uses the central prompt when the config dir has no overrides", () => {
    const file = resolvePrompt("implement", { required: ["ISSUE_CONTEXT_PATH"], configDir: configDir(), harness: "claude" });
    assert.equal(read(file), centralWithBlock("implement"));
  });

  it("adds append.md after the central prompt under the heading", () => {
    const dir = configDir({ [overrideFileName("implement", "append.md")]: "Use pnpm, not npm.\n" });
    const text = read(resolvePrompt("implement", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir, harness: "claude" }));
    assert.ok(text.startsWith(central("implement").trimEnd()));
    assert.ok(text.includes(`${APPEND_HEADING}\n\nUse pnpm, not npm.\n`));
  });

  it("replaces the central prompt with prompt.md", () => {
    const replacement = "Review {{DIFF_PATH}} for {{LINKED_ISSUE}}.\n";
    const dir = configDir({ [overrideFileName("review", "prompt.md")]: replacement });
    const text = read(
      resolvePrompt("review", { required: ["DIFF_PATH", "LINKED_ISSUE"], configDir: dir }),
    );
    assert.equal(text, replacement);
  });

  it("puts append.md after a replacement prompt", () => {
    const dir = configDir({
      [overrideFileName("review", "prompt.md")]: "Review {{DIFF_PATH}}.\n",
      [overrideFileName("review", "append.md")]: "Be terse.",
    });
    const text = read(resolvePrompt("review", { required: ["DIFF_PATH"], configDir: dir }));
    assert.equal(text, `Review {{DIFF_PATH}}.\n\n${APPEND_HEADING}\n\nBe terse.\n`);
  });

  it("counts a placeholder written with spaces as present", () => {
    const dir = configDir({ [overrideFileName("plan", "prompt.md")]: "{{ ISSUE_CONTEXT_PATH }}" });
    assert.doesNotThrow(() =>
      resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir }),
    );
  });

  it("fails naming every required placeholder a replacement leaves out", () => {
    const dir = configDir({ [overrideFileName("review", "prompt.md")]: "Review {{BRANCH}}.\n" });
    assert.throws(
      () =>
        resolvePrompt("review", {
          required: ["DIFF_PATH", "PR_COMMENTS_PATH", "LINKED_ISSUE"],
          configDir: dir,
        }),
      (error: Error) =>
        /\.agents\/prompts\/review\/prompt\.md/.test(error.message) &&
        /DIFF_PATH/.test(error.message) &&
        /PR_COMMENTS_PATH/.test(error.message) &&
        /LINKED_ISSUE/.test(error.message),
    );
  });

  it("does not let append.md supply a placeholder the replacement must carry", () => {
    const dir = configDir({
      [overrideFileName("plan", "prompt.md")]: "Plan.\n",
      [overrideFileName("plan", "append.md")]: "{{ISSUE_CONTEXT_PATH}}",
    });
    assert.throws(
      () => resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir }),
      /ISSUE_CONTEXT_PATH/,
    );
  });

  it("fails for a required placeholder the central prompt lacks", () => {
    assert.throws(
      () => resolvePrompt("plan", { required: ["NOT_A_PLACEHOLDER"], configDir: undefined }),
      /NOT_A_PLACEHOLDER/,
    );
  });

  it("fails naming a placeholder in prompt.md the agent does not supply", () => {
    const dir = configDir({
      [overrideFileName("triage-dedupe", "prompt.md")]: "{{ISSUE_BODY_PATH}} {{CANDIDATES}} {{EXISTING_LABELS}}",
    });
    assert.throws(
      () => resolvePrompt("triage-dedupe", { required: ["ISSUE_BODY_PATH", "CANDIDATES"], configDir: dir }),
      (error: Error) =>
        /\.agents\/prompts\/triage-dedupe\/prompt\.md/.test(error.message) &&
        /\{\{EXISTING_LABELS\}\}/.test(error.message),
    );
  });

  it("fails naming a placeholder in append.md the agent does not supply", () => {
    const dir = configDir({ [overrideFileName("plan", "append.md")]: "See {{DOCS_URL}}." });
    assert.throws(
      () => resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir }),
      (error: Error) =>
        /\.agents\/prompts\/plan\/append\.md/.test(error.message) &&
        /\{\{DOCS_URL\}\}/.test(error.message),
    );
  });

  it("allows the central prompt's placeholders and sandcastle's built-ins in overrides", () => {
    const dir = configDir({
      [overrideFileName("plan", "append.md")]: "{{ISSUE_CONTEXT_PATH}} {{SOURCE_BRANCH}} {{TARGET_BRANCH}}",
    });
    assert.doesNotThrow(() =>
      resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir }),
    );
  });

  it("rejects an unknown prompt id", () => {
    assert.throws(
      () => resolvePrompt("nope" as never, { required: [], configDir: undefined }),
      /Unknown prompt id/,
    );
  });

  it("ends the plan prompt with the Required skills block, after the append text", () => {
    const dir = configDir({ [overrideFileName("plan", "append.md")]: "Keep plans short.\n" });
    const text = read(resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir, harness: "claude" }));
    const block = requiredSkillsBlock(REQUIRED_SKILLS["plan"], "claude") ?? "";
    assert.ok(text.endsWith(`${APPEND_HEADING}\n\nKeep plans short.\n\n${block}`));
    assert.ok(text.indexOf(APPEND_HEADING) < text.indexOf(REQUIRED_SKILLS_HEADING));
  });

  it("names compound-engineering:ce-plan in the block on claude and ce-plan on opencode", () => {
    const claude = read(resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: undefined, harness: "claude" }));
    const opencode = read(resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: undefined, harness: "opencode" }));
    const blockOf = (text: string) => text.slice(text.indexOf(REQUIRED_SKILLS_HEADING));
    assert.match(blockOf(claude), /^- `compound-engineering:ce-plan`$/m);
    assert.match(blockOf(opencode), /^- `ce-plan`$/m);
    assert.doesNotMatch(blockOf(opencode), /compound-engineering:/);
    assert.equal(opencode, centralWithBlock("plan", "opencode"));
  });

  it("tells the agent to write skill-unavailable.txt in OUTPUT_DIR and stop", () => {
    const previous = process.env.OUTPUT_DIR;
    process.env.OUTPUT_DIR = "/runner/out";
    try {
      const text = read(resolvePrompt("review", { required: [], configDir: undefined, harness: "claude" }));
      assert.equal(skillUnavailablePath(), "/runner/out/skill-unavailable.txt");
      assert.ok(text.includes("Write `/runner/out/skill-unavailable.txt`"));
      assert.match(text, /then stop/);
    } finally {
      if (previous === undefined) delete process.env.OUTPUT_DIR;
      else process.env.OUTPUT_DIR = previous;
    }
  });

  it("gives a replaced prompt no block, with or without append.md", () => {
    const dir = configDir({
      [overrideFileName("plan", "prompt.md")]: "Plan {{ISSUE_CONTEXT_PATH}}.\n",
      [overrideFileName("plan", "append.md")]: "Be terse.",
    });
    const text = read(resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir, harness: "claude" }));
    assert.equal(text, `Plan {{ISSUE_CONTEXT_PATH}}.\n\n${APPEND_HEADING}\n\nBe terse.\n`);
  });

  const withAdditions = (files: Record<string, string>, prompts: unknown) => configDir({
    ...files,
    [AGENTS_CONFIG_FILE]: JSON.stringify({
      setup: null, harness: "claude", model: "m", plugins: [], brain: false, provider: null,
      baseBranch: "main", codingStandardsFile: null, prompts,
    }),
  });
  const tdd = { plugin: "mattpocock-skills", skill: "tdd" };

  it("adds the consumer's declared skills to the block after the central ones", () => {
    const dir = withAdditions({ [overrideFileName("plan", "append.md")]: "TDD.\n" }, { plan: { plugins: [], skills: [tdd] } });
    const text = read(resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir, harness: "claude" }));
    assert.ok(text.endsWith(requiredSkillsBlock([...REQUIRED_SKILLS.plan, tdd], "claude") ?? "-"));
    assert.match(text, /- `compound-engineering:ce-plan`\n- `mattpocock-skills:tdd`\n/);
  });

  it("gives a replaced prompt a block naming only its declared skills", () => {
    const dir = withAdditions({ [overrideFileName("plan", "prompt.md")]: "Plan {{ISSUE_CONTEXT_PATH}}.\n" }, { plan: { plugins: [], skills: [tdd] } });
    const text = read(resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir, harness: "opencode" }));
    assert.equal(text, `Plan {{ISSUE_CONTEXT_PATH}}.\n\n${requiredSkillsBlock([tdd], "opencode")}`);
  });

  it("does not give one prompt's declared skills to another", () => {
    const dir = withAdditions({ [overrideFileName("plan", "append.md")]: "x\n" }, { plan: { plugins: [], skills: [tdd] } });
    assert.equal(read(resolvePrompt("verify", { required: [], configDir: dir, harness: "claude" })), central("verify"));
  });

  it("adds no block to a prompt that requires no skills", () => {
    const text = read(resolvePrompt("verify", { required: [], configDir: undefined, harness: "claude" }));
    assert.equal(text, central("verify"));
  });

  it("writes each prompt to a new file outside OUTPUT_DIR", () => {
    const previous = process.env.OUTPUT_DIR;
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "prompts-out-"));
    process.env.OUTPUT_DIR = out;
    try {
      const a = resolvePrompt("implement", { required: [], configDir: undefined });
      const b = resolvePrompt("implement", { required: [], configDir: undefined });
      assert.notEqual(a, b);
      assert.ok(!a.startsWith(out) && !b.startsWith(out));
    } finally {
      if (previous === undefined) delete process.env.OUTPUT_DIR;
      else process.env.OUTPUT_DIR = previous;
    }
  });
});

describe("repository skills block", () => {
  const skillsFile = (...names: string[]) => ({
    [REPO_SKILLS_FILE]: JSON.stringify({
      version: 1,
      skills: names.map((name) => ({
        name,
        description: `Use ${name} when\n  the task needs it.`,
        source: `.claude/skills/${name}`,
        files: [{ path: "SKILL.md", executable: false, content: "" }],
      })),
    }),
  });

  it("names the repo's skills with repo-skills: on claude, before the Required skills block", () => {
    const text = read(resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: configDir(skillsFile("conventions", "deploy")), harness: "claude" }));
    assert.ok(text.indexOf(REPO_SKILLS_HEADING) > 0 && text.indexOf(REPO_SKILLS_HEADING) < text.indexOf(REQUIRED_SKILLS_HEADING));
    assert.match(text, /^- `repo-skills:conventions`: Use conventions when the task needs it\.$/m);
    assert.match(text, /^- `repo-skills:deploy`: /m);
    assert.match(text, /When one fits the task, or a step of it, load it with the Skill tool/);
    assert.ok(text.endsWith(requiredSkillsBlock(REQUIRED_SKILLS["plan"], "claude") ?? ""));
  });

  it("names them by bare name on opencode", () => {
    const text = read(resolvePrompt("verify", { required: [], configDir: configDir(skillsFile("conventions")), harness: "opencode" }));
    assert.equal(text, `${central("verify").trimEnd()}\n\n${repoSkillsBlock([{ name: "conventions", description: "Use conventions when the task needs it.", source: "", files: [] }], "opencode")}`);
    assert.match(text, /^- `conventions`: /m);
  });

  it("adds the block to a replacement prompt too, after append.md", () => {
    const dir = configDir({
      ...skillsFile("conventions"),
      [overrideFileName("plan", "prompt.md")]: "Plan {{ISSUE_CONTEXT_PATH}}.\n",
      [overrideFileName("plan", "append.md")]: "Be terse.",
    });
    const text = read(resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir, harness: "claude" }));
    assert.ok(text.startsWith(`Plan {{ISSUE_CONTEXT_PATH}}.\n\n${APPEND_HEADING}\n\nBe terse.\n\n${REPO_SKILLS_HEADING}`));
    assert.doesNotMatch(text, new RegExp(REQUIRED_SKILLS_HEADING));
  });

  it("breaks up {{ }} in a description, so sandcastle sees no placeholder", () => {
    const dir = configDir({
      [REPO_SKILLS_FILE]: JSON.stringify({
        version: 1,
        skills: [{ name: "vue", description: "Renders {{ message }} and {{{raw}}} templates.", source: ".claude/skills/vue", files: [{ path: "SKILL.md", executable: false, content: "" }] }],
      }),
    });
    const text = read(resolvePrompt("verify", { required: [], configDir: dir, harness: "claude" }));
    assert.equal(placeholdersIn(text).size, placeholdersIn(central("verify")).size);
    assert.match(text, /Renders \{ \{ message \} \} and \{ \{ \{raw\} \} \} templates/);
  });

  it("adds nothing when the repo has no skills", () => {
    assert.equal(read(resolvePrompt("verify", { required: [], configDir: configDir(), harness: "claude" })), central("verify"));
  });

  it("fails closed on a malformed repo-skills.json", () => {
    assert.throws(() => resolvePrompt("verify", { required: [], configDir: configDir({ [REPO_SKILLS_FILE]: "{" }), harness: "claude" }), /not valid JSON/);
  });
});

// Issue #30 renamed four large placeholders to `*_PATH` file-path forms. The old names keep
// resolving for one release so existing overrides don't break: an override still using one
// resolves (and the agent passes its inline value), a deprecation warning names the replacement,
// and a required new name is satisfied by its old alias in the override.
describe("deprecated placeholder aliases", () => {
  const withWarnings = (fn: () => void): string[] => {
    const warnings: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => void warnings.push(args.join(" "));
    try {
      fn();
    } finally {
      console.log = original;
    }
    return warnings.filter((line) => line.includes("::warning::"));
  };

  it("resolves an old-name override, satisfies the new required name, and warns", () => {
    const dir = configDir({
      [overrideFileName("review", "prompt.md")]: "Review {{DIFF_TO_MAIN}} for {{LINKED_ISSUE}}.\n",
    });
    let text = "";
    const warnings = withWarnings(() => {
      text = read(resolvePrompt("review", { required: ["DIFF_PATH", "LINKED_ISSUE"], configDir: dir }));
    });
    assert.match(text, /\{\{DIFF_TO_MAIN\}\}/);
    assert.equal(warnings.length, 1, warnings.join("\n"));
    assert.match(warnings[0], /DIFF_TO_MAIN/);
    assert.match(warnings[0], /DIFF_PATH/);
  });

  it("does not warn when an override uses the new name", () => {
    const dir = configDir({
      [overrideFileName("review", "prompt.md")]: "Review {{DIFF_PATH}} for {{LINKED_ISSUE}}.\n",
    });
    const warnings = withWarnings(() =>
      resolvePrompt("review", { required: ["DIFF_PATH", "LINKED_ISSUE"], configDir: dir }),
    );
    assert.deepEqual(warnings, []);
  });

  it("still fails when a required placeholder is in neither its new nor its old form", () => {
    assert.throws(
      () => resolvePrompt("review", { required: ["NOPE_PATH"], configDir: undefined }),
      /NOPE_PATH/,
    );
  });

  it("rejects an override using an old name that belongs to a different prompt", () => {
    const dir = configDir({
      [overrideFileName("plan", "prompt.md")]: "Plan {{ISSUE_CONTEXT_PATH}} with diff {{DIFF_TO_MAIN}}.\n",
    });
    assert.throws(
      () => resolvePrompt("plan", { required: ["ISSUE_CONTEXT_PATH"], configDir: dir }),
      (error: Error) =>
        /\.agents\/prompts\/plan\/prompt\.md/.test(error.message) &&
        /\{\{DIFF_TO_MAIN\}\}/.test(error.message),
    );
  });
});

// Claude Code names a plugin's skill `plugin:skill`; opencode names it by its bare frontmatter
// name. Every central prompt that names a plugin skill gives both, in one wording.
describe("plugin skill names in the central prompts", () => {
  const agentsDir = path.join(import.meta.dirname, "..");
  const prompts = fs
    .readdirSync(agentsDir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".md"))
    .map((file) => [file, read(path.join(agentsDir, file)).replace(/\s+/g, " ")] as const);

  it("finds the plugin skills the prompts name", () => {
    const named = prompts.flatMap(([, text]) => [...text.matchAll(/`[\w-]+:([\w-]+)` skill/g)]);
    assert.ok(named.length >= 8, `only ${named.length} plugin skill references found`);
  });

  for (const [file, text] of prompts) {
    for (const match of text.matchAll(/`([\w-]+):([\w-]+)` skill/g)) {
      it(`${file}: \`${match[1]}:${match[2]}\` also gives the bare name`, () => {
        const expected = `\`${match[1]}:${match[2]}\` skill (just \`${match[2]}\` if skills aren't prefixed by plugin)`;
        assert.ok(text.slice(match.index).startsWith(expected), `expected: ${expected}`);
      });
    }
  }
});

// The two-form wording, for every skill in REQUIRED_SKILLS, in the prompt that needs it.
describe("required skills in the central prompts", () => {
  for (const id of PROMPT_IDS) {
    for (const required of REQUIRED_SKILLS[id]) {
      it(`${id}: names \`${qualifiedName(required)}\` in the two-form wording`, () => {
        const expected = `\`${qualifiedName(required)}\` skill (just \`${required.skill}\` if skills aren't prefixed by plugin)`;
        assert.ok(central(id).replace(/\s+/g, " ").includes(expected), `expected: ${expected}`);
      });
    }
  }
});

// Code owns what happens when a skill won't load: the "Required skills" block resolvePrompt()
// adds tells the agent to stop and report. A prompt that says to carry on without the skill
// contradicts it, and so does one that points at a skill's files on disk instead of the Skill tool.
describe("no proceed-without-the-skill fallback in the central prompts", () => {
  /** Patterns that, next to a skill mention, tell the agent to go on without the skill. */
  const FALLBACK_PATTERNS = [
    /\bcarry on\b/i,
    /\b(?:proceed|continue|go on|work)(?:ing)? without\b/i,
    /\bwithout (?:the|this|that|a) skill\b/i,
    /\bfall(?:ing)? ?back\b/i,
    /\b(?:if|when|where) (?:the|this|that|a|any) (?:[\w`:-]+ )?skill (?:cannot|can't|could not|couldn't|fails|failed|is not|isn't|is unavailable|won't|will not|does not|doesn't)\b/i,
    /\binstead of (?:the|this|that) skill\b/i,
  ];
  /** A skill's files on disk, which the agent would read instead of loading the plugin skill. */
  const SKILL_PATH = /~\/\.claude\/skills|\.agents\/skills|SKILL\.md/;

  /**
   * The paragraphs (or list items) of `text` that mention a skill and either tell the agent to go
   * on without it or point at a skill path.
   */
  const fallbacksIn = (text: string): string[] =>
    text
      .split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+\.)\s)/)
      .map((chunk) => chunk.replace(/\s+/g, " ").trim())
      .filter((chunk) => /\bskills?\b/i.test(chunk))
      .filter((chunk) => SKILL_PATH.test(chunk) || FALLBACK_PATTERNS.some((pattern) => pattern.test(chunk)));

  for (const id of PROMPT_IDS) {
    it(`${id}: has no fallback next to a skill`, () => {
      assert.deepEqual(fallbacksIn(central(id)), []);
    });
  }

  it("fires on the old triage format wording and other fallbacks", () => {
    const broken = [
      "Run the **`build-ticket`** skill against the issue body above. If the skill cannot be\nloaded, judge the body against the template described below and carry on.",
      "Load the `compound-engineering:ce-plan` skill. If it is not available, proceed without it.",
      "Use the `pr` skill to write the body; fall back to a plain summary when it fails.",
      "It is installed at `~/.claude/skills/build-ticket/` — read its SKILL.md directly.",
      "- Load the `ce-work` skill.\n- If the skill won't load, write the code by hand.",
    ];
    for (const text of broken) assert.equal(fallbacksIn(text).length, 1, text);
  });

  it("does not fire on a fallback that has nothing to do with a skill", () => {
    const text = [
      "1. **A ticket file.** Tickets are written with the `build-ticket` skill.",
      "2. **Fallback: no criteria anywhere.** Derive the implicit criteria and carry on.",
    ].join("\n");
    assert.deepEqual(fallbacksIn(text), []);
  });
});
