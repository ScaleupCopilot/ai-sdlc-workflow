// Writes the triage run's results to GitHub, after the agent step. Runs with GH_TOKEN.
//   1. Adds the agent-triaged marker label (created on demand) first, so the body edit below
//      carries it and the gate skips the edited event it fires.
//   2. Applies the proposed topical labels, each created on demand.
//   3. Reformats the body when the agent did and the body is unchanged since prepare.ts read it
//      (so a concurrent human edit is never clobbered).
//   4. Posts one possible-duplicate comment when the dedupe agent found one. Never closes.
// Usage: npx tsx agents/triage/publish.ts
import { fail, gh, required, writeText } from "../shared/common";
import {
  buildDuplicateComment,
  TRIAGE_MARKER_LABEL,
} from "../shared/triage-comments";
import { readIssue, readResult, STATUS_FILE } from "./context";

/** Hidden marker so the duplicate comment is upserted once even if the run somehow repeats. */
const DUPLICATE_MARKER = "<!-- agent-triage:duplicate -->";

const ISSUE_NUMBER = required("ISSUE_NUMBER");

const status: string[] = [];
const finish = (): void => {
  const line = status.join(" ");
  writeText(STATUS_FILE, line);
  console.log(line);
};

/** Adds a label, creating it first if the repo doesn't have it (gh errors on an unknown label). */
const addLabel = (label: string, extra: string[] = []): void => {
  // execFileSync (no shell), so an agent-proposed label can't inject a command. gh label create
  // exits non-zero when the label already exists, which is fine — adding it below is the point.
  try {
    gh(["label", "create", label, ...extra]);
  } catch {
    // Label already exists or a transient create failure; proceed to add it.
  }
  gh(["issue", "edit", ISSUE_NUMBER, "--add-label", label]);
};

try {
  const issue = readIssue();
  const result = readResult();

  // 1. Marker first, so the reformat edit's `edited` event already carries agent-triaged. This
  // one is allowed to be fatal: without it the fire-once guard can't work, and a failure here
  // means the marker was never applied, so a retry is safe.
  addLabel(TRIAGE_MARKER_LABEL, [
    "--color",
    "C2E0C6",
    "--description",
    "Triage has run on this issue",
  ]);

  // 2. Topical labels (already normalised: no agent:* or the marker). Best-effort per label: a
  // single un-addable label (e.g. one GitHub rejects) must not abort the run, or the marker would
  // already be set — blocking retry — while the duplicate comment below never gets posted.
  const applied: string[] = [];
  const failed: string[] = [];
  for (const label of result.labels) {
    try {
      addLabel(label);
      applied.push(label);
    } catch {
      failed.push(label);
    }
  }
  if (applied.length > 0) status.push(`Labelled: ${applied.join(", ")}.`);
  if (failed.length > 0) status.push(`Could not apply: ${failed.join(", ")}.`);

  // 3. Reformat, guarded against clobbering a concurrent human edit.
  if (result.reformatted && result.formattedBody) {
    const currentBody = gh(["issue", "view", ISSUE_NUMBER, "--json", "body", "--jq", ".body"]);
    if (currentBody.trim() === issue.body.trim()) {
      gh(["issue", "edit", ISSUE_NUMBER, "--body", result.formattedBody]);
      status.push("Reformatted the issue body.");
    } else {
      status.push("Skipped reformatting: the body changed during the run.");
    }
  }

  // 4. Possible-duplicate comment (no close).
  if (result.duplicateOf !== null) {
    const existing = JSON.parse(
      gh(["issue", "view", ISSUE_NUMBER, "--json", "comments"]),
    ) as { comments: { body: string }[] };
    const alreadyPosted = existing.comments.some((comment) =>
      comment.body.includes(DUPLICATE_MARKER),
    );
    if (!alreadyPosted) {
      const body = `${buildDuplicateComment(result.duplicateOf, result.dedupeRationale)}\n\n${DUPLICATE_MARKER}`;
      gh(["issue", "comment", ISSUE_NUMBER, "--body", body]);
    }
    status.push(`Flagged a possible duplicate of #${result.duplicateOf}.`);
  }

  if (status.length === 0) {
    status.push("Marked triaged; no reformat, labels or duplicate were needed.");
  }
  finish();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
