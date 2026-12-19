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

const configDir = (files: Record<string, string> = {}): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prompts-config-"));
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
};

const read = (file: string) => fs.readFileSync(file, "utf8");
const central = (id: (typeof PROMPT_IDS)[number]) => read(centralPromptPath(id));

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
    const file = resolvePrompt("implement", { required: ["ISSUE_CONTEXT"], configDir: undefined });
    assert.equal(read(file), central("implement"));
  });

  it("uses the central prompt when the config dir has no overrides", () => {
    const file = resolvePrompt("implement", { required: ["ISSUE_CONTEXT"], configDir: configDir() });
    assert.equal(read(file), central("implement"));
  });

  it("adds append.md after the central prompt under the heading", () => {
    const dir = configDir({ [overrideFileName("implement", "append.md")]: "Use pnpm, not npm.\n" });
    const text = read(resolvePrompt("implement", { required: ["ISSUE_CONTEXT"], configDir: dir }));
    assert.ok(text.startsWith(central("implement").trimEnd()));
    assert.ok(text.endsWith(`${APPEND_HEADING}\n\nUse pnpm, not npm.\n`));
  });

  it("replaces the central prompt with prompt.md", () => {
    const replacement = "Review {{DIFF_TO_MAIN}} for {{LINKED_ISSUE}}.\n";
    const dir = configDir({ [overrideFileName("review", "prompt.md")]: replacement });
    const text = read(
      resolvePrompt("review", { required: ["DIFF_TO_MAIN", "LINKED_ISSUE"], configDir: dir }),
    );
    assert.equal(text, replacement);
  });

  it("puts append.md after a replacement prompt", () => {
    const dir = configDir({
      [overrideFileName("review", "prompt.md")]: "Review {{DIFF_TO_MAIN}}.\n",
      [overrideFileName("review", "append.md")]: "Be terse.",
    });
    const text = read(resolvePrompt("review", { required: ["DIFF_TO_MAIN"], configDir: dir }));
    assert.equal(text, `Review {{DIFF_TO_MAIN}}.\n\n${APPEND_HEADING}\n\nBe terse.\n`);
  });

  it("counts a placeholder written with spaces as present", () => {
    const dir = configDir({ [overrideFileName("explore", "prompt.md")]: "{{ ISSUE_CONTEXT }}" });
    assert.doesNotThrow(() =>
      resolvePrompt("explore", { required: ["ISSUE_CONTEXT"], configDir: dir }),
    );
  });

  it("fails naming every required placeholder a replacement leaves out", () => {
    const dir = configDir({ [overrideFileName("review", "prompt.md")]: "Review {{BRANCH}}.\n" });
    assert.throws(
      () =>
        resolvePrompt("review", {
          required: ["DIFF_TO_MAIN", "PR_COMMENTS_JSON", "LINKED_ISSUE"],
          configDir: dir,
        }),
      (error: Error) =>
        /\.agents\/prompts\/review\/prompt\.md/.test(error.message) &&
        /DIFF_TO_MAIN/.test(error.message) &&
        /PR_COMMENTS_JSON/.test(error.message) &&
        /LINKED_ISSUE/.test(error.message),
    );
  });

  it("does not let append.md supply a placeholder the replacement must carry", () => {
    const dir = configDir({
      [overrideFileName("explore", "prompt.md")]: "Explore.\n",
      [overrideFileName("explore", "append.md")]: "{{ISSUE_CONTEXT}}",
    });
    assert.throws(
      () => resolvePrompt("explore", { required: ["ISSUE_CONTEXT"], configDir: dir }),
      /ISSUE_CONTEXT/,
    );
  });

  it("fails for a required placeholder the central prompt lacks", () => {
    assert.throws(
      () => resolvePrompt("explore", { required: ["NOT_A_PLACEHOLDER"], configDir: undefined }),
      /NOT_A_PLACEHOLDER/,
    );
  });

  it("fails naming a placeholder in prompt.md the agent does not supply", () => {
    const dir = configDir({
      [overrideFileName("triage-dedupe", "prompt.md")]: "{{ISSUE_BODY}} {{CANDIDATES}} {{EXISTING_LABELS}}",
    });
    assert.throws(
      () => resolvePrompt("triage-dedupe", { required: ["ISSUE_BODY", "CANDIDATES"], configDir: dir }),
      (error: Error) =>
        /\.agents\/prompts\/triage-dedupe\/prompt\.md/.test(error.message) &&
        /\{\{EXISTING_LABELS\}\}/.test(error.message),
    );
  });

  it("fails naming a placeholder in append.md the agent does not supply", () => {
    const dir = configDir({ [overrideFileName("explore", "append.md")]: "See {{DOCS_URL}}." });
    assert.throws(
      () => resolvePrompt("explore", { required: ["ISSUE_CONTEXT"], configDir: dir }),
      (error: Error) =>
        /\.agents\/prompts\/explore\/append\.md/.test(error.message) &&
        /\{\{DOCS_URL\}\}/.test(error.message),
    );
  });

  it("allows the central prompt's placeholders and sandcastle's built-ins in overrides", () => {
    const dir = configDir({
      [overrideFileName("explore", "append.md")]: "{{ISSUE_CONTEXT}} {{SOURCE_BRANCH}} {{TARGET_BRANCH}}",
    });
    assert.doesNotThrow(() =>
      resolvePrompt("explore", { required: ["ISSUE_CONTEXT"], configDir: dir }),
    );
  });

  it("rejects an unknown prompt id", () => {
    assert.throws(
      () => resolvePrompt("nope" as never, { required: [], configDir: undefined }),
      /Unknown prompt id/,
    );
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

// v1 installs plugins with a tool that never really installs them, so an agent can start
// without the skills its prompt names. It must then fail the run, not improvise the output.
describe("skills the central prompts name", () => {
  /** Skills a prompt tells the agent to run: a leading `/skill` command, or "use/run the `x` skill". */
  const namedSkills = (text: string): string[] => [
    ...new Set([
      ...[...text.matchAll(/^\/([a-z][\w:-]*)\s/gm)].map((match) => match[1]),
      ...[...text.matchAll(/\b(?:use|run|invoke) the \**`([\w:-]+)`\** skill/gi)].map((match) => match[1]),
    ]),
  ];

  /** The paragraph holding the stop instruction, or undefined when the prompt has none. */
  const stopParagraph = (text: string): string | undefined =>
    text.split(/\n\s*\n/).find((paragraph) => /does\s+not\s+load,\s+stop/.test(paragraph));

  it("finds the skill-driven prompts", () => {
    assert.deepEqual(
      PROMPT_IDS.filter((id) => namedSkills(central(id)).length > 0).sort(),
      ["bug-fix", "explore", "feature-map", "implement", "implement-pr", "review", "triage-format"],
    );
  });

  it("no prompt tells the agent to carry on without its skill", () => {
    for (const id of PROMPT_IDS) {
      const text = central(id);
      assert.doesNotMatch(text, /(?:cannot|can't|does not|doesn't|fails to)\s+(?:be\s+)?load[^.]*\b(?:carry\s+on|continue|proceed)\b/i, id);
      assert.doesNotMatch(text, /\b(?:carry\s+on|continue|proceed|go\s+on)\s+without\s+(?:the|this|that|a|its)\s+skill/i, id);
    }
  });

  it("every prompt that names a skill says to stop and write the failure file when it does not load", () => {
    for (const id of PROMPT_IDS) {
      const skills = namedSkills(central(id));
      if (skills.length === 0) continue;
      const paragraph = stopParagraph(central(id));
      assert.ok(paragraph, `${id}: no "does not load, stop" instruction`);
      assert.match(paragraph, /\{\{FAILURE_FILE\}\}/, `${id}: stop instruction does not name {{FAILURE_FILE}}`);
      assert.match(paragraph, /do\s+not\s+(?:produce|write|make|do)/i, `${id}: stop instruction does not withhold the output`);
      for (const skill of skills) {
        assert.ok(paragraph.includes(`\`${skill}\``), `${id}: stop instruction does not name \`${skill}\``);
      }
    }
  });
});
