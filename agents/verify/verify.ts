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
import {
  parseAcceptanceCriteria,
  VERIFY_TICKS_FILE,
  type AcceptanceCriterion,
} from "../shared/acceptance-criteria";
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

/** Lists the parsed criteria for the prompt, or explains that there are none. */
const renderCriteriaList = (criteria: readonly AcceptanceCriterion[]): string =>
  criteria.length === 0
    ? "(The workflow found no acceptance-criteria section in the linked issue body.)"
    : criteria
        .map(
          (criterion) =>
            `- \`${criterion.id}\` (${criterion.checked ? "already ticked" : "unticked"}): ${criterion.text}`,
        )
        .join("\n");

/**
 * Lines the agent's verdicts up with the parsed criteria: parsed order and text, unknown ids
 * dropped, missing ones reported as uncertain. With no parsed criteria the agent's own list stands.
 */
const alignWithParsed = (
  output: VerifyOutput,
  parsed: readonly AcceptanceCriterion[],
): VerifyOutput => {
  if (parsed.length === 0) return output;

  const byId = new Map(output.criteria.map((criterion) => [criterion.id, criterion]));
  const unknown = output.criteria.filter(
    (criterion) => !parsed.some((p) => p.id === criterion.id),
  );
  if (unknown.length > 0) {
    console.warn(
      `Ignoring verdicts for criteria not in the issue: ${unknown.map((c) => c.id).join(", ")}.`,
    );
  }

  return {
    summary: output.summary,
    criteria: parsed.map((p): Criterion => {
      const verdict = byId.get(p.id);
      return verdict
        ? { ...verdict, text: p.text }
        : { id: p.id, text: p.text, status: "uncertain", evidence: "Not assessed by the agent." };
    }),
  };
};

const PR_NUMBER = required("PR_NUMBER");
const BRANCH = required("BRANCH");

try {
  const context = loadPullRequestContext();
  const parsedCriteria = parseAcceptanceCriteria(context.issueBody);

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
      CRITERIA: renderCriteriaList(parsedCriteria),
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
  const result = { output: alignWithParsed(run.output, parsedCriteria) };

  // Only criteria parsed from the issue body can be ticked there; inferred ones cannot.
  const passedIds = new Set(
    result.output.criteria
      .filter((criterion) => criterion.status === "pass")
      .map((criterion) => criterion.id),
  );
  writeJson(VERIFY_TICKS_FILE, {
    issueNumber: context.issueNumber,
    keys: parsedCriteria.filter((c) => passedIds.has(c.id)).map((c) => c.key),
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
