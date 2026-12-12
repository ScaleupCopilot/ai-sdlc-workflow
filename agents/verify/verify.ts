// Runs the verify agent on the criteria prepare.ts chose. Has no GitHub token: it reads
// verify_plan.json and pr_context.json, and writes verify_result.json and the issue ledger for
// publish.ts to post.
import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import {
  asArray,
  asRecord,
  asString,
  claudeAgent,
  fail,
  required,
  standardSchema,
  writeJson,
  writeText,
} from "../shared/common";
import { loadPullRequestContext } from "../shared/review-context";
import { runWithExtraction } from "../shared/run-with-extraction";
import { ledgerMarker, type GapFix } from "../shared/verify-comments";
import {
  LEDGER_FILE,
  readPlan,
  RESULT_FILE,
  type CriterionStatus,
  type CriterionVerdict,
  type PlannedCriterion,
  type VerifyPlan,
  type VerifyResult,
} from "./plan";

const STATUS_VALUES: readonly CriterionStatus[] = ["pass", "fail", "uncertain"];

const asStatus = (value: unknown): CriterionStatus => {
  if (typeof value === "string" && (STATUS_VALUES as readonly string[]).includes(value)) {
    return value as CriterionStatus;
  }
  throw new Error(
    `criterion status must be one of ${STATUS_VALUES.join(" | ")}, got ${JSON.stringify(value)}`,
  );
};

/** A failed criterion must say how to fix it: that becomes the PR comment the fix agent acts on. */
const parseFix = (value: unknown, id: string): GapFix => {
  const record = asRecord(value, `fix for failed criterion ${id}`);
  return {
    missing: asString(record.missing, `fix.missing for ${id}`),
    where: asString(record.where, `fix.where for ${id}`),
    change: asString(record.change, `fix.change for ${id}`),
    confirm: asString(record.confirm, `fix.confirm for ${id}`),
  };
};

const parseVerdict = (value: unknown): CriterionVerdict => {
  const record = asRecord(value, "criterion");
  const id = asString(record.id, "criterion id");
  const status = asStatus(record.status);
  const evidence = asString(record.evidence, "criterion evidence");
  return {
    id,
    text: asString(record.text, "criterion text"),
    status,
    evidence,
    // Optional so a missing brief doesn't fail a long run; the checklist clips the evidence.
    brief: typeof record.brief === "string" && record.brief.trim() ? record.brief.trim() : evidence,
    ...(status === "fail" ? { fix: parseFix(record.fix, id) } : {}),
  };
};

const verifyOutputSchema = standardSchema<VerifyResult>((value) => {
  const record = asRecord(value, "verify output");
  const criteria = asArray(record.criteria, "criteria").map(parseVerdict);
  if (criteria.length === 0) {
    throw new Error("criteria must list at least one acceptance criterion");
  }
  return { summary: asString(record.summary, "summary"), criteria };
});

/** Lists the planned criteria for the prompt, or explains that there are none. */
const renderCriteriaList = (plan: VerifyPlan): string => {
  if (plan.mode !== "criteria") {
    return "(The workflow found no acceptance-criteria section in the linked issue body.)";
  }
  const lines = plan.criteria.map((c) => {
    const state = c.checked ? "ticked" : "unticked";
    const gap = c.openGap ? `; an earlier run found it not met: ${c.openGap}` : "";
    return `- \`${c.id}\` (${state}${gap}): ${c.text}`;
  });
  return [
    `Verify these ${plan.criteria.length} of the issue's ${plan.totalCriteria} criteria (the rest are already done):`,
    "",
    ...lines,
  ].join("\n");
};

/**
 * Lines the agent's verdicts up with the planned criteria: planned order and text, unknown ids
 * dropped, missing ones reported as uncertain. In fallback mode the agent's own list stands.
 */
const alignWithPlan = (output: VerifyResult, planned: readonly PlannedCriterion[]): VerifyResult => {
  if (planned.length === 0) return output;

  const byId = new Map(output.criteria.map((c) => [c.id, c]));
  const unknown = output.criteria.filter((c) => !planned.some((p) => p.id === c.id));
  if (unknown.length > 0) {
    console.warn(`Ignoring verdicts for criteria not in the plan: ${unknown.map((c) => c.id).join(", ")}.`);
  }

  return {
    summary: output.summary,
    criteria: planned.map((p): CriterionVerdict => {
      const verdict = byId.get(p.id);
      return verdict
        ? { ...verdict, text: p.text }
        : {
            id: p.id,
            text: p.text,
            status: "uncertain",
            evidence: "Not assessed by the agent.",
            brief: "Not assessed by the agent.",
          };
    }),
  };
};

const STATUS_LABEL: Record<CriterionStatus, string> = {
  pass: "✅ Pass",
  fail: "❌ Fail",
  uncertain: "❓ Uncertain",
};

/** Make a value safe to drop into a single markdown table cell. */
const cell = (value: string): string => value.replace(/\|/g, "\\|").replace(/\r?\n+/g, " ").trim();

/** The ledger: one comment per PR on the linked issue, updated in place each run. A report only. */
const renderLedger = (
  result: VerifyResult,
  plan: VerifyPlan,
  prNumber: string,
  shortSha: string,
): string => {
  const counts = { pass: 0, fail: 0, uncertain: 0 };
  for (const c of result.criteria) counts[c.status] += 1;

  const scope =
    plan.mode === "criteria"
      ? `Checked ${result.criteria.length} of ${plan.totalCriteria} acceptance criteria against PR #${prNumber} at \`${shortSha}\`${
          result.criteria.length < plan.totalCriteria ? " (the others were already ticked with no open gap)" : ""
        }.`
      : `Checked PR #${prNumber} at \`${shortSha}\` against criteria taken from this ticket.`;
  const rows = result.criteria
    .map((c) => `| ${cell(c.id)} | ${cell(c.text)} | ${STATUS_LABEL[c.status]} | ${cell(c.evidence)} |`)
    .join("\n");

  return [
    ledgerMarker(prNumber),
    `## 🔎 Ticket Verification — PR #${prNumber}`,
    "",
    scope,
    "",
    "| # | Criterion | Status | Evidence |",
    "| --- | --- | --- | --- |",
    rows,
    "",
    `**This run:** ${counts.pass} passed · ${counts.fail} failed · ${counts.uncertain} uncertain.`,
    plan.mode === "criteria"
      ? `Passed criteria are ticked above; each failed one has its own comment on PR #${prNumber} to act on. This report is updated on each verify run.`
      : `These criteria aren't checkboxes in this issue, so nothing is ticked; each failed one has its own comment on PR #${prNumber} to act on. This report is updated on each verify run.`,
    "",
  ].join("\n");
};

const PR_NUMBER = required("PR_NUMBER");
const BRANCH = required("BRANCH");
const BRANCH_HEAD_SHA = required("BRANCH_HEAD_SHA");

try {
  const plan = readPlan();
  if (plan.mode === "none") {
    console.log(plan.reason);
    process.exit(0);
  }
  const context = loadPullRequestContext();

  const run = await runWithExtraction({
    name: `verify-pr-${PR_NUMBER}`,
    agent: claudeAgent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: path.join(import.meta.dirname, "prompt.md"),
    promptArgs: {
      PR_NUMBER,
      BRANCH,
      PR_TITLE: context.prTitle,
      ISSUE_NUMBER: context.issueNumber || "(none)",
      ISSUE_TITLE: context.issueTitle || "(no linked issue)",
      LINKED_ISSUE: context.linkedIssue,
      DIFF_TO_MAIN: context.diff,
      CRITERIA: renderCriteriaList(plan),
    },
    output: sandcastle.Output.object({ tag: "output", schema: verifyOutputSchema }),
    extractionPrompt: fs.readFileSync(path.join(import.meta.dirname, "extraction.md"), "utf8"),
  });

  const result = alignWithPlan(run.output, plan.criteria);
  writeJson(RESULT_FILE, result);
  writeText(LEDGER_FILE, renderLedger(result, plan, PR_NUMBER, BRANCH_HEAD_SHA.slice(0, 7)));

  // The summary describes how the run went; it goes to the run log, not the PR.
  console.log(result.summary.trim());
  const count = (status: CriterionStatus) => result.criteria.filter((c) => c.status === status).length;
  console.log(
    `Verification complete: ${count("pass")} passed · ${count("fail")} failed · ${count("uncertain")} uncertain.`,
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
