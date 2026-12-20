// Run: npx tsx --test agents/shared/prompt-args.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { brainNote, projectDocs, type ResolvedAgentsConfig } from "./agents-config";
import { PROMPT_IDS, centralPromptPath, isPromptId, placeholdersIn } from "./prompts";

const config = (overrides: Partial<ResolvedAgentsConfig> = {}): ResolvedAgentsConfig => ({
  setup: null,
  harness: "claude",
  model: "m",
  plugins: [],
  brain: true,
  provider: null,
  prompts: {},
  repoSkillCopies: [],
  baseBranch: "main",
  codingStandardsFile: null,
  ...overrides,
});

describe("projectDocs", () => {
  it("lists the coding standards copy when the repo has one", () => {
    const docs = projectDocs(config({ codingStandardsFile: "/opt/agents-config/agents-coding-standards.md" }));
    assert.match(docs, /\/opt\/agents-config\/agents-coding-standards\.md/);
    assert.match(docs, /coding standards/i);
  });

  it("does not mention coding standards when the repo has none", () => {
    assert.doesNotMatch(projectDocs(config()), /CODING_STANDARDS|coding standards/i);
  });

  it("lists the if-present conventions either way", () => {
    const docs = projectDocs(config());
    for (const doc of ["CONTEXT.md", "docs/adr/", "docs/plans/"]) {
      assert.ok(docs.includes(doc), `missing ${doc}`);
    }
  });
});

describe("brainNote", () => {
  it("mentions the brain CLI when brain is on", () => {
    assert.match(brainNote(config({ brain: true })), /`brain` CLI/);
  });

  it("is empty when brain is off", () => {
    assert.equal(brainNote(config({ brain: false })), "");
  });
});

// Sandcastle fails a run when a prompt has a {{KEY}} that promptArgs doesn't supply. The agent
// scripts run when imported, so this reads their source text instead.
describe("prompt placeholders", () => {
  const agentsDir = path.join(import.meta.dirname, "..");
  const BUILT_IN = new Set(["SOURCE_BRANCH", "TARGET_BRANCH"]);

  const scripts = fs
    .readdirSync(agentsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "shared")
    .flatMap((entry) =>
      fs
        .readdirSync(path.join(agentsDir, entry.name))
        .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
        .map((file) => path.join(agentsDir, entry.name, file)),
    );

  /** Each resolvePrompt() call in a script: its prompt id and required placeholders. */
  const resolveCalls = (source: string) =>
    [...source.matchAll(/resolvePrompt\(\s*"([^"]+)",\s*\{\s*required:\s*\[([^\]]*)\]/g)].map((match) => ({
      id: match[1],
      required: [...match[2].matchAll(/"([^"]+)"/g)].map((key) => key[1]),
    }));

  /**
   * Each promptFile a script passes, resolved to its prompt id, with the keys of the promptArgs
   * literal after it. promptFile is either a resolvePrompt() call or a const holding one.
   */
  const promptUses = (source: string) =>
    [...source.matchAll(/promptFile:\s*(.+),\s*$/gm)].map((match) => {
      const expr = match[1].trim();
      const inline = /^resolvePrompt\(\s*"([^"]+)"/.exec(expr);
      const viaConst = /^[A-Za-z_$][\w$]*$/.test(expr)
        ? new RegExp(`const ${expr}\\s*=\\s*resolvePrompt\\(\\s*"([^"]+)"`).exec(source)
        : null;
      const id = (inline ?? viaConst)?.[1];
      assert.ok(id, `promptFile \`${expr}\` is not built by resolvePrompt()`);
      const rest = source.slice(match.index);
      const argsStart = rest.indexOf("promptArgs: {");
      assert.ok(argsStart >= 0, `no promptArgs after ${expr}`);
      let depth = 0;
      let end = argsStart + "promptArgs: ".length;
      for (; end < rest.length; end++) {
        if (rest[end] === "{") depth++;
        if (rest[end] === "}" && --depth === 0) break;
      }
      const body = rest.slice(argsStart + "promptArgs: {".length, end);
      const keys = new Set<string>();
      // Top-level keys: `KEY,` (shorthand), `KEY:` and `...spread` are all at line start.
      for (const line of body.split("\n")) {
        const key = /^\s{6}([A-Z_][A-Z0-9_]*)\s*[:,]/.exec(line);
        if (key) keys.add(key[1]);
      }
      return { id, keys };
    });

  const usedPrompts = new Set<string>();
  const idUses = new Map<string, number>();
  for (const script of scripts) {
    const source = fs.readFileSync(script, "utf8");
    const label = path.relative(agentsDir, script);
    const calls = resolveCalls(source);
    for (const { id, keys } of promptUses(source)) {
      assert.ok(isPromptId(id), `${label}: unknown prompt id ${id}`);
      const promptPath = centralPromptPath(id);
      usedPrompts.add(promptPath);
      idUses.set(id, (idUses.get(id) ?? 0) + 1);
      const placeholders = [...placeholdersIn(fs.readFileSync(promptPath, "utf8"))].filter(
        (key) => !BUILT_IN.has(key),
      );
      it(`${label} supplies every placeholder in the ${id} prompt`, () => {
        assert.deepEqual(placeholders.filter((key) => !keys.has(key)), []);
      });
      const call = calls.find((candidate) => candidate.id === id);
      it(`${label} requires only placeholders the ${id} prompt has and promptArgs supplies`, () => {
        assert.ok(call, `no resolvePrompt("${id}", { required: [...] }) call`);
        assert.ok(call.required.length > 0, `${id} declares no required placeholders`);
        assert.deepEqual(call.required.filter((key) => !placeholders.includes(key) || !keys.has(key)), []);
      });
    }
    it(`${label} never builds an extraction prompt through resolvePrompt()`, () => {
      assert.doesNotMatch(source, /resolvePrompt\([^)]*extraction/);
    });
  }

  it("uses every prompt id exactly once", () => {
    assert.deepEqual(
      PROMPT_IDS.filter((id) => idUses.get(id) !== 1),
      [],
      JSON.stringify(Object.fromEntries(idUses)),
    );
  });

  it("found the agents' prompts", () => {
    assert.ok(usedPrompts.size >= 9, `only found ${usedPrompts.size} prompt files`);
  });

  it("no prompt names the old .sandcastle paths or a hard-coded main", () => {
    for (const promptPath of usedPrompts) {
      const text = fs.readFileSync(promptPath, "utf8");
      assert.doesNotMatch(text, /\.sandcastle\//, promptPath);
      assert.doesNotMatch(text, /created from `main`/, promptPath);
      assert.doesNotMatch(text, /DIFF TO MAIN/, promptPath);
    }
  });
});
