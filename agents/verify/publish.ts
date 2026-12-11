// Writes the verify run's results to GitHub, after the agent step. Runs with GH_TOKEN.
//   1. Ticks the passed criteria in the linked issue (only `[ ]` -> `[x]`; never unticks).
//   2. Upserts one PR comment per failed criterion; marks a gap "Now met" once it passes.
//   3. Marks gap comments whose criterion left the issue as orphaned.
//   4. Upserts the ledger comment.
//   5. Adds agent-verified when every box is ticked and no gap is open, else removes it.
// Writes nothing when the PR head moved during the run: the verdicts describe an older diff.
// Usage: npx tsx .sandcastle/agents-workflow/verify/publish.ts
import { fail, readContextFile, required, writeText } from "../shared/common";
import { parseAcceptanceCriteria, tickAcceptanceCriteria } from "../shared/acceptance-criteria";
import {
  criterionHash,
  findGapComments,
  findLedgerComment,
  isVerified,
  openGapsByHash,
  renderMetGap,
  renderOpenGap,
  renderOrphanedGap,
} from "../shared/verify-comments";
import {
  botLogin,
  createPrComment,
  editComment,
  editIssueBody,
  issueBody,
  listPrComments,
  prHeadSha,
  setVerifiedLabel,
} from "./github";
import { LEDGER_FILE, readPlan, readResult, STATUS_FILE } from "./plan";

const PR_NUMBER = required("PR_NUMBER");
const BRANCH_HEAD_SHA = required("BRANCH_HEAD_SHA");
const APP_SLUG = required("APP_SLUG");
const shortSha = BRANCH_HEAD_SHA.slice(0, 7);
const bot = botLogin(APP_SLUG);

const status: string[] = [];
const finish = (): void => {
  const line = status.join(" ");
  writeText(STATUS_FILE, line);
  console.log(line);
};

try {
  const plan = readPlan();
  const result = readResult();

  const currentHead = prHeadSha(PR_NUMBER);
  if (currentHead !== BRANCH_HEAD_SHA) {
    status.push(
      `Branch moved during verification (\`${shortSha}\` → \`${currentHead.slice(0, 7)}\`); results discarded, nothing written. The run for the newer push verifies it.`,
    );
    finish();
    process.exit(0);
  }

  if (!plan.issueNumber) {
    setVerifiedLabel(PR_NUMBER, false);
    status.push(plan.reason);
    finish();
    process.exit(0);
  }

  // 1. Tick passed criteria, against a body re-fetched right before editing.
  const passedKeys = new Set(
    (result?.criteria ?? [])
      .filter((v) => v.status === "pass")
      .flatMap((v) => plan.criteria.filter((p) => p.id === v.id).map((p) => p.key)),
  );
  let body = issueBody(plan.issueNumber);
  if (passedKeys.size > 0) {
    const ticked = tickAcceptanceCriteria(body, passedKeys);
    if (ticked.ticked.length > 0) {
      editIssueBody(plan.issueNumber, ticked.body);
      body = ticked.body;
    }
    status.push(`Ticked ${ticked.ticked.length} criteria on #${plan.issueNumber}.`);
  }

  const current = parseAcceptanceCriteria(body);
  const currentHashes = new Set(current.map((c) => criterionHash(c.key)));

  // 2. Gap comments for this run's verdicts. A criterion edited or removed while the agent
  // ran gets none; any old gap comment for it is orphaned below.
  const comments = listPrComments(PR_NUMBER);
  const openGaps = openGapsByHash(findGapComments(comments, bot));
  let opened = 0;
  let created = 0;
  let closed = 0;
  for (const verdict of result?.criteria ?? []) {
    const planned = plan.criteria.find((p) => p.id === verdict.id);
    if (!planned) continue;
    const hash = criterionHash(planned.key);
    const existing = openGaps.get(hash);
    if (verdict.status === "fail" && currentHashes.has(hash)) {
      const gapBody = renderOpenGap(planned, verdict.evidence, shortSha);
      if (existing) editComment(existing.id, gapBody);
      else {
        createPrComment(PR_NUMBER, gapBody);
        created += 1;
      }
      opened += 1;
    } else if (verdict.status === "pass" && existing) {
      editComment(existing.id, renderMetGap(existing, shortSha));
      openGaps.delete(hash);
      closed += 1;
    }
  }
  if (opened > 0) status.push(`${opened} gap comment(s) posted or updated for unmet criteria.`);
  if (closed > 0) status.push(`${closed} gap(s) now met.`);

  // 3. Orphaned gaps: their criterion is no longer in the issue body.
  for (const [hash, gap] of [...openGaps]) {
    if (!currentHashes.has(hash)) {
      editComment(gap.id, renderOrphanedGap(gap));
      openGaps.delete(hash);
    }
  }

  // 4. Ledger: one comment, updated in place.
  const ledger = readContextFile(LEDGER_FILE);
  if (result && ledger) {
    const existingLedger = findLedgerComment(comments, bot);
    if (existingLedger) editComment(existingLedger.id, ledger);
    else createPrComment(PR_NUMBER, ledger);
  }

  // 5. agent-verified, recomputed from the issue's current state. openGaps was read before
  // this run's new gap comments were posted, so add those.
  const openCount = openGaps.size + created;
  const verified = isVerified(current, openGaps) && created === 0;
  setVerifiedLabel(PR_NUMBER, verified);

  if (plan.mode === "none") status.unshift(plan.reason);
  if (plan.mode === "fallback") {
    status.push("The issue has no acceptance-criteria checkboxes, so nothing was ticked; see the ledger.");
  }
  if (current.length > 0) {
    const unticked = current.filter((c) => !c.checked).map((c) => c.id);
    status.push(
      verified
        ? "**PR is verified** (`agent-verified`)."
        : `Not yet verified: ${unticked.length} unticked (${unticked.join(", ") || "none"}), ${openCount} open gap(s).`,
    );
  }
  finish();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
