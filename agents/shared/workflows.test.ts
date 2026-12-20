// Run: npx tsx --test agents/shared/workflows.test.ts
//
// Static invariants for the reusable agent workflows. In this repo the dogfood wrappers call
// `./.github/workflows/<agent>.yaml`, which resolves at the default-branch tip, and there
// `github.sha` equals `job.workflow_sha`. So a dogfood run can't catch a workflow that only works
// in this repo, or one that hands a credential to the job that runs PR code. These checks can.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { AGENTS } from "../../setup/manifest.mjs";
import { renderShim } from "../../setup/shims.mjs";

const WORKFLOWS = path.join(import.meta.dirname, "../../.github/workflows");

/**
 * Each called workflow, and the dogfood wrapper that calls it (null when there is none).
 * `fence` is the FENCE its push-bundle step must set; `baseSha` means that step must set BASE_SHA.
 */
const EXPECTED: Record<string, {
  wrapper: string | null;
  forkGate?: boolean;
  authorGate?: boolean;
  fence?: string;
  baseSha?: boolean;
  /** The prompt id its "Check required skills" step checks (check-required-skills.ts). */
  promptId: string;
}> = {
  plan: { wrapper: "agent-plan.yaml", promptId: "plan" },
  review: { wrapper: "agent-review.yaml", promptId: "review" },
  verify: { wrapper: "agent-verify.yaml", forkGate: true, promptId: "verify" },
  "implement-pr": { wrapper: "agent-implement-pr.yaml", promptId: "implement-pr" },
  "update-branch": { wrapper: "agent-update-branch.yaml", baseSha: true, promptId: "update-branch" },
  implement: { wrapper: "agent-implement.yaml", promptId: "implement" },
  "bug-fix": { wrapper: "agent-bug-fix.yaml", promptId: "bug-fix" },
  triage: { wrapper: "agent-triage.yaml", authorGate: true, promptId: "triage-format,triage-dedupe" },
  "feature-map": { wrapper: null, forkGate: true, fence: "feature-map", promptId: "feature-map" },
};

/** The fixture agent the rule tests below use; never a real workflow. */
const FIXTURES: typeof EXPECTED = {
  fixture: { wrapper: "agent-fixture.yaml", forkGate: true, authorGate: true, fence: "feature-map", baseSha: true, promptId: "fixture" },
};
const rules = (agent: string) => EXPECTED[agent] ?? FIXTURES[agent];

/** What every job of every called workflow may ask of github.token. The App token does the writes. */
const ALLOWED_PERMISSIONS: Record<string, string> = { contents: "read", "pull-requests": "read" };

/** The agent job may use these secrets; each harness needs one of them (see check-agent-secret.sh). */
const ALLOWED_AGENT_SECRETS = new Set(["CLAUDE_CODE_OAUTH_TOKEN", "OPENCODE_API_KEY"]);
/** A step env value that is a secret itself, not an expression about it such as `!= ''`. */
const RAW_SECRET = /^\$\{\{\s*secrets\.\w+\s*\}\}$/;

const CENTRAL_REPOSITORY = "${{ job.workflow_repository }}";
const CENTRAL_REF = "${{ job.workflow_sha }}";
/** Checkouts of these (or with no repository) are the central or consumer repo, not a third party. */
const FIRST_PARTY_REPOSITORIES = new Set([CENTRAL_REPOSITORY, "${{ github.repository }}"]);
const EXACT_NPM_PACKAGE = /^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+$/;
const FULL_SHA = /^[0-9a-f]{40}$/;
/** The step that removes the runner's passwordless sudo before the setup command runs PR code. */
const DROPS_SUDO = (run: string) => /sudoers\.d/.test(run) && /sudo -n true/.test(run);
/**
 * What "Remove repo-supplied agent settings" must delete besides .sandcastle/.env and .claude:
 * the user settings and every skill or plugin folder either harness scans, which the setup command
 * could write. The agent then loads only the root-owned plugins in /opt/agent-plugins.
 */
/**
 * The plugins folder every agent-run step pins in its step env. Step env beats $GITHUB_ENV, so the
 * setup command (PR code) can't point the agent at a plugins folder it wrote.
 */
const AGENT_PLUGINS_DIR = "/opt/agent-plugins";
/** Steps that gate the run; an `if:` or `continue-on-error` would let a run go on without them. */
const GATING_STEPS = ["Install plugins and skills", "Check required skills"];
const REMOVED_SKILL_PATHS = [
  '"$HOME/.claude/settings.json"',
  '"$HOME/.claude/skills"',
  '"$HOME/.claude/plugins"',
  '"$HOME/.agents/skills"',
  ".agents/skills",
];

type Step = {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
  "continue-on-error"?: unknown;
};
type Job = {
  if?: string;
  env?: Record<string, unknown>;
  needs?: string | string[];
  permissions?: Record<string, string>;
  concurrency?: unknown;
  steps?: Step[];
  uses?: string;
  with?: Record<string, unknown>;
  secrets?: unknown;
};
type Workflow = { on?: unknown; permissions?: unknown; concurrency?: unknown; jobs: Record<string, Job> };

const asList = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

const isCalled = (doc: Workflow): boolean =>
  typeof doc.on === "object" && doc.on !== null && Object.keys(doc.on).join() === "workflow_call";

/** The agent output may only be lost when the agent itself did not succeed. */
const AGENT_DOWNLOAD_CONTINUE = "${{ needs.agent.result != 'success' }}";

/** The publish job must check the untrusted agent output before it pushes anything. */
const checkPublishSteps = (agent: string, steps: Step[]): string[] => {
  const problems: string[] = [];
  const verifyIndex = steps.findIndex((step) => step.run?.includes("handoff.sh verify"));
  const checkIndex = steps.findIndex((step) => step.run?.includes(`publish-checks.ts outputs ${agent}`));
  if (verifyIndex < 0) problems.push("publish: no step runs handoff.sh verify on the prepare files");
  if (checkIndex < 0) problems.push(`publish: no step runs publish-checks.ts outputs ${agent}`);
  else if (verifyIndex >= 0 && checkIndex < verifyIndex) {
    problems.push(`publish: publish-checks.ts outputs ${agent} must run after handoff.sh verify`);
  }
  steps.forEach((step, index) => {
    if (step.uses?.startsWith("actions/download-artifact@") && step.with?.name === "agent-output" &&
        step["continue-on-error"] !== undefined && step["continue-on-error"] !== AGENT_DOWNLOAD_CONTINUE) {
      problems.push(`publish: "${step.name}" may only continue on error when the agent did not succeed`);
    }
    if (!step.run?.includes("push-bundle.sh")) return;
    if (index < verifyIndex || index < checkIndex || verifyIndex < 0 || checkIndex < 0) {
      problems.push(`publish: "${step.name}" runs push-bundle.sh before the agent output is verified and checked`);
    }
    const fence = rules(agent)?.fence;
    if (fence && step.env?.FENCE !== fence) problems.push(`publish: "${step.name}" must set FENCE: ${fence}`);
    if (rules(agent)?.baseSha && !/\bBASE_SHA\b/.test(JSON.stringify({ env: step.env, run: step.run }))) {
      problems.push(`publish: "${step.name}" must set BASE_SHA`);
    }
  });
  return problems;
};

/** Problems with one called workflow. `text` is the raw file, for checks that look at every string. */
export const checkCalledWorkflow = (agent: string, text: string): string[] => {
  const doc = parse(text) as Workflow;
  const problems: string[] = [];
  const code = text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");

  if (!isCalled(doc)) problems.push("workflow_call must be the only trigger");
  for (const [pattern, why] of [
    [/github\.sha\b/, "uses github.sha, which is the caller's commit"],
    [/github\.workflow_sha\b/, "uses github.workflow_sha, which names the caller's workflow"],
    [/\bvars\./, "uses vars., which may not resolve for another owner"],
    [/\bnpx\b/, "runs npx, which resolves packages from the working directory"],
    [/\bnpm (ci|install|i)\b(?![^\n]*\s-g\b)/, "runs a project npm install; the setup command does that"],
    [/\bsecrets:\s*inherit\b/, "uses secrets: inherit"],
    [/\bauthor_association\b/, "uses author_association, which reports a private org member as CONTRIBUTOR or NONE"],
    [/\bclaude-plugins\b/, "uses claude-plugins, which never makes a plugin loadable; install-plugins.ts installs them"],
  ] as const) {
    if (pattern.test(code)) problems.push(why);
  }
  for (const match of code.matchAll(/(?<![\w.\/-])agents\/[\w./-]+/g)) {
    if (!code.slice(0, match.index).endsWith("agent-tsx ")) problems.push(`runs ${match[0]} without agent-tsx`);
  }
  if (doc.concurrency !== undefined) problems.push("sets concurrency; the wrapper owns it");
  if (JSON.stringify(doc.permissions) !== "{}") problems.push("top-level permissions must be {}");

  const jobs = doc.jobs ?? {};
  for (const name of ["prepare", "agent", "publish"]) {
    if (!jobs[name]) problems.push(`has no ${name} job`);
  }
  const extra = Object.keys(jobs).filter((name) => !["gate", "prepare", "agent", "publish"].includes(name));
  if (extra.length > 0) problems.push(`has unexpected jobs: ${extra.join(", ")}`);
  const publish = jobs.publish;
  if (publish) {
    const needs = asList(publish.needs);
    if (!needs.includes("prepare") || !needs.includes("agent")) problems.push("publish must need prepare and agent");
    if (!publish.if?.includes("always()")) problems.push("publish must run if: always()");
    problems.push(...checkPublishSteps(agent, publish.steps ?? []));
  }

  for (const [name, job] of Object.entries(jobs)) {
    if (job.concurrency !== undefined) problems.push(`${name}: sets concurrency; the wrapper owns it`);
    if (/\brunner\./.test(JSON.stringify(job.env ?? {}))) {
      problems.push(`${name}: job-level env can't use the runner context`);
    }
    for (const [scope, level] of Object.entries(job.permissions ?? {})) {
      if (ALLOWED_PERMISSIONS[scope] !== level) problems.push(`${name}: permission ${scope}: ${level} is not allowed`);
    }
    const steps = job.steps ?? [];
    for (const step of steps) {
      for (const match of (step.run ?? "").matchAll(/\bnpm (?:install|i) -g\b([^\n;&|]*)/g)) {
        const packages = match[1].trim().split(/\s+/).filter((word) => word && !word.startsWith("-"));
        for (const pkg of packages) {
          if (!EXACT_NPM_PACKAGE.test(pkg)) problems.push(`${name}: "${step.name}" installs ${pkg} without an exact version`);
        }
      }
      if (step.uses?.startsWith("actions/checkout@")) {
        const repository = step.with?.repository;
        if (typeof repository === "string" && !FIRST_PARTY_REPOSITORIES.has(repository) &&
            !FULL_SHA.test(String(step.with?.ref ?? ""))) {
          problems.push(`${name}: checkout "${step.name}" of ${repository} must pin ref to a full commit SHA`);
        }
        if (step.with?.["persist-credentials"] !== false) {
          problems.push(`${name}: checkout "${step.name}" must set persist-credentials: false`);
        }
        if (step.with?.path === ".agent-central" &&
            (step.with?.repository !== CENTRAL_REPOSITORY || step.with?.ref !== CENTRAL_REF)) {
          problems.push(`${name}: the agent code must be checked out from job.workflow_repository at job.workflow_sha`);
        }
      }
    }
    if (name !== "gate" && steps[0]?.with?.path !== ".agent-central") {
      problems.push(`${name}: the first step must check out the agent code`);
    }
  }

  const agentJob = jobs.agent;
  if (agentJob) {
    const agentText = JSON.stringify(agentJob);
    if (/AGENT_APP_PRIVATE_KEY|create-github-app-token|GH_TOKEN|GITHUB_TOKEN|github\.token/.test(agentText)) {
      problems.push("agent: must hold no GitHub token or App key");
    }
    for (const match of agentText.matchAll(/secrets\.(\w+)/g)) {
      if (!ALLOWED_AGENT_SECRETS.has(match[1])) problems.push(`agent: must not use secrets.${match[1]}`);
    }
    const steps = agentJob.steps ?? [];
    const runIndex = steps.findIndex((step) => step.run?.includes(`agent-tsx agents/${agent}/`));
    const setupIndex = steps.findIndex((step) => step.env?.SETUP !== undefined);
    const cleanIndex = steps.findIndex((step) => /rm -rf \.sandcastle\/\.env \.claude\b/.test(step.run ?? ""));
    if (runIndex < 0) problems.push(`agent: no step runs agents/${agent}/`);
    for (const step of steps.filter((candidate) => candidate.run?.includes(`agent-tsx agents/${agent}/`))) {
      if (step.env?.AGENT_PLUGINS_DIR !== AGENT_PLUGINS_DIR) {
        problems.push(`agent: "${step.name}" must set AGENT_PLUGINS_DIR: ${AGENT_PLUGINS_DIR} in its step env`);
      }
    }
    steps.forEach((step, index) => {
      if (index === runIndex) return;
      for (const [name, value] of Object.entries(step.env ?? {})) {
        if (typeof value === "string" && RAW_SECRET.test(value.trim())) {
          problems.push(`agent: "${step.name}" holds the secret ${name}; only the agent step may`);
        }
      }
    });
    const secretCheckIndex = steps.findIndex((step) => /check-agent-secret\.sh/.test(step.run ?? ""));
    const settingsIndex = steps.findIndex((step) => step.name === "Install agent settings");
    if (secretCheckIndex < 0 || (setupIndex >= 0 && secretCheckIndex > setupIndex) || secretCheckIndex > runIndex ||
        (settingsIndex >= 0 && secretCheckIndex > settingsIndex)) {
      problems.push("agent: must check the harness's secret before the settings, the setup command and the agent");
    }
    // The repo's own skills ride the settings path: read from the default branch, installed
    // root-owned before any consumer code, then built into the repo-skills plugin.
    if (settingsIndex < 0 || !/\brepo-skills\.json\b/.test(steps[settingsIndex].run ?? "")) {
      problems.push("agent: Install agent settings must install repo-skills.json (the repo's own skills) into AGENTS_CONFIG_DIR");
    }
    if (cleanIndex < 0 || cleanIndex > runIndex || cleanIndex < setupIndex) {
      problems.push("agent: must remove .sandcastle/.env and .claude after setup and before the agent runs");
    }
    const claudeIndex = steps.findIndex((step) => step.run?.includes("@anthropic-ai/claude-code"));
    if (claudeIndex < 0 || (setupIndex >= 0 && claudeIndex > setupIndex)) {
      problems.push("agent: must install Claude Code before the setup command");
    }
    const dropIndex = steps.findIndex((step) => DROPS_SUDO(step.run ?? ""));
    if (dropIndex < 0 || (setupIndex >= 0 && dropIndex > setupIndex) || dropIndex > runIndex) {
      problems.push("agent: must drop sudo before the setup command");
    }
    if (dropIndex >= 0) {
      for (const step of steps.slice(dropIndex + 1)) {
        if (/\bsudo\b/.test(step.run ?? "")) problems.push(`agent: "${step.name}" uses sudo after it was dropped`);
      }
    }
    // The plugins install root-owned (it needs sudo), from the root-owned settings, and the
    // required-skill check reads what they installed; all before any consumer code runs.
    const before = (index: number, other: number) => index >= 0 && other >= 0 && index < other;
    const pluginsIndex = steps.findIndex((step) => /agent-tsx agents\/shared\/install-plugins\.ts\b/.test(step.run ?? ""));
    if (!before(settingsIndex, pluginsIndex) || !before(pluginsIndex, dropIndex)) {
      problems.push("agent: must install the plugins (install-plugins.ts) after Install agent settings and before sudo is dropped");
    }
    const checkStep = steps.find((step) => /check-required-skills\.ts\b/.test(step.run ?? ""));
    const skillCheckIndex = checkStep ? steps.indexOf(checkStep) : -1;
    if (!before(pluginsIndex, skillCheckIndex) || !before(skillCheckIndex, dropIndex)) {
      problems.push("agent: must check the required skills (check-required-skills.ts) after the plugin install and before sudo is dropped");
    }
    const promptId = rules(agent)?.promptId;
    if (checkStep && promptId &&
        !new RegExp(`agent-tsx agents/shared/check-required-skills\\.ts ${promptId} "\\$HARNESS"$`, "m").test(checkStep.run ?? "")) {
      problems.push(`agent: "${checkStep.name}" must run check-required-skills.ts ${promptId} "$HARNESS"`);
    }
    // The install step installs only what these prompts need, so it must name the same ones.
    const installStep = pluginsIndex >= 0 ? steps[pluginsIndex] : undefined;
    if (installStep && promptId &&
        !new RegExp(`agent-tsx agents/shared/install-plugins\\.ts ${promptId}$`, "m").test(installStep.run ?? "")) {
      problems.push(`agent: "${installStep.name}" must run install-plugins.ts ${promptId}`);
    }
    for (const step of steps) {
      const gating = GATING_STEPS.includes(step.name ?? "") ||
        /agent-tsx agents\/shared\/(install-plugins|check-required-skills)\.ts\b/.test(step.run ?? "");
      if (!gating) continue;
      if (step.if !== undefined) problems.push(`agent: "${step.name}" gates the run and must not have an if:`);
      if (step["continue-on-error"] !== undefined) problems.push(`agent: "${step.name}" gates the run and must not set continue-on-error`);
    }
    steps.forEach((step, index) => {
      if (/agent-tsx agents\/shared\/opencode-config\.ts\b/.test(step.run ?? "") && !before(pluginsIndex, index)) {
        problems.push(`agent: "${step.name}" writes the opencode config before the plugin install, whose manifest it reads`);
      }
      if (String(step.with?.repository ?? "") === "mindmuxai/brain.md" && !before(index, pluginsIndex)) {
        problems.push(`agent: "${step.name}" must check out the brain tools before the plugin install packages their skills`);
      }
    });
    if (cleanIndex >= 0) {
      const removed = (steps[cleanIndex].run ?? "").split(/\s+/);
      for (const target of REMOVED_SKILL_PATHS) {
        if (!removed.includes(target)) problems.push(`agent: "${steps[cleanIndex].name}" must remove ${target}`);
      }
    }
  }

  for (const name of ["gate", "prepare", "publish"]) {
    for (const step of jobs[name]?.steps ?? []) {
      const env = JSON.stringify(step.env ?? {});
      if (/outputs\.setup/.test(env) || /\$SETUP\b/.test(step.run ?? "")) {
        problems.push(`${name}: must not run the consumer setup command`);
      }
      if (/^\s*(\.\/|bash \.\/|npm |node |make\b)/m.test(step.run ?? "")) {
        problems.push(`${name}: step "${step.name}" runs code from the consumer checkout`);
      }
    }
  }

  if (rules(agent)?.authorGate) {
    const first = jobs.gate ?? jobs.prepare;
    if (!(first?.steps ?? []).some((step) => /\/collaborators\/[^\n]*\/permission\b/.test(step.run ?? ""))) {
      problems.push(`${jobs.gate ? "gate" : "prepare"}: must check the issue author's repo permission`);
    }
  }

  if (rules(agent)?.forkGate) {
    const first = jobs.gate ?? jobs.prepare;
    if (!/head\.repo\.full_name == github\.repository/.test(first?.if ?? "") || !/labeled/.test(first?.if ?? "")) {
      problems.push("must refuse fork PRs on events other than labeled");
    }
  }
  return problems;
};

/** Problems with one wrapper that calls a workflow in this repo. */
export const checkWrapper = (file: string, text: string): string[] => {
  const doc = parse(text) as Workflow;
  const problems: string[] = [];
  for (const [name, job] of Object.entries(doc.jobs ?? {})) {
    // A dogfood wrapper calls ./.github/workflows/<agent>.yaml; a consumer shim calls the
    // central repo's copy at a ref.
    const match = job.uses?.match(/^(\.\/|ScaleupCopilot\/ai-sdlc-workflow\/)\.github\/workflows\/([\w-]+)\.yaml(@\S+)?$/);
    if (!match || (match[1] === "./") !== (match[3] === undefined)) continue;
    const agent = match[2];
    const expectedFile = match[1] === "./" ? rules(agent)?.wrapper : `agent-${agent}.yaml`;
    if (job.secrets === "inherit") problems.push(`${name}: must pass secrets by name, not inherit`);
    const secrets = Object.keys((job.secrets as Record<string, unknown>) ?? {}).filter((key) => key !== "OPENCODE_API_KEY");
    if (secrets.sort().join() !== "AGENT_APP_PRIVATE_KEY,CLAUDE_CODE_OAUTH_TOKEN") {
      problems.push(`${name}: must pass AGENT_APP_PRIVATE_KEY and CLAUDE_CODE_OAUTH_TOKEN (plus OPENCODE_API_KEY) and no other secret`);
    }
    if (job.with?.["app-client-id"] === undefined) problems.push(`${name}: must pass app-client-id`);
    if (job.concurrency === undefined) problems.push(`${name}: must set concurrency`);
    // An author-gated agent runs on every issue event; its called workflow's gate decides.
    if (!job.if && !rules(agent)?.authorGate) problems.push(`${name}: must gate on its trigger with if:`);
    if (JSON.stringify(job.permissions) !== JSON.stringify({ contents: "read" })) {
      problems.push(`${name}: permissions must be exactly contents: read`);
    }
    if (rules(agent) && expectedFile !== file) problems.push(`${name}: ${file} is not the expected wrapper for ${agent}`);
  }
  return problems;
};

/**
 * Steps copied into several called workflows that must stay identical, as "<job>/<step name>".
 * Every workflow that has the step must have the same parsed step (uses, with, env, run, if, ...).
 * To keep a new copied step in sync, add it here.
 */
const SHARED_STEPS = [
  "prepare/Check out the agent code",
  "prepare/Set up Node.js",
  "prepare/Install the agent code",
  "prepare/Mint app token",
  "prepare/Explain a failed token mint",
  "prepare/Record the failure reason",
  "agent/Check out the agent code",
  "agent/Set up Node.js",
  "agent/Install the agent code",
  "agent/Download the prepare files",
  "agent/Check the agent secret",
  "agent/Install agent settings",
  "agent/Install Claude Code",
  "agent/Check out brain tools",
  "agent/Install brain tools",
  "agent/Install plugins and skills",
  "agent/Write opencode config",
  "agent/Check out the PR head",
  "agent/Check out the default branch",
  "agent/Project setup",
  "agent/Drop sudo",
  "agent/Remove repo-supplied agent settings",
  "agent/Record usage",
  "agent/Upload the agent output",
  "publish/Check out the agent code",
  "publish/Set up Node.js",
  "publish/Install the agent code",
  "publish/Mint app token",
  "publish/Explain a failed token mint",
  "publish/Download the agent output",
  "publish/Merge the outputs",
  "publish/Check out the PR head",
];

/**
 * A step as checkSharedSteps compares it. The plugin install names its agent's prompts last
 * (checked per agent in checkWorkflow), so that argument is blanked here.
 */
const sharedForm = (key: string, step: Step): Step =>
  key === "agent/Install plugins and skills" && typeof step.run === "string"
    ? { ...step, run: step.run.replace(/(install-plugins\.ts) \S+$/m, "$1 <prompt-ids>") }
    : step;

/** Problems with the SHARED_STEPS copies across the called workflows, keyed by agent name. */
export const checkSharedSteps = (texts: Record<string, string>): string[] => {
  const docs = Object.entries(texts).map(([agent, text]) => [agent, parse(text) as Workflow] as const);
  const problems: string[] = [];
  for (const key of SHARED_STEPS) {
    const [job, name] = [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)];
    const variants = new Map<string, string[]>();
    for (const [agent, doc] of docs) {
      const found = doc.jobs?.[job]?.steps?.find((candidate) => candidate.name === name);
      if (!found) continue;
      const step = JSON.stringify(sharedForm(key, found));
      variants.set(step, [...(variants.get(step) ?? []), agent]);
    }
    const holders = [...variants.values()].flat();
    if (holders.length < 2) problems.push(`${key}: shared by fewer than two workflows; drop it from SHARED_STEPS`);
    if (variants.size > 1) {
      const groups = [...variants.values()].map((agents) => agents.join(", ")).join(" | ");
      problems.push(`${key}: differs between workflows (each group is identical): ${groups}`);
    }
  }
  return problems;
};

/**
 * The known differences between implement.yaml and bug-fix.yaml, as bug-fix text -> implement
 * text in the parsed document's JSON. Anything else that differs is drift.
 */
const BUG_FIX_TO_IMPLEMENT: [string, string][] = [
  ['"name":"Bug fix agent"', '"name":"Implement agent"'],
  ['"name":"Run bug fix agent"', '"name":"Run implementation agent"'],
  ["Starting the bug fix agent.", "Starting the implementation agent."],
  ["agents/bug-fix/bug-fix.ts", "agents/implement/implement.ts"],
  ["check-required-skills.ts bug-fix", "check-required-skills.ts implement"],
  ["install-plugins.ts bug-fix", "install-plugins.ts implement"],
  ["publish-checks.ts outputs bug-fix", "publish-checks.ts outputs implement"],
  ['"RUN_NAME":"bug-fix"', '"RUN_NAME":"implement"'],
];

/** The first path at which two parsed values differ, or null when they are equal. */
const firstDifference = (a: unknown, b: unknown, at = ""): string | null => {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return JSON.stringify(a) === JSON.stringify(b) ? null : at || "(root)";
  }
  if (Array.isArray(a) !== Array.isArray(b)) return at || "(root)";
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const step = Array.isArray(a) ? (a as { name?: string }[])[Number(key)]?.name : undefined;
    const diff = firstDifference((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key],
      `${at}${Array.isArray(a) ? `[${key}]${step ? `(${step})` : ""}` : `.${key}`}`);
    if (diff) return diff;
  }
  return null;
};

/** implement.yaml and bug-fix.yaml stay separate files but must match apart from BUG_FIX_TO_IMPLEMENT. */
export const checkImplementMatchesBugFix = (implementText: string, bugFixText: string): string[] => {
  let bugFix = JSON.stringify(parse(bugFixText));
  for (const [from, to] of BUG_FIX_TO_IMPLEMENT) bugFix = bugFix.split(from).join(to);
  const diff = firstDifference(parse(implementText), JSON.parse(bugFix));
  return diff ? [`implement.yaml and bug-fix.yaml differ at ${diff}`] : [];
};

const read = (file: string) => fs.readFileSync(path.join(WORKFLOWS, file), "utf8");
const calledTexts = () => Object.fromEntries(Object.keys(EXPECTED).map((agent) => [agent, read(`${agent}.yaml`)]));

describe("the repo's workflows", () => {
  const files = fs.readdirSync(WORKFLOWS).filter((file) => file.endsWith(".yaml"));
  const called = files.filter((file) => isCalled(parse(read(file)) as Workflow));

  it("has exactly the expected called workflows", () => {
    assert.deepEqual(called.sort(), Object.keys(EXPECTED).map((agent) => `${agent}.yaml`).sort());
  });

  for (const [agent, { wrapper }] of Object.entries(EXPECTED)) {
    it(`${agent}.yaml keeps the invariants`, () => {
      assert.deepEqual(checkCalledWorkflow(agent, read(`${agent}.yaml`)), []);
    });
    if (wrapper) {
      it(`${wrapper} keeps the wrapper rules`, () => {
        assert.deepEqual(checkWrapper(wrapper, read(wrapper)), []);
      });
    }
  }

  it("keeps the shared steps identical in every workflow", () => {
    assert.deepEqual(checkSharedSteps(calledTexts()), []);
  });

  it("keeps implement.yaml and bug-fix.yaml the same apart from the agent", () => {
    assert.deepEqual(checkImplementMatchesBugFix(read("implement.yaml"), read("bug-fix.yaml")), []);
  });

  // The resolver writes default-branch prompt overrides as agent-prompt.<id>.<file>.md; the agent
  // job must copy them, root-owned and read-only, into AGENTS_CONFIG_DIR before PR code runs.
  for (const agent of Object.keys(EXPECTED)) {
    it(`${agent}.yaml installs prompt overrides into the root-owned settings dir`, () => {
      const doc = parse(read(`${agent}.yaml`)) as Workflow;
      const steps = doc.jobs.agent?.steps ?? [];
      const install = steps.findIndex((step) => step.name === "Install agent settings");
      assert.ok(install >= 0, "no Install agent settings step");
      const run = steps[install].run ?? "";
      assert.match(run, /"\$OUTPUT_DIR"\/agent-prompt\.\*\.md/);
      assert.match(run, /sudo install -o root -g root -m 444 "\$override" "\$AGENTS_CONFIG_DIR\//);
      const setup = steps.findIndex((step) => step.name === "Project setup");
      if (setup >= 0) assert.ok(install < setup, "overrides must be installed before the project setup runs");
    });
  }
});

// harness: opencode. The config must be root-owned in opencode's managed dir and written from the
// root-owned settings before sudo is dropped; repo-supplied opencode config must be gone before
// the agent runs.
for (const agent of Object.keys(EXPECTED)) {
  describe(`${agent}.yaml on harness: opencode`, () => {
    const steps = () => (parse(read(`${agent}.yaml`)) as Workflow).jobs.agent?.steps ?? [];
    const index = (name: string) => steps().findIndex((step) => step.name === name);

    it("installs a pinned opencode only when the harness is opencode", () => {
      const run = steps()[index("Install Claude Code")]?.run ?? "";
      assert.match(run, /^\s*if \[ "\$HARNESS" = opencode \]; then npm install -g opencode-ai@\d+\.\d+\.\d+; fi$/m);
    });

    it("writes the opencode config root-owned into /etc/opencode, after the settings and plugins and before sudo is dropped", () => {
      const write = index("Write opencode config");
      assert.ok(write >= 0, "no Write opencode config step");
      const step = steps()[write];
      assert.equal(step.if, "env.HARNESS == 'opencode'");
      assert.match(step.run ?? "", /agent-tsx agents\/shared\/opencode-config\.ts "\$RUNNER_TEMP\/opencode\.json"/);
      assert.match(step.run ?? "", /sudo install -o root -g root -m 444 "\$RUNNER_TEMP\/opencode\.json" \/etc\/opencode\/opencode\.json/);
      assert.ok(write > index("Install agent settings") && write > index("Install plugins and skills"));
      assert.ok(write < index("Drop sudo"));
    });

    it("removes repo-supplied opencode config before the agent runs", () => {
      const run = steps()[index("Remove repo-supplied agent settings")]?.run ?? "";
      for (const target of ["opencode.json", "opencode.jsonc", ".opencode", '"$HOME/.config/opencode"', '"$HOME/.opencode"']) {
        assert.ok(run.split(/\s+/).includes(target), `does not remove ${target}`);
      }
    });

    it("hands the agent only the secret its harness uses", () => {
      const env = steps().find((step) => step.run?.includes(`agent-tsx agents/${agent}/`))?.env ?? {};
      assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN,
        "${{ needs.prepare.outputs.harness != 'opencode' && secrets.CLAUDE_CODE_OAUTH_TOKEN || '' }}");
      assert.equal(env.OPENCODE_API_KEY,
        "${{ needs.prepare.outputs.harness == 'opencode' && secrets.OPENCODE_API_KEY || '' }}");
    });

    it("skips ccusage on opencode", () => {
      assert.match(steps()[index("Record usage")]?.run ?? "", /if \[ "\$HARNESS" = opencode \]; then\n\s*echo "[^"]+"\n\s*exit 0/);
    });
  });
}

// The consumer shims setup writes (setup/templates/) must stay the same as the dogfood wrappers
// apart from the leading comment and the uses: line, so a consumer runs what this repo runs.
describe("setup shim templates", () => {
  const TEMPLATES = path.join(import.meta.dirname, "../../setup/templates");
  const normalise = (text: string) =>
    text
      .replace(/^(#.*\n)+/, "")
      .replace(/^(\s*uses:\s*)\S*\.github\/workflows\/([\w-]+)\.yaml\S*$/m, "$1<$2>");

  for (const agent of AGENTS) {
    it(`${agent.shim}, rendered, keeps the wrapper rules`, () => {
      assert.deepEqual(checkWrapper(agent.shim, renderShim(agent, "v1")), []);
    });
    const wrapper = EXPECTED[agent.name]?.wrapper;
    if (wrapper) {
      it(`${agent.shim} matches the dogfood ${wrapper}`, () => {
        const template = fs.readFileSync(path.join(TEMPLATES, agent.shim), "utf8");
        assert.equal(normalise(template), normalise(read(wrapper)));
      });
    }
  }
});

describe("checkSharedSteps", () => {
  it("flags a shared step that drifted in one workflow", () => {
    const texts = calledTexts();
    texts.plan = broken("@anthropic-ai/claude-code@2.1.348", "@anthropic-ai/claude-code@2.1.349", texts.plan);
    assert.match(checkSharedSteps(texts).join("\n"), /agent\/Install Claude Code: differs between workflows \(each group is identical\): plan \| review,/);
  });
  it("flags a plugin install step that drifted in one workflow", () => {
    const texts = calledTexts();
    texts.triage = broken("run: agent-tsx agents/shared/install-plugins.ts", "run: agent-tsx agents/shared/install-plugins.ts --verbose", texts.triage);
    assert.match(checkSharedSteps(texts).join("\n"), /agent\/Install plugins and skills: differs between workflows \(each group is identical\): plan, [^|]+ \| triage/);
  });
  it("flags a shared step that only one workflow has", () => {
    const texts = calledTexts();
    const only = Object.fromEntries(Object.entries(texts).slice(0, 1));
    assert.match(checkSharedSteps(only).join("\n"), /fewer than two workflows/);
  });
});

describe("checkImplementMatchesBugFix", () => {
  it("flags a difference outside the known ones, naming its path", () => {
    const bugFix = broken("      - name: Record usage\n        if: always()", "      - name: Record usage\n        if: success()", read("bug-fix.yaml"));
    assert.match(checkImplementMatchesBugFix(read("implement.yaml"), bugFix).join("\n"), /differ at \.jobs\.agent\.steps\[\d+\]\(Record usage\)\.if/);
  });
});

// ---------- each rule fires on a workflow that breaks it ----------

const VALID = `
name: Fixture
on:
  workflow_call:
    inputs:
      app-client-id: { type: string, required: true }
    secrets:
      AGENT_APP_PRIVATE_KEY: { required: true }
      CLAUDE_CODE_OAUTH_TOKEN: { required: false }
      OPENCODE_API_KEY: { required: false }
permissions: {}
jobs:
  prepare:
    if: github.event.pull_request.head.repo.full_name == github.repository || github.event.action == 'labeled'
    runs-on: ubuntu-latest
    permissions: { contents: read }
    steps:
      - name: Check out the agent code
        uses: actions/checkout@v7
        with: { repository: "\${{ job.workflow_repository }}", ref: "\${{ job.workflow_sha }}", path: .agent-central, persist-credentials: false }
      - name: Mint
        uses: actions/create-github-app-token@v3
        with: { client-id: "\${{ inputs.app-client-id }}", private-key: "\${{ secrets.AGENT_APP_PRIVATE_KEY }}" }
      - name: Resolve
        run: agent-tsx agents/shared/resolve-config.ts
      - name: Check the author
        run: gh api "repos/$GH_REPO/collaborators/$AUTHOR/permission" --jq .permission
  agent:
    needs: prepare
    runs-on: ubuntu-latest
    permissions: { contents: read }
    steps:
      - name: Check out the agent code
        uses: actions/checkout@v7
        with: { repository: "\${{ job.workflow_repository }}", ref: "\${{ job.workflow_sha }}", path: .agent-central, persist-credentials: false }
      - name: Check the agent secret
        env: { HAS_OPENCODE_API_KEY: "\${{ secrets.OPENCODE_API_KEY != '' }}" }
        run: /opt/agent-tools/check-agent-secret.sh
      - name: Install agent settings
        run: for file in agents-config.json repo-skills.json; do sudo install "$OUTPUT_DIR/$file" "$AGENTS_CONFIG_DIR/$file"; done
      - name: Install Claude Code
        run: |
          npm install -g @anthropic-ai/claude-code@1.2.3 opencode-ai@4.5.6
      - name: Check out brain tools
        uses: actions/checkout@v7
        with: { repository: mindmuxai/brain.md, ref: 9577f728eee4990f0248ae0d675e11ede92d8149, path: .brain-src, persist-credentials: false }
      - name: Install plugins and skills
        run: agent-tsx agents/shared/install-plugins.ts fixture
      - name: Write opencode config
        run: agent-tsx agents/shared/opencode-config.ts "$RUNNER_TEMP/opencode.json"
      - name: Check required skills
        run: agent-tsx agents/shared/check-required-skills.ts fixture "$HARNESS"
      - name: Check out
        uses: actions/checkout@v7
        with: { persist-credentials: false }
      - name: Drop sudo
        run: |
          sudo find /etc/sudoers.d -type f -delete
          if sudo -n true; then exit 1; fi
      - name: Project setup
        env: { SETUP: "\${{ needs.prepare.outputs.setup }}" }
        run: bash -c "$SETUP"
      - name: Remove repo-supplied agent settings
        run: rm -rf .sandcastle/.env .claude "$HOME/.claude/settings.json" "$HOME/.claude/skills" "$HOME/.claude/plugins" "$HOME/.agents/skills" .agents/skills
      - name: Run
        env: { CLAUDE_CODE_OAUTH_TOKEN: "\${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}", OPENCODE_API_KEY: "\${{ secrets.OPENCODE_API_KEY }}", AGENT_PLUGINS_DIR: /opt/agent-plugins }
        run: agent-tsx agents/fixture/fixture.ts
  publish:
    needs: [prepare, agent]
    if: always()
    runs-on: ubuntu-latest
    permissions: { contents: read }
    steps:
      - name: Check out the agent code
        uses: actions/checkout@v7
        with: { repository: "\${{ job.workflow_repository }}", ref: "\${{ job.workflow_sha }}", path: .agent-central, persist-credentials: false }
      - name: Verify
        run: /opt/agent-tools/handoff.sh verify "$RUNNER_TEMP/prepare" "$DIGEST"
      - name: Download the agent output
        continue-on-error: \${{ needs.agent.result != 'success' }}
        uses: actions/download-artifact@v8
        with: { name: agent-output, path: "\${{ runner.temp }}/agent" }
      - name: Check the agent output
        run: agent-tsx agents/shared/publish-checks.ts outputs fixture
      - name: Push branch
        env: { FENCE: feature-map }
        run: |
          BASE_SHA=$(git rev-parse --verify refs/remotes/origin/main)
          /opt/agent-tools/push-bundle.sh "$OUTPUT_DIR/agent.bundle"
      - name: Finish
        run: /opt/agent-tools/finish-run.sh
`;

const WRAPPER = `
name: Fixture Agent
on: { issues: { types: [labeled] } }
permissions: {}
jobs:
  fixture:
    if: github.event.label.name == 'agent:fixture'
    concurrency: { group: fixture, cancel-in-progress: false }
    permissions: { contents: read }
    uses: ./.github/workflows/fixture.yaml
    with: { app-client-id: "\${{ vars.AGENT_APP_CLIENT_ID }}" }
    secrets:
      AGENT_APP_PRIVATE_KEY: "\${{ secrets.AGENT_APP_PRIVATE_KEY }}"
      CLAUDE_CODE_OAUTH_TOKEN: "\${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}"
      OPENCODE_API_KEY: "\${{ secrets.OPENCODE_API_KEY }}"
`;

const broken = (from: string, to: string, base = VALID): string => {
  assert.ok(base.includes(from), `fixture does not contain: ${from}`);
  return base.replace(from, to);
};

describe("checkCalledWorkflow", () => {
  const fires = (text: string, pattern: RegExp) =>
    assert.match(checkCalledWorkflow("fixture", text).join("\n"), pattern);

  it("passes the valid fixture", () => assert.deepEqual(checkCalledWorkflow("fixture", VALID), []));

  it("flags github.sha", () => fires(broken("ref: \"${{ job.workflow_sha }}\", path: .agent-central, persist-credentials: false }\n      - name: Mint", "ref: \"${{ github.sha }}\", path: .agent-central, persist-credentials: false }\n      - name: Mint"), /github\.sha/));
  it("flags github.workflow_sha", () => fires(broken("run: /opt/agent-tools/finish-run.sh", "run: echo ${{ github.workflow_sha }}"), /github\.workflow_sha/));
  it("flags vars.", () => fires(broken("${{ inputs.app-client-id }}", "${{ vars.AGENT_APP_CLIENT_ID }}"), /vars\./));
  it("flags npx", () => fires(broken("run: agent-tsx agents/shared/resolve-config.ts", "run: npx tsx agents/shared/resolve-config.ts"), /npx/));
  it("flags a project npm install", () => fires(broken("run: /opt/agent-tools/finish-run.sh", "run: npm install"), /project npm install/));
  it("flags an agent script run without agent-tsx", () =>
    fires(broken("run: agent-tsx agents/shared/resolve-config.ts", "run: tsx agents/shared/resolve-config.ts"), /without agent-tsx/));
  it("flags another trigger", () => fires(broken("on:\n  workflow_call:", "on:\n  push:\n  workflow_call:"), /only trigger/));
  it("flags concurrency", () => fires(broken("permissions: {}\njobs:", "permissions: {}\nconcurrency: x\njobs:"), /concurrency/));
  it("flags a missing job", () => fires(broken("  publish:\n    needs: [prepare, agent]", "  other:\n    needs: [prepare, agent]"), /no publish job/));
  it("flags publish without always()", () => fires(broken("if: always()", "if: success()"), /always\(\)/));
  it("flags publish that doesn't need agent", () => fires(broken("needs: [prepare, agent]", "needs: [prepare]"), /must need prepare and agent/));
  it("flags a write permission", () => fires(broken("permissions: { contents: read }\n    steps:\n      - name: Check out the agent code\n        uses: actions/checkout@v7\n        with: { repository: \"${{ job.workflow_repository }}\", ref: \"${{ job.workflow_sha }}\", path: .agent-central, persist-credentials: false }\n      - name: Verify", "permissions: { contents: write }\n    steps:\n      - name: Check out the agent code\n        uses: actions/checkout@v7\n        with: { repository: \"${{ job.workflow_repository }}\", ref: \"${{ job.workflow_sha }}\", path: .agent-central, persist-credentials: false }\n      - name: Verify"), /contents: write is not allowed/));
  it("flags persisted checkout credentials", () => fires(broken("with: { persist-credentials: false }", "with: { ref: main }"), /persist-credentials/));
  it("flags agent code from the caller's ref", () =>
    fires(broken("ref: \"${{ job.workflow_sha }}\", path: .agent-central, persist-credentials: false }\n      - name: Check the agent secret", "ref: main, path: .agent-central, persist-credentials: false }\n      - name: Check the agent secret"), /job\.workflow_sha/));
  it("flags an App token in the agent job", () =>
    fires(broken("      - name: Install Claude Code\n", "      - name: Mint\n        uses: actions/create-github-app-token@v3\n      - name: Install Claude Code\n"), /agent: must hold no GitHub token/));
  it("flags a GitHub token in the agent job", () =>
    fires(broken("env: { CLAUDE_CODE_OAUTH_TOKEN:", "env: { GH_TOKEN: x, CLAUDE_CODE_OAUTH_TOKEN:"), /agent: must hold no GitHub token/));
  it("flags a secret held by a step other than the agent step", () =>
    fires(broken("env: { HAS_OPENCODE_API_KEY: \"${{ secrets.OPENCODE_API_KEY != '' }}\" }", "env: { OPENCODE_API_KEY: \"${{ secrets.OPENCODE_API_KEY }}\" }"),
      /"Check the agent secret" holds the secret OPENCODE_API_KEY; only the agent step may/));
  it("flags a missing harness secret check", () =>
    fires(broken("run: /opt/agent-tools/check-agent-secret.sh", "run: echo"), /must check the harness's secret before/));
  it("flags the harness secret check after the setup command", () =>
    fires(broken("run: /opt/agent-tools/check-agent-secret.sh", "run: echo")
      .replace("run: rm -rf .sandcastle/.env .claude", "run: rm -rf .sandcastle/.env .claude && /opt/agent-tools/check-agent-secret.sh"),
      /must check the harness's secret before/));
  it("flags another secret in the agent job", () =>
    fires(broken("run: agent-tsx agents/fixture/fixture.ts", "run: agent-tsx agents/fixture/fixture.ts\n        with: { x: \"${{ secrets.OTHER }}\" }"), /secrets\.OTHER/));
  it("flags a settings step that does not install repo-skills.json", () =>
    fires(broken("for file in agents-config.json repo-skills.json;", "for file in agents-config.json;"), /must install repo-skills\.json/));
  it("flags a missing settings clean-up", () => fires(broken("run: rm -rf .sandcastle/.env .claude", "run: echo"), /remove \.sandcastle/));
  it("flags Claude Code installed after setup", () =>
    fires(broken("npm install -g @anthropic-ai/claude-code@1.2.3 opencode-ai@4.5.6\n", "echo\n").replace("run: rm -rf .sandcastle/.env .claude", "run: rm -rf .sandcastle/.env .claude && npm install -g @anthropic-ai/claude-code@1.2.3"), /Claude Code before the setup/));
  it("flags claude-plugins", () =>
    fires(broken("opencode-ai@4.5.6\n", "opencode-ai@4.5.6 claude-plugins@0.2.0\n          claude-plugins install some/plugin < /dev/null\n"), /uses claude-plugins/));
  it("flags a missing plugin install", () =>
    fires(broken("      - name: Install plugins and skills\n        run: agent-tsx agents/shared/install-plugins.ts fixture\n", ""), /must install the plugins \(install-plugins\.ts\) after Install agent settings and before sudo is dropped/));
  it("flags the plugin install before the agent settings", () =>
    fires(broken("      - name: Install agent settings\n        run: for file in agents-config.json repo-skills.json; do sudo install \"$OUTPUT_DIR/$file\" \"$AGENTS_CONFIG_DIR/$file\"; done\n", "")
      .replace("      - name: Check required skills\n", "      - name: Install agent settings\n        run: for file in agents-config.json repo-skills.json; do sudo install \"$OUTPUT_DIR/$file\" \"$AGENTS_CONFIG_DIR/$file\"; done\n      - name: Check required skills\n"),
      /must install the plugins \(install-plugins\.ts\) after Install agent settings/));
  it("flags the plugin install after sudo is dropped", () =>
    fires(broken("      - name: Install plugins and skills\n        run: agent-tsx agents/shared/install-plugins.ts fixture\n", "")
      .replace("      - name: Project setup\n", "      - name: Install plugins and skills\n        run: agent-tsx agents/shared/install-plugins.ts fixture\n      - name: Project setup\n"),
      /must install the plugins \(install-plugins\.ts\) after Install agent settings and before sudo is dropped/));
  it("flags a missing required-skill check", () =>
    fires(broken("      - name: Check required skills\n        run: agent-tsx agents/shared/check-required-skills.ts fixture \"$HARNESS\"\n", ""), /must check the required skills/));
  it("flags the required-skill check before the plugin install", () =>
    fires(broken("      - name: Check required skills\n        run: agent-tsx agents/shared/check-required-skills.ts fixture \"$HARNESS\"\n", "")
      .replace("      - name: Install plugins and skills\n", "      - name: Check required skills\n        run: agent-tsx agents/shared/check-required-skills.ts fixture \"$HARNESS\"\n      - name: Install plugins and skills\n"),
      /must check the required skills \(check-required-skills\.ts\) after the plugin install/));
  it("flags the required-skill check after sudo is dropped", () =>
    fires(broken("      - name: Check required skills\n        run: agent-tsx agents/shared/check-required-skills.ts fixture \"$HARNESS\"\n", "")
      .replace("      - name: Project setup\n", "      - name: Check required skills\n        run: agent-tsx agents/shared/check-required-skills.ts fixture \"$HARNESS\"\n      - name: Project setup\n"),
      /must check the required skills \(check-required-skills\.ts\) after the plugin install and before sudo is dropped/));
  it("flags a plugin install for another prompt, or for none", () => {
    fires(broken("install-plugins.ts fixture\n", "install-plugins.ts plan\n"), /"Install plugins and skills" must run install-plugins\.ts fixture/);
    fires(broken("install-plugins.ts fixture\n", "install-plugins.ts\n"), /"Install plugins and skills" must run install-plugins\.ts fixture/);
  });
  it("flags a required-skill check of another prompt", () =>
    fires(broken("check-required-skills.ts fixture", "check-required-skills.ts plan"), /"Check required skills" must run check-required-skills\.ts fixture "\$HARNESS"/));
  it("flags an agent step that does not pin AGENT_PLUGINS_DIR", () => {
    fires(broken(", AGENT_PLUGINS_DIR: /opt/agent-plugins }", " }"), /agent: "Run" must set AGENT_PLUGINS_DIR: \/opt\/agent-plugins in its step env/);
    fires(broken("AGENT_PLUGINS_DIR: /opt/agent-plugins", "AGENT_PLUGINS_DIR: /tmp/plugins"), /agent: "Run" must set AGENT_PLUGINS_DIR: \/opt\/agent-plugins/);
  });
  it("flags each agent step that does not pin AGENT_PLUGINS_DIR when there is more than one", () =>
    fires(broken("        run: agent-tsx agents/fixture/fixture.ts\n", "        run: agent-tsx agents/fixture/fixture.ts\n      - name: Run again\n        run: agent-tsx agents/fixture/fixture.ts --second\n"),
      /agent: "Run again" must set AGENT_PLUGINS_DIR/));
  it("flags a plugin install with an if: or continue-on-error", () => {
    fires(broken("      - name: Install plugins and skills\n", "      - name: Install plugins and skills\n        if: env.PLUGINS != ''\n"),
      /"Install plugins and skills" gates the run and must not have an if:/);
    fires(broken("      - name: Install plugins and skills\n", "      - name: Install plugins and skills\n        continue-on-error: true\n"),
      /"Install plugins and skills" gates the run and must not set continue-on-error/);
  });
  it("flags a required-skill check with an if: or continue-on-error", () => {
    fires(broken("      - name: Check required skills\n", "      - name: Check required skills\n        if: always()\n"),
      /"Check required skills" gates the run and must not have an if:/);
    fires(broken("      - name: Check required skills\n", "      - name: Check required skills\n        continue-on-error: \${{ env.HARNESS == 'opencode' }}\n"),
      /"Check required skills" gates the run and must not set continue-on-error/);
  });
  it("still allows the opencode config step's if:", () =>
    assert.deepEqual(checkCalledWorkflow("fixture", broken("      - name: Write opencode config\n", "      - name: Write opencode config\n        if: env.HARNESS == 'opencode'\n")), []));
  it("flags the opencode config written before the plugin install", () =>
    fires(broken("      - name: Write opencode config\n        run: agent-tsx agents/shared/opencode-config.ts \"$RUNNER_TEMP/opencode.json\"\n", "")
      .replace("      - name: Check out brain tools\n", "      - name: Write opencode config\n        run: agent-tsx agents/shared/opencode-config.ts \"$RUNNER_TEMP/opencode.json\"\n      - name: Check out brain tools\n"),
      /"Write opencode config" writes the opencode config before the plugin install/));
  it("flags the brain checkout after the plugin install", () =>
    fires(broken("      - name: Install plugins and skills\n        run: agent-tsx agents/shared/install-plugins.ts fixture\n", "")
      .replace("      - name: Check out brain tools\n", "      - name: Install plugins and skills\n        run: agent-tsx agents/shared/install-plugins.ts fixture\n      - name: Check out brain tools\n"),
      /"Check out brain tools" must check out the brain tools before the plugin install/));
  it("flags a removal step that keeps ~/.claude/skills", () =>
    fires(broken(' "$HOME/.claude/skills"', ""), /"Remove repo-supplied agent settings" must remove "\$HOME\/\.claude\/skills"/));
  it("flags a removal step that keeps ~/.claude/settings.json or ~/.claude/plugins", () => {
    fires(broken(' "$HOME/.claude/settings.json"', ""), /must remove "\$HOME\/\.claude\/settings\.json"/);
    fires(broken(' "$HOME/.claude/plugins"', ""), /must remove "\$HOME\/\.claude\/plugins"/);
  });
  it("flags a removal step that keeps ~/.agents/skills", () =>
    fires(broken(' "$HOME/.agents/skills"', ""), /must remove "\$HOME\/\.agents\/skills"/));
  it("flags a removal step that keeps the workspace .agents/skills", () =>
    fires(broken('"$HOME/.agents/skills" .agents/skills', '"$HOME/.agents/skills"'), /must remove \.agents\/skills/));
  it("flags a global npm install without an exact version", () =>
    fires(broken("opencode-ai@4.5.6", "opencode-ai"), /installs opencode-ai without an exact version/));
  it("flags a global npm install of a version range", () =>
    fires(broken("@anthropic-ai/claude-code@1.2.3 ", "@anthropic-ai/claude-code@^1.2.3 "), /installs @anthropic-ai\/claude-code@\^1\.2\.3 without an exact version/));
  it("flags a third-party checkout at a branch", () =>
    fires(broken("ref: 9577f728eee4990f0248ae0d675e11ede92d8149", "ref: main"), /checkout "Check out brain tools" of mindmuxai\/brain\.md must pin ref to a full commit SHA/));
  it("flags a missing sudo drop", () =>
    fires(broken("      - name: Drop sudo\n        run: |\n          sudo find /etc/sudoers.d -type f -delete\n          if sudo -n true; then exit 1; fi\n", ""), /must drop sudo before the setup command/));
  it("flags sudo dropped after the setup command", () =>
    fires(broken("      - name: Drop sudo\n        run: |\n          sudo find /etc/sudoers.d -type f -delete\n          if sudo -n true; then exit 1; fi\n", "")
      .replace("      - name: Remove repo-supplied agent settings\n", "      - name: Drop sudo\n        run: |\n          sudo find /etc/sudoers.d -type f -delete\n          if sudo -n true; then exit 1; fi\n      - name: Remove repo-supplied agent settings\n"),
      /must drop sudo before the setup command/));
  it("flags sudo used after it was dropped", () =>
    fires(broken("run: rm -rf .sandcastle/.env .claude", "run: sudo rm -rf .sandcastle/.env .claude"), /"Remove repo-supplied agent settings" uses sudo after it was dropped/));
  it("flags the setup command in prepare", () =>
    fires(broken("run: agent-tsx agents/shared/resolve-config.ts", "env: { SETUP: \"${{ steps.config.outputs.setup }}\" }\n        run: bash -c \"$SETUP\""), /prepare: must not run the consumer setup/));
  it("flags consumer code in publish", () => fires(broken("run: /opt/agent-tools/finish-run.sh", "run: ./scripts/post.sh"), /publish: step "Finish" runs code from the consumer/));
  it("flags the runner context in job env", () =>
    fires(broken("    needs: prepare\n    runs-on: ubuntu-latest", "    needs: prepare\n    runs-on: ubuntu-latest\n    env: { OUTPUT_DIR: \"${{ runner.temp }}/out\" }"), /runner context/));
  it("flags a missing author permission check", () =>
    fires(broken("collaborators/$AUTHOR/permission", "users/$AUTHOR"), /must check the issue author's repo permission/));
  it("flags author_association", () =>
    fires(broken("run: gh api", "if: github.event.issue.author_association == 'MEMBER'\n        run: gh api"), /author_association/));
  it("flags a missing fork gate", () => fires(broken(" || github.event.action == 'labeled'", ""), /refuse fork PRs/));
  it("flags a publish job that doesn't verify the prepare files", () =>
    fires(broken("run: /opt/agent-tools/handoff.sh verify", "run: echo"), /no step runs handoff\.sh verify/));
  it("flags a publish job that doesn't check the agent output", () =>
    fires(broken("publish-checks.ts outputs fixture", "publish-checks.ts outputs other"), /no step runs publish-checks\.ts outputs fixture/));
  it("flags the output check before verification", () =>
    fires(broken("      - name: Verify\n        run: /opt/agent-tools/handoff.sh verify \"$RUNNER_TEMP/prepare\" \"$DIGEST\"\n", "")
      .replace("      - name: Finish\n", "      - name: Verify\n        run: /opt/agent-tools/handoff.sh verify \"$RUNNER_TEMP/prepare\" \"$DIGEST\"\n      - name: Finish\n"),
      /must run after handoff\.sh verify/));
  it("flags a push before the agent output is checked", () =>
    fires(broken("      - name: Check the agent output\n        run: agent-tsx agents/shared/publish-checks.ts outputs fixture\n", "")
      .replace("      - name: Finish\n", "      - name: Check the agent output\n        run: agent-tsx agents/shared/publish-checks.ts outputs fixture\n      - name: Finish\n"),
      /runs push-bundle\.sh before the agent output is verified and checked/));
  it("flags a push without the fence", () => fires(broken("env: { FENCE: feature-map }", "env: {}"), /must set FENCE: feature-map/));
  it("flags a push without BASE_SHA", () =>
    fires(broken("BASE_SHA=$(git rev-parse --verify refs/remotes/origin/main)", "true"), /must set BASE_SHA/));
  it("flags an agent output download that always continues on error", () =>
    fires(broken("continue-on-error: ${{ needs.agent.result != 'success' }}", "continue-on-error: true"), /only continue on error when the agent did not succeed/));
});

describe("checkWrapper", () => {
  const fires = (text: string, pattern: RegExp) =>
    assert.match(checkWrapper("agent-fixture.yaml", text).join("\n"), pattern);

  it("passes the valid fixture", () => assert.deepEqual(checkWrapper("agent-fixture.yaml", WRAPPER), []));
  it("flags secrets: inherit", () =>
    fires(broken("secrets:\n      AGENT_APP_PRIVATE_KEY: \"${{ secrets.AGENT_APP_PRIVATE_KEY }}\"\n      CLAUDE_CODE_OAUTH_TOKEN: \"${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}\"\n      OPENCODE_API_KEY: \"${{ secrets.OPENCODE_API_KEY }}\"", "secrets: inherit", WRAPPER), /not inherit/));
  it("flags a missing client id", () => fires(broken("with: { app-client-id: \"${{ vars.AGENT_APP_CLIENT_ID }}\" }", "with: {}", WRAPPER), /app-client-id/));
  it("flags missing concurrency", () => fires(broken("    concurrency: { group: fixture, cancel-in-progress: false }\n", "", WRAPPER), /concurrency/));
  it("flags extra permissions", () => fires(broken("permissions: { contents: read }", "permissions: { contents: write }", WRAPPER), /contents: read/));
  it("allows a wrapper without OPENCODE_API_KEY", () =>
    assert.deepEqual(checkWrapper("agent-fixture.yaml", broken("      OPENCODE_API_KEY: \"${{ secrets.OPENCODE_API_KEY }}\"\n", "", WRAPPER)), []));
  it("flags another secret in a wrapper", () =>
    fires(broken("      OPENCODE_API_KEY:", "      OTHER: x\n      OPENCODE_API_KEY:", WRAPPER), /and no other secret/));
  it("allows an author-gated wrapper without if:", () =>
    assert.deepEqual(checkWrapper("agent-fixture.yaml", broken("    if: github.event.label.name == 'agent:fixture'\n", "", WRAPPER)), []));
});
