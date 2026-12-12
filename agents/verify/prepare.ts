// Works out which acceptance criteria this verify run checks, before the agent step.
// Runs with GH_TOKEN after fetch-context.ts; writes verify_plan.json and, under Actions,
// `run_agent=true|false` to GITHUB_OUTPUT so the agent step is skipped when nothing needs it.
// Usage: npx tsx .sandcastle/agents-workflow/verify/prepare.ts
import * as fs from "node:fs";
import { fail, readContextFile, required, writeText } from "../shared/common";
import { parseAcceptanceCriteria } from "../shared/acceptance-criteria";
import { PR_CONTEXT_FILE, type PullRequestData } from "../shared/review-context";
import {
  criterionHash,
  findGapComments,
  openGapsByHash,
  renderChecklist,
  selectCriteria,
} from "../shared/verify-comments";
import { botLogin, listPrComments } from "./github";
import { CHECKLIST_FILE, writePlan, type VerifyPlan } from "./plan";

/** One-line excerpt of what an open gap comment said was missing. */
const missingFrom = (body: string): string =>
  body.match(/\*\*What's missing\*\*[^:]*:\s*(.*)/)?.[1]?.trim() ?? "see the earlier gap comment";

const PR_NUMBER = required("PR_NUMBER");
const APP_SLUG = required("APP_SLUG");

try {
  const raw = readContextFile(PR_CONTEXT_FILE);
  if (!raw) {
    throw new Error(`${PR_CONTEXT_FILE} not found in OUTPUT_DIR; the fetch-context step must run first`);
  }
  const context = JSON.parse(raw) as PullRequestData;

  let plan: VerifyPlan;
  if (!context.issueNumber) {
    plan = {
      mode: "none",
      issueNumber: "",
      reason: "Nothing to verify: the PR body links no issue (`Closes #N`).",
      totalCriteria: 0,
      criteria: [],
      done: [],
    };
  } else {
    const all = parseAcceptanceCriteria(context.issueBody ?? "");
    if (all.length === 0) {
      plan = {
        mode: "fallback",
        issueNumber: context.issueNumber,
        reason: "",
        totalCriteria: 0,
        criteria: [],
        done: [],
      };
    } else {
      const openGaps = openGapsByHash(
        findGapComments(listPrComments(PR_NUMBER), botLogin(APP_SLUG)),
      );
      const selected = selectCriteria(all, openGaps);
      plan = {
        mode: selected.length > 0 ? "criteria" : "none",
        issueNumber: context.issueNumber,
        reason:
          selected.length > 0
            ? ""
            : `Nothing to verify: all ${all.length} criteria on #${context.issueNumber} are ticked with no open gaps.`,
        totalCriteria: all.length,
        criteria: selected.map((c) => {
          const gap = openGaps.get(criterionHash(c.key));
          return {
            id: c.id,
            key: c.key,
            text: c.text,
            checked: c.checked,
            ...(gap ? { openGap: missingFrom(gap.body) } : {}),
          };
        }),
        done: all
          .filter((c) => !selected.includes(c))
          .map((c) => ({ id: c.id, text: c.text })),
      };
    }
  }

  writePlan(plan);

  // The status comment lists the criteria as soon as they are chosen; publish.ts fills in
  // the verdicts when the agent finishes.
  if (plan.criteria.length + plan.done.length > 0) {
    const rows = [
      ...plan.criteria.map((c) => ({ id: c.id, overview: c.text, mark: "pending" as const })),
      ...plan.done.map((c) => ({ id: c.id, overview: c.text, mark: "done" as const })),
    ].sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)));
    writeText(CHECKLIST_FILE, renderChecklist(`**Acceptance criteria of #${plan.issueNumber}**`, rows));
  } else if (plan.mode === "fallback") {
    writeText(
      CHECKLIST_FILE,
      `**Acceptance criteria of #${plan.issueNumber}**\n\n⏳ The issue has no acceptance-criteria checkboxes; the agent is working them out from the ticket.`,
    );
  }
  const runAgent = plan.mode !== "none";
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `run_agent=${runAgent}\n`);
  }
  console.log(
    plan.mode === "criteria"
      ? `Verifying ${plan.criteria.length} of ${plan.totalCriteria} criteria.`
      : plan.mode === "fallback"
        ? "No acceptance-criteria section in the issue; the agent will find or infer criteria."
        : plan.reason,
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
