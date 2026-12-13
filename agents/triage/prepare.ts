// Fetches everything the triage agent needs, before the agent step, which has no GitHub token.
// Writes triage_issue.json, triage_candidates.json and triage_labels.json to OUTPUT_DIR, and
// `run_agent=true|false` to GITHUB_OUTPUT so the agent + publish steps are skipped when the issue
// is already triaged (the fire-once guard, in case a concurrent edit slipped past the gate).
// Usage: npx tsx .sandcastle/agents-workflow/triage/prepare.ts
import * as fs from "node:fs";
import { fail, gh, required, writeJson } from "../shared/common";
import { TRIAGE_MARKER_LABEL } from "../shared/triage-comments";
import {
  CANDIDATES_FILE,
  ISSUE_FILE,
  LABELS_FILE,
  type CandidateIssue,
  type TriageIssue,
} from "./context";

const setOutput = (key: string, value: string): void => {
  const file = process.env.GITHUB_OUTPUT;
  if (file) fs.appendFileSync(file, `${key}=${value}\n`);
};

// How many recent issues the dedupe agent weighs against; a budget-vs-recall trade-off. `gh issue
// list` returns newest-first, so in a repo with more than this many issues a true duplicate older
// than the most recent CANDIDATE_LIMIT is out of scope and dedupe silently misses it. This fails
// safe — a miss, not a false positive, which the dedupe prompt deliberately prioritises.
const CANDIDATE_LIMIT = 50;
/** Body excerpt length per candidate, so the dedupe prompt stays within token budget. */
const CANDIDATE_BODY_CHARS = 600;

const ISSUE_NUMBER = required("ISSUE_NUMBER");

try {
  const issueRaw = JSON.parse(
    gh(["issue", "view", ISSUE_NUMBER, "--json", "number,title,body,labels"]),
  ) as {
    number: number;
    title: string;
    body?: string | null;
    labels?: { name: string }[];
  };
  const issue: TriageIssue = {
    number: issueRaw.number,
    title: issueRaw.title,
    body: issueRaw.body ?? "",
    labels: (issueRaw.labels ?? []).map((label) => label.name),
  };

  // Fire once: if the issue already carries the marker (a concurrent edit can reach this job with
  // an event payload that predates it), skip the agent and publish steps.
  if (issue.labels.includes(TRIAGE_MARKER_LABEL)) {
    setOutput("run_agent", "false");
    console.log(
      `Issue #${ISSUE_NUMBER} already has \`${TRIAGE_MARKER_LABEL}\`; skipping triage.`,
    );
    process.exit(0);
  }

  writeJson(ISSUE_FILE, issue);

  const listRaw = JSON.parse(
    gh([
      "issue",
      "list",
      "--state",
      "all",
      "--limit",
      String(CANDIDATE_LIMIT),
      "--json",
      "number,title,state,body",
    ]),
  ) as { number: number; title: string; state: string; body?: string | null }[];
  const candidates: CandidateIssue[] = listRaw
    .filter((candidate) => candidate.number !== issue.number)
    .map((candidate) => ({
      number: candidate.number,
      title: candidate.title,
      state: candidate.state,
      body: (candidate.body ?? "").slice(0, CANDIDATE_BODY_CHARS),
    }));
  writeJson(CANDIDATES_FILE, candidates);

  const labelsRaw = JSON.parse(
    gh(["label", "list", "--limit", "200", "--json", "name"]),
  ) as { name: string }[];
  writeJson(
    LABELS_FILE,
    labelsRaw.map((label) => label.name),
  );

  setOutput("run_agent", "true");
  console.log(
    `Prepared triage context for issue #${ISSUE_NUMBER}: ${candidates.length} candidate issue(s), ${labelsRaw.length} existing label(s).`,
  );
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
