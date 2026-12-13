// Shared data contract for the issue triage agent's three steps. prepare.ts (token) writes the
// issue + dedupe candidates + existing labels; triage.ts (no token) reads them and writes the
// result; publish.ts (token) reads the result and does the GitHub writes. All files live in
// OUTPUT_DIR so they cross the step boundary that keeps the token away from the agent.
import * as fs from "node:fs";
import * as path from "node:path";
import { outputDir } from "../shared/common";

/** The issue being triaged, as `prepare.ts` fetched it. */
export const ISSUE_FILE = "triage_issue.json";
/** Candidate issues the dedupe agent weighs the triaged issue against. */
export const CANDIDATES_FILE = "triage_candidates.json";
/** Labels that already exist in the repo, to steer the format agent toward reuse. */
export const LABELS_FILE = "triage_labels.json";
/** The triage agent's combined output, read by `publish.ts`. */
export const RESULT_FILE = "triage_result.json";
/** One-line status summary `publish.ts` writes for the workflow's status comment. */
export const STATUS_FILE = "triage_status.txt";

export interface TriageIssue {
  readonly number: number;
  readonly title: string;
  /** The raw Markdown body at the time prepare.ts ran ("" when empty). */
  readonly body: string;
  readonly labels: string[];
}

export interface CandidateIssue {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  /** Truncated body excerpt; prepare.ts clips it to keep the dedupe prompt within budget. */
  readonly body: string;
}

export interface TriageResult {
  /** Whether the format agent judged the body needed restructuring. */
  readonly reformatted: boolean;
  /** The full replacement body when `reformatted`, else null. */
  readonly formattedBody: string | null;
  /** Normalised topical labels to apply (never includes agent:* or the triage marker). */
  readonly labels: string[];
  /** One line on what formatting/labelling did, for the status comment. */
  readonly formatSummary: string;
  /** The issue number this looks like a duplicate of, or null. */
  readonly duplicateOf: number | null;
  /** The dedupe agent's reasoning; posted in the duplicate comment when duplicateOf is set. */
  readonly dedupeRationale: string;
}

const read = <T>(file: string): T => {
  const raw = fs.readFileSync(path.join(outputDir(), file), "utf8");
  return JSON.parse(raw) as T;
};

export const readIssue = (): TriageIssue => read<TriageIssue>(ISSUE_FILE);
export const readCandidates = (): CandidateIssue[] =>
  read<CandidateIssue[]>(CANDIDATES_FILE);
export const readExistingLabels = (): string[] => read<string[]>(LABELS_FILE);
export const readResult = (): TriageResult => read<TriageResult>(RESULT_FILE);
