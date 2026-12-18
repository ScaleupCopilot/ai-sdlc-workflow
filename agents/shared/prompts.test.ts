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
    const dir = configDir({ [overrideFileName("plan", "prompt.md")]: "{{ ISSUE_CONTEXT }}" });
    assert.doesNotThrow(() =>
      resolvePrompt("plan", { required: ["ISSUE_CONTEXT"], configDir: dir }),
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
      [overrideFileName("plan", "prompt.md")]: "Plan.\n",
      [overrideFileName("plan", "append.md")]: "{{ISSUE_CONTEXT}}",
    });
    assert.throws(
      () => resolvePrompt("plan", { required: ["ISSUE_CONTEXT"], configDir: dir }),
      /ISSUE_CONTEXT/,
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
    const dir = configDir({ [overrideFileName("plan", "append.md")]: "See {{DOCS_URL}}." });
    assert.throws(
      () => resolvePrompt("plan", { required: ["ISSUE_CONTEXT"], configDir: dir }),
      (error: Error) =>
        /\.agents\/prompts\/plan\/append\.md/.test(error.message) &&
        /\{\{DOCS_URL\}\}/.test(error.message),
    );
  });

  it("allows the central prompt's placeholders and sandcastle's built-ins in overrides", () => {
    const dir = configDir({
      [overrideFileName("plan", "append.md")]: "{{ISSUE_CONTEXT}} {{SOURCE_BRANCH}} {{TARGET_BRANCH}}",
    });
    assert.doesNotThrow(() =>
      resolvePrompt("plan", { required: ["ISSUE_CONTEXT"], configDir: dir }),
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
