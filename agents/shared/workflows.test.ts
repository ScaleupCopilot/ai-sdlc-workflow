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
}> = {
  explore: { wrapper: "agent-explore.yaml" },
  review: { wrapper: "agent-review.yaml" },
  verify: { wrapper: "agent-verify.yaml", forkGate: true },
  "implement-pr": { wrapper: "agent-implement-pr.yaml" },
  "update-branch": { wrapper: "agent-update-branch.yaml", baseSha: true },
  implement: { wrapper: "agent-implement.yaml" },
  "bug-fix": { wrapper: "agent-bug-fix.yaml" },
  triage: { wrapper: "agent-triage.yaml", authorGate: true },
  "feature-map": { wrapper: null, forkGate: true, fence: "feature-map" },
};

/** The fixture agent the rule tests below use; never a real workflow. */
const FIXTURES: typeof EXPECTED = {
  fixture: { wrapper: "agent-fixture.yaml", forkGate: true, authorGate: true, fence: "feature-map", baseSha: true },
};
const rules = (agent: string) => EXPECTED[agent] ?? FIXTURES[agent];

/** What every job of every called workflow may ask of github.token. The App token does the writes. */
const ALLOWED_PERMISSIONS: Record<string, string> = { contents: "read", "pull-requests": "read" };

const ALLOWED_AGENT_SECRETS = new Set(["CLAUDE_CODE_OAUTH_TOKEN"]);

const CENTRAL_REPOSITORY = "${{ job.workflow_repository }}";
const CENTRAL_REF = "${{ job.workflow_sha }}";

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
      if (step.uses?.startsWith("actions/checkout@")) {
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
    if (cleanIndex < 0 || cleanIndex > runIndex || cleanIndex < setupIndex) {
      problems.push("agent: must remove .sandcastle/.env and .claude after setup and before the agent runs");
    }
    const claudeIndex = steps.findIndex((step) => step.run?.includes("@anthropic-ai/claude-code"));
    if (claudeIndex < 0 || (setupIndex >= 0 && claudeIndex > setupIndex)) {
      problems.push("agent: must install Claude Code before the setup command");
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
    const match = job.uses?.match(/^\.\/\.github\/workflows\/([\w-]+)\.yaml$/);
    if (!match) continue;
    const agent = match[1];
    if (job.secrets === "inherit") problems.push(`${name}: must pass secrets by name, not inherit`);
    const secrets = Object.keys((job.secrets as Record<string, unknown>) ?? {}).sort().join();
    if (secrets !== "AGENT_APP_PRIVATE_KEY,CLAUDE_CODE_OAUTH_TOKEN") problems.push(`${name}: must pass exactly the two agent secrets`);
    if (job.with?.["app-client-id"] === undefined) problems.push(`${name}: must pass app-client-id`);
    if (job.concurrency === undefined) problems.push(`${name}: must set concurrency`);
    if (!job.if) problems.push(`${name}: must gate on its trigger with if:`);
    if (JSON.stringify(job.permissions) !== JSON.stringify({ contents: "read" })) {
      problems.push(`${name}: permissions must be exactly contents: read`);
    }
    if (rules(agent)?.authorGate && !/author_association/.test(job.if ?? "")) {
      problems.push(`${name}: must only run for issues from owners, members and collaborators`);
    }
    if (rules(agent) && rules(agent).wrapper !== file) problems.push(`${name}: ${file} is not the expected wrapper for ${agent}`);
  }
  return problems;
};

const read = (file: string) => fs.readFileSync(path.join(WORKFLOWS, file), "utf8");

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
      CLAUDE_CODE_OAUTH_TOKEN: { required: true }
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
  agent:
    needs: prepare
    runs-on: ubuntu-latest
    permissions: { contents: read }
    steps:
      - name: Check out the agent code
        uses: actions/checkout@v7
        with: { repository: "\${{ job.workflow_repository }}", ref: "\${{ job.workflow_sha }}", path: .agent-central, persist-credentials: false }
      - name: Install Claude Code
        run: npm install -g @anthropic-ai/claude-code
      - name: Check out
        uses: actions/checkout@v7
        with: { persist-credentials: false }
      - name: Project setup
        env: { SETUP: "\${{ needs.prepare.outputs.setup }}" }
        run: bash -c "$SETUP"
      - name: Remove repo-supplied agent settings
        run: rm -rf .sandcastle/.env .claude
      - name: Run
        env: { CLAUDE_CODE_OAUTH_TOKEN: "\${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}" }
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
    if: github.event.label.name == 'agent:fixture' && contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.issue.author_association)
    concurrency: { group: fixture, cancel-in-progress: false }
    permissions: { contents: read }
    uses: ./.github/workflows/fixture.yaml
    with: { app-client-id: "\${{ vars.AGENT_APP_CLIENT_ID }}" }
    secrets:
      AGENT_APP_PRIVATE_KEY: "\${{ secrets.AGENT_APP_PRIVATE_KEY }}"
      CLAUDE_CODE_OAUTH_TOKEN: "\${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}"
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
    fires(broken("ref: \"${{ job.workflow_sha }}\", path: .agent-central, persist-credentials: false }\n      - name: Install", "ref: main, path: .agent-central, persist-credentials: false }\n      - name: Install"), /job\.workflow_sha/));
  it("flags an App token in the agent job", () =>
    fires(broken("      - name: Install Claude Code\n", "      - name: Mint\n        uses: actions/create-github-app-token@v3\n      - name: Install Claude Code\n"), /agent: must hold no GitHub token/));
  it("flags a GitHub token in the agent job", () =>
    fires(broken("env: { CLAUDE_CODE_OAUTH_TOKEN:", "env: { GH_TOKEN: x, CLAUDE_CODE_OAUTH_TOKEN:"), /agent: must hold no GitHub token/));
  it("flags another secret in the agent job", () =>
    fires(broken("run: agent-tsx agents/fixture/fixture.ts", "run: agent-tsx agents/fixture/fixture.ts\n        with: { x: \"${{ secrets.OTHER }}\" }"), /secrets\.OTHER/));
  it("flags a missing settings clean-up", () => fires(broken("run: rm -rf .sandcastle/.env .claude", "run: echo"), /remove \.sandcastle/));
  it("flags Claude Code installed after setup", () =>
    fires(broken("run: npm install -g @anthropic-ai/claude-code", "run: echo").replace("run: rm -rf .sandcastle/.env .claude", "run: rm -rf .sandcastle/.env .claude && npm install -g @anthropic-ai/claude-code"), /Claude Code before the setup/));
  it("flags the setup command in prepare", () =>
    fires(broken("run: agent-tsx agents/shared/resolve-config.ts", "env: { SETUP: \"${{ steps.config.outputs.setup }}\" }\n        run: bash -c \"$SETUP\""), /prepare: must not run the consumer setup/));
  it("flags consumer code in publish", () => fires(broken("run: /opt/agent-tools/finish-run.sh", "run: ./scripts/post.sh"), /publish: step "Finish" runs code from the consumer/));
  it("flags the runner context in job env", () =>
    fires(broken("    needs: prepare\n    runs-on: ubuntu-latest", "    needs: prepare\n    runs-on: ubuntu-latest\n    env: { OUTPUT_DIR: \"${{ runner.temp }}/out\" }"), /runner context/));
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
    fires(broken("secrets:\n      AGENT_APP_PRIVATE_KEY: \"${{ secrets.AGENT_APP_PRIVATE_KEY }}\"\n      CLAUDE_CODE_OAUTH_TOKEN: \"${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}\"", "secrets: inherit", WRAPPER), /not inherit/));
  it("flags a missing client id", () => fires(broken("with: { app-client-id: \"${{ vars.AGENT_APP_CLIENT_ID }}\" }", "with: {}", WRAPPER), /app-client-id/));
  it("flags missing concurrency", () => fires(broken("    concurrency: { group: fixture, cancel-in-progress: false }\n", "", WRAPPER), /concurrency/));
  it("flags extra permissions", () => fires(broken("permissions: { contents: read }", "permissions: { contents: write }", WRAPPER), /contents: read/));
  it("flags a missing author gate", () =>
    fires(broken(" && contains(fromJSON('[\"OWNER\",\"MEMBER\",\"COLLABORATOR\"]'), github.event.issue.author_association)", "", WRAPPER), /owners, members and collaborators/));
});
