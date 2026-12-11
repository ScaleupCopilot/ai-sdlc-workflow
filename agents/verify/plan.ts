// Files the verify steps hand to each other through OUTPUT_DIR.
//   prepare.ts (token)  -> verify_plan.json
//   verify.ts  (agent)  -> verify_result.json, comment.md
//   publish.ts (token)  reads both, writes verify_status.txt
import { readContextFile, writeJson } from "../shared/common";

export const PLAN_FILE = "verify_plan.json";
export const RESULT_FILE = "verify_result.json";
export const LEDGER_FILE = "comment.md";
export const STATUS_FILE = "verify_status.txt";

/**
 * criteria  the issue has an acceptance-criteria section and some criteria need checking
 * fallback  the issue has no such section; the agent finds or infers criteria (ledger only)
 * none      nothing to verify (no linked issue, or every criterion is done); no agent run
 */
export type PlanMode = "criteria" | "fallback" | "none";

export interface PlannedCriterion {
  readonly id: string;
  readonly key: string;
  readonly text: string;
  readonly checked: boolean;
  /** What the open gap comment from an earlier run said was missing, if there is one. */
  readonly openGap?: string;
}

export interface VerifyPlan {
  readonly mode: PlanMode;
  readonly issueNumber: string;
  /** Why the mode is "none", for the status comment. */
  readonly reason: string;
  /** How many criteria the issue has in total. */
  readonly totalCriteria: number;
  /** The criteria this run verifies (empty unless mode is "criteria"). */
  readonly criteria: readonly PlannedCriterion[];
}

export type CriterionStatus = "pass" | "fail" | "uncertain";

export interface CriterionVerdict {
  readonly id: string;
  readonly text: string;
  readonly status: CriterionStatus;
  readonly evidence: string;
}

export interface VerifyResult {
  readonly summary: string;
  readonly criteria: readonly CriterionVerdict[];
}

const readJson = <T>(file: string): T | undefined => {
  const raw = readContextFile(file);
  return raw ? (JSON.parse(raw) as T) : undefined;
};

export const readPlan = (): VerifyPlan => {
  const plan = readJson<VerifyPlan>(PLAN_FILE);
  if (!plan) {
    throw new Error(`${PLAN_FILE} not found in OUTPUT_DIR; the plan step must run first`);
  }
  return plan;
};

export const writePlan = (plan: VerifyPlan): void => writeJson(PLAN_FILE, plan);

/** The agent's verdicts, or undefined when the agent did not run. */
export const readResult = (): VerifyResult | undefined => readJson<VerifyResult>(RESULT_FILE);
