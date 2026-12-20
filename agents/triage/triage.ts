// Runs the two triage agent calls (format+label, then dedupe) with no GitHub token: it reads the
// context files prepare.ts wrote and writes triage_result.json for publish.ts to act on.
//   1. format — reads the one issue, decides whether to restructure the body, and proposes labels.
//   2. dedupe — a separate run handed the candidate issues, decides whether this is a duplicate.
import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import {
  agent,
  asArray,
  asOptionalString,
  asRecord,
  asString,
  fail,
  required,
  standardSchema,
  writeJson,
  writeText,
} from "../shared/common";
import { resolvePrompt } from "../shared/prompts";
import { normalizeLabels } from "../shared/triage-comments";
import { runWithExtraction } from "../shared/run-with-extraction";
import {
  readCandidates,
  readExistingLabels,
  readIssue,
  RESULT_FILE,
  type CandidateIssue,
  type TriageResult,
} from "./context";

interface FormatOutput {
  readonly reformatted: boolean;
  readonly formattedBody: string | null;
  /** Raw proposed labels; normalizeLabels() coerces/filters them before they are applied. */
  readonly labels: unknown[];
  readonly summary: string;
}

interface DedupeOutput {
  readonly duplicateOf: number | null;
  readonly rationale: string;
}

const formatOutputSchema = standardSchema<FormatOutput>((value) => {
  const record = asRecord(value, "format output");
  const reformatted = record.reformatted === true;
  const formattedBody = asOptionalString(record.formattedBody) ?? null;
  return {
    reformatted,
    // Only keep a body when the agent says it reformatted; otherwise publish.ts leaves it alone.
    formattedBody: reformatted ? formattedBody : null,
    labels: asArray(record.labels ?? [], "labels"),
    summary: asString(record.summary, "summary"),
  };
});

const dedupeOutputSchema = standardSchema<DedupeOutput>((value) => {
  const record = asRecord(value, "dedupe output");
  const raw = record.duplicateOf;
  let duplicateOf: number | null = null;
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) {
    duplicateOf = raw;
  } else if (typeof raw === "string" && /^#?\d+$/.test(raw.trim())) {
    duplicateOf = Number(raw.trim().replace(/^#/, ""));
  }
  return {
    duplicateOf,
    rationale: asOptionalString(record.rationale) ?? "",
  };
});

/** Lists the candidate issues for the dedupe prompt, or says there are none. */
const renderCandidates = (candidates: readonly CandidateIssue[]): string => {
  if (candidates.length === 0) {
    return "(No other issues exist in this repository.)";
  }
  return candidates
    .map((candidate) => {
      const body = candidate.body.trim().replace(/\s+/g, " ");
      return `- #${candidate.number} (${candidate.state}): ${candidate.title}${
        body ? `\n  ${body}` : ""
      }`;
    })
    .join("\n");
};

const ISSUE_NUMBER = required("ISSUE_NUMBER");

try {
  const issue = readIssue();
  const candidates = readCandidates();
  const existingLabels = readExistingLabels();

  // Build both prompts first, so a broken dedupe override fails before the format run, not after.
  const formatPrompt = resolvePrompt("triage-format", { required: ["ISSUE_BODY_PATH", "EXISTING_LABELS"] });
  const dedupePrompt = resolvePrompt("triage-dedupe", { required: ["ISSUE_BODY_PATH", "CANDIDATES"] });

  const format = await runWithExtraction({
    name: `triage-format-#${ISSUE_NUMBER}`,
    agent: agent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: formatPrompt,
    promptArgs: {
      ISSUE_NUMBER,
      ISSUE_TITLE: issue.title,
      // The body goes to a file so a big issue body can't overflow opencode's argv limit.
      ISSUE_BODY_PATH: writeText("issue_body.txt", issue.body || "(empty)"),
      // ponytail: deprecated inline alias, kept one release for old-name overrides (issue #30).
      ISSUE_BODY: issue.body || "(empty)",
      EXISTING_LABELS: existingLabels.length
        ? existingLabels.map((label) => `- ${label}`).join("\n")
        : "(none)",
    },
    output: sandcastle.Output.object({ tag: "output", schema: formatOutputSchema }),
    extractionPrompt: fs.readFileSync(
      path.join(import.meta.dirname, "format.extraction.md"),
      "utf8",
    ),
  });

  // The dedupe run sees the reformatted body when there is one, so it compares the clearest text.
  const effectiveBody = format.output.formattedBody ?? issue.body;

  const dedupe = await runWithExtraction({
    name: `triage-dedupe-#${ISSUE_NUMBER}`,
    agent: agent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: dedupePrompt,
    promptArgs: {
      ISSUE_NUMBER,
      ISSUE_TITLE: issue.title,
      // A separate file holds the reformatted body (when there is one), so dedupe sees the same
      // text format produced; a big body can't overflow opencode's argv limit.
      ISSUE_BODY_PATH: writeText("dedupe_issue_body.txt", effectiveBody || "(empty)"),
      // ponytail: deprecated inline alias, kept one release for old-name overrides (issue #30).
      ISSUE_BODY: effectiveBody || "(empty)",
      CANDIDATES: renderCandidates(candidates),
    },
    output: sandcastle.Output.object({ tag: "output", schema: dedupeOutputSchema }),
    extractionPrompt: fs.readFileSync(
      path.join(import.meta.dirname, "dedupe.extraction.md"),
      "utf8",
    ),
  });

  // Never let the agent "dedupe" the issue against itself or a non-candidate number.
  const candidateNumbers = new Set(candidates.map((candidate) => candidate.number));
  let duplicateOf = dedupe.output.duplicateOf;
  if (
    duplicateOf !== null &&
    (duplicateOf === issue.number || !candidateNumbers.has(duplicateOf))
  ) {
    console.warn(
      `Ignoring duplicateOf=#${duplicateOf}: not one of the candidate issues.`,
    );
    duplicateOf = null;
  }

  const result: TriageResult = {
    reformatted: format.output.reformatted,
    formattedBody: format.output.formattedBody,
    labels: normalizeLabels(format.output.labels),
    formatSummary: format.output.summary,
    duplicateOf,
    dedupeRationale: duplicateOf !== null ? dedupe.output.rationale : "",
  };
  writeJson(RESULT_FILE, result);

  console.log(
    `Triage complete for #${ISSUE_NUMBER}: reformatted=${result.reformatted}, labels=[${result.labels.join(", ")}], duplicateOf=${result.duplicateOf ?? "none"}.`,
  );
  // Exit explicitly: a claude process sandcastle force-completed (e.g. one still waiting on a
  // backgrounded shell command) can keep the event loop alive long after the result is written.
  process.exit(0);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
