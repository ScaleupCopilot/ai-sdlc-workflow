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
  writeText,
} from "../shared/common";
import { loadPullRequestContext } from "../shared/review-context";
import { runWithExtraction } from "../shared/run-with-extraction";

/** The verdict the agent reached for one acceptance criterion. */
type CriterionStatus = "pass" | "fail" | "uncertain";

/** One enumerated acceptance criterion assessed against the PR diff. */
interface Criterion {
  /** "AC1", "AC2", … for acceptance-criteria items, in order; "C1", … when inferred. */
  readonly id: string;
  /** For AC ids, the checkbox item's first line verbatim (used to find it in the issue). */
  readonly text: string;
  readonly status: CriterionStatus;
  /** Why the agent reached this verdict: files, behaviour, or tests. */
  readonly evidence: string;
}

interface VerifyOutput {
  /** 1-2 paragraph overview; flags when criteria were inferred. */
  readonly summary: string;
  readonly criteria: readonly Criterion[];
}

const STATUS_VALUES: readonly CriterionStatus[] = ["pass", "fail", "uncertain"];

const asStatus = (value: unknown): CriterionStatus => {
  if (
    typeof value === "string" &&
    (STATUS_VALUES as readonly string[]).includes(value)
  ) {
    return value as CriterionStatus;
  }
  throw new Error(
    `criterion status must be one of ${STATUS_VALUES.join(" | ")}, got ${JSON.stringify(value)}`,
  );
};

const parseCriterion = (value: unknown): Criterion => {
  const record = asRecord(value, "criterion");
  return {
    id: asString(record.id, "criterion id"),
    text: asString(record.text, "criterion text"),
    status: asStatus(record.status),
    evidence: asString(record.evidence, "criterion evidence"),
  };
};

const verifyOutputSchema = standardSchema<VerifyOutput>((value) => {
  const record = asRecord(value, "verify output");
  const criteria = asArray(record.criteria, "criteria").map(parseCriterion);
  if (criteria.length === 0) {
    throw new Error("criteria must list at least one acceptance criterion");
  }
  return {
    summary: asString(record.summary, "summary"),
    criteria,
  };
});

const STATUS_LABEL: Record<CriterionStatus, string> = {
  pass: "✅ Pass",
  fail: "❌ Fail",
  uncertain: "❓ Uncertain",
};

/** Make a value safe to drop into a single markdown table cell. */
const cell = (value: string): string =>
  value.replace(/\|/g, "\\|").replace(/\r?\n+/g, " ").trim();

/** Renders the pass/fail ledger the workflow posts as a PR comment. */
const renderLedger = (
  output: VerifyOutput,
  issueNumber: string,
  issueTitle: string,
): string => {
  const counts = { pass: 0, fail: 0, uncertain: 0 };
  for (const criterion of output.criteria) {
    counts[criterion.status] += 1;
  }

  const ticket = issueNumber
    ? `ticket #${issueNumber}${issueTitle ? ` — ${issueTitle}` : ""}`
    : "the linked ticket";

  const rows = output.criteria
    .map(
      (criterion) =>
        `| ${cell(criterion.id)} | ${cell(criterion.text)} | ${STATUS_LABEL[criterion.status]} | ${cell(criterion.evidence)} |`,
    )
    .join("\n");

  return [
    "## 🔎 Ticket Verification",
    "",
    `Checked the PR against each acceptance criterion of ${ticket}.`,
    "",
    output.summary.trim(),
    "",
    "| # | Criterion | Status | Evidence |",
    "| --- | --- | --- | --- |",
    rows,
    "",
    `**Verdict:** ${counts.pass} passed · ${counts.fail} failed · ${counts.uncertain} uncertain.`,
    "",
  ].join("\n");
};

const PR_NUMBER = required("PR_NUMBER");
const BRANCH = required("BRANCH");

try {
  const context = loadPullRequestContext();

  const result = await runWithExtraction({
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
    },
    output: sandcastle.Output.object({
      tag: "output",
      schema: verifyOutputSchema,
    }),
    extractionPrompt: fs.readFileSync(
      path.join(import.meta.dirname, "extraction.md"),
      "utf8",
    ),
  });

  const hasFailure = result.output.criteria.some(
    (criterion) => criterion.status === "fail",
  );

  writeText(
    "comment.md",
    renderLedger(result.output, context.issueNumber, context.issueTitle),
  );
  writeText("verdict.txt", hasFailure ? "fail" : "pass");

  const failing = result.output.criteria
    .filter((criterion) => criterion.status === "fail")
    .map((criterion) => criterion.id);
  writeText("failing_criteria.txt", failing.join(", "));

  // Surfaced in the ✅ status line so a pass with unconfirmed criteria does not read as a
  // clean bill of health without opening the ledger.
  const uncertain = result.output.criteria
    .filter((criterion) => criterion.status === "uncertain")
    .map((criterion) => criterion.id);
  writeText("uncertain_criteria.txt", uncertain.join(", "));

  console.log("Verification complete.");
  console.log(`Criteria: ${result.output.criteria.length}.`);
  console.log(`Verdict: ${hasFailure ? "fail" : "pass"}.`);
  if (failing.length > 0) {
    console.log(`Failing criteria: ${failing.join(", ")}.`);
  }
  if (uncertain.length > 0) {
    console.log(`Uncertain criteria: ${uncertain.join(", ")}.`);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
