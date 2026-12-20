// Run: npx tsx --test setup/manifest.test.ts
//
// The setup manifest is plain JavaScript (see manifest.mjs), so it can't import the agents' own
// lists. These checks keep the two in step.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { AGENT_NAMES as RESOLVER_AGENT_NAMES } from "../agents/shared/parse-agents-config";
import { PROMPT_IDS } from "../agents/shared/prompts";
import { AGENTS, AGENT_NAMES, LABELS } from "./manifest.mjs";

const ROOT = path.join(import.meta.dirname, "..");
const WORKFLOWS = path.join(ROOT, ".github/workflows");

/** Every file under `dir` (recursively) whose name passes `keep`. */
const filesUnder = (dir: string, keep: (name: string) => boolean): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full, keep);
    return keep(entry.name) ? [full] : [];
  });

describe("setup manifest", () => {
  it("lists the same agents the resolver accepts in agents:", () => {
    assert.deepEqual([...AGENT_NAMES].sort(), [...RESOLVER_AGENT_NAMES].sort());
  });

  it("has one called workflow and one template per agent", () => {
    for (const agent of AGENTS) {
      const workflow = fs.readFileSync(path.join(WORKFLOWS, agent.workflow), "utf8");
      assert.match(workflow, /^\s*workflow_call:/m, `${agent.workflow} is not a called workflow`);
      assert.ok(fs.existsSync(path.join(ROOT, "setup/templates", agent.shim)), `no template ${agent.shim}`);
    }
    const templates = fs.readdirSync(path.join(ROOT, "setup/templates")).sort();
    assert.deepEqual(templates, AGENTS.map((agent) => agent.shim).sort());
  });

  it("covers every prompt id exactly once", () => {
    const ids = AGENTS.flatMap((agent) => agent.promptIds);
    assert.deepEqual([...ids].sort(), [...PROMPT_IDS].sort());
  });

  it("has a colour and description for every label, and no duplicates", () => {
    const names = LABELS.map((label) => label.name);
    assert.equal(new Set(names).size, names.length);
    for (const label of LABELS) {
      assert.match(label.color, /^[0-9a-f]{6}$/, label.name);
      assert.ok(label.description.length > 0 && label.description.length <= 100, label.name);
    }
  });

  it("uses the same colour and description as the workflows and agents that create labels", () => {
    // Each place outside setup that creates a label with `--color`, and the label it creates.
    const sites: Record<string, string> = {
      ".github/workflows/implement-pr.yaml": "agent:verify",
      ".github/workflows/plan.yaml": "agent-plan",
      "agents/verify/github.ts": "agent-verified",
      "agents/triage/publish.ts": "agent-triaged",
    };
    const sources = [
      ...filesUnder(WORKFLOWS, (name) => name.endsWith(".yaml")),
      ...filesUnder(path.join(ROOT, "agents"), (name) => name.endsWith(".ts") && !name.endsWith(".test.ts")),
      ...filesUnder(path.join(ROOT, "agent-tools"), (name) => name.endsWith(".sh") && !name.startsWith("test-")),
    ];
    const creating = sources
      .filter((file) => fs.readFileSync(file, "utf8").includes("--color"))
      .map((file) => path.relative(ROOT, file))
      .sort();
    assert.deepEqual(creating, Object.keys(sites).sort(), "a new place creates a label; add it to this table");

    for (const [file, name] of Object.entries(sites)) {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      const match = text.match(/--color"?,?\s+"?([0-9A-Fa-f]{6})"?,?\s+"?--description"?,?\s+"([^"]+)"/);
      assert.ok(match, `${file}: no --color/--description pair`);
      const label = LABELS.find((spec) => spec.name === name);
      assert.ok(label, name);
      assert.equal(match[1].toLowerCase(), label.color, `${file}: ${name} colour`);
      assert.equal(match[2], label.description, `${file}: ${name} description`);
    }
  });

  it("includes every agent:* label the workflows, agents and tools use", () => {
    const sources = [
      ...filesUnder(WORKFLOWS, (name) => name.endsWith(".yaml")),
      ...filesUnder(path.join(ROOT, "agents"), (name) => name.endsWith(".ts") && !name.endsWith(".test.ts")),
      ...filesUnder(path.join(ROOT, "agent-tools"), (name) => name.endsWith(".sh") && !name.startsWith("test-")),
    ];
    const used = new Set<string>();
    for (const file of sources) {
      for (const match of fs.readFileSync(file, "utf8").matchAll(/agent:[a-z][a-z-]*[a-z]/g)) {
        used.add(match[0]);
      }
    }
    const names = new Set(LABELS.map((label) => label.name));
    const missing = [...used].filter((name) => !names.has(name));
    assert.deepEqual(missing, []);
    for (const marker of ["agent-plan", "agent-verified", "agent-triaged", "bug"]) assert.ok(names.has(marker), marker);
  });
});
