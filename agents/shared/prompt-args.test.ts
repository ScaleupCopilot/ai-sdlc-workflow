// Run: npx tsx --test agents/shared/prompt-args.test.ts
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { brainNote, projectDocs, type ResolvedAgentsConfig } from "./agents-config";

const config = (overrides: Partial<ResolvedAgentsConfig> = {}): ResolvedAgentsConfig => ({
  setup: null,
  model: "m",
  plugins: [],
  brain: true,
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

  /** Each promptFile a script names, with the keys of the promptArgs literal after it. */
  const promptUses = (source: string) =>
    [...source.matchAll(/promptFile:\s*path\.join\([^)]*"([^"]+\.md)"\)/g)].map((match) => {
      const rest = source.slice(match.index);
      const argsStart = rest.indexOf("promptArgs: {");
      assert.ok(argsStart >= 0, `no promptArgs after ${match[1]}`);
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
      return { promptFile: match[1], keys };
    });

  const usedPrompts = new Set<string>();
  for (const script of scripts) {
    for (const { promptFile, keys } of promptUses(fs.readFileSync(script, "utf8"))) {
      const promptPath = path.join(path.dirname(script), promptFile);
      usedPrompts.add(promptPath);
      it(`${path.relative(agentsDir, script)} supplies every placeholder in ${promptFile}`, () => {
        const placeholders = [...fs.readFileSync(promptPath, "utf8").matchAll(/\{\{([A-Z_][A-Z0-9_]*)\}\}/g)]
          .map((match) => match[1])
          .filter((key) => !BUILT_IN.has(key));
        const missing = [...new Set(placeholders)].filter((key) => !keys.has(key));
        assert.deepEqual(missing, []);
      });
    }
  }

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
