// Writes the verify run's results to GitHub, after the agent step. Runs with GH_TOKEN.
//   1. Ticks the passed criteria in the linked issue (only `[ ]` -> `[x]`; never unticks).
//   2. Upserts one file-level review thread per failed criterion, with what the fix agent
//      needs (reopening it if agent-implement-pr resolved it but the criterion still fails);
//      marks a gap "Now met" and resolves its thread once it passes. For inferred criteria (no checkboxes in the issue), each
//      run supersedes the previous run's gaps and posts its own.
//   3. Marks gap comments whose criterion left the issue as orphaned.
//   4. Upserts this PR's ledger comment on the linked issue: every current criterion keeps a
//      row, and only the rows this run checked change.
//   5. Adds agent-verified to the PR and its issue when every box is ticked and no gap is
//      open, else removes it from both.
//   6. Writes the criteria checklist with verdicts for the status comment.
// Writes nothing when the PR head moved during the run: the verdicts describe an older diff.
// Usage: npx tsx .sandcastle/agents-workflow/verify/publish.ts
import { fail, required, writeText } from "../shared/common";
import { parseAcceptanceCriteria, tickAcceptanceCriteria } from "../shared/acceptance-criteria";
import {
  criterionHash,
  fallbackHash,
  findGapComments,
  findLedgerComment,
  isVerified,
  mergeLedgerRows,
  openFallbackGaps,
  openGapsByHash,
  parseLedgerRows,
  pickGapFile,
  renderChecklist,
  renderLedger,
  renderMetGap,
  renderOpenGap,
  renderOrphanedGap,
  renderSupersededGap,
  type ChecklistMark,
  type FreshVerdict,
  type GapFix,
  type LedgerRow,
} from "../shared/verify-comments";
import {
  botLogin,
  changedFiles,
  createIssueComment,
  createReviewThread,
  editComment,
  editIssueBody,
  issueBody,
  listComments,
  listGapSources,
  prHeadSha,
  setVerifiedLabel,
  updateGap,
} from "./github";
import {
  CHECKLIST_FILE,
  readPlan,
  readResult,
  STATUS_FILE,
  type CriterionVerdict,
} from "./plan";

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

/** A fail without fix details can only come from a hand-edited result; fall back to evidence. */
const fixOf = (verdict: CriterionVerdict) =>
  verdict.fix ?? {
    missing: verdict.evidence,
    where: "Not given.",
    change: "Not given.",
    confirm: "Not given.",
  };

try {
  const plan = readPlan();
  const result = readResult();
  const verdicts = result?.criteria ?? [];

  const currentHead = prHeadSha(PR_NUMBER);
  if (currentHead !== BRANCH_HEAD_SHA) {
    status.push(
      `Branch moved during verification (\`${shortSha}\` → \`${currentHead.slice(0, 7)}\`); results discarded, nothing written. The run for the newer push verifies it.`,
    );
    finish();
    process.exit(0);
  }

  if (!plan.issueNumber) {
    setVerifiedLabel(PR_NUMBER, null, false);
    status.push(plan.reason);
    finish();
    process.exit(0);
  }

  // 1. Tick passed criteria, against a body re-fetched right before editing.
  const passedKeys = new Set(
    verdicts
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

  const gaps = findGapComments(listGapSources(PR_NUMBER), bot);
  const openGaps = openGapsByHash(gaps);
  let posted = 0;
  let created = 0;
  let closed = 0;
  let unposted = 0;

  // New gaps are file-level review threads, so they need a file from the diff to attach to.
  let files: string[] | undefined;
  const postGap = (body: string, fix: GapFix): boolean => {
    files ??= changedFiles(PR_NUMBER);
    const file = pickGapFile(fix.file, files);
    if (!file) {
      unposted += 1;
      return false;
    }
    createReviewThread(PR_NUMBER, BRANCH_HEAD_SHA, file, body);
    return true;
  };

  // 2a. Inferred criteria: a run with results replaces the previous run's fallback gaps, and
  // once the issue has checkboxes they are obsolete.
  if (result || current.length > 0) {
    for (const gap of openFallbackGaps(gaps)) updateGap(gap, renderSupersededGap(gap), false);
  }
  if (plan.mode === "fallback") {
    for (const verdict of verdicts.filter((v) => v.status === "fail")) {
      const fix = fixOf(verdict);
      const gapBody = renderOpenGap(
        { id: verdict.id, text: verdict.text, hash: fallbackHash(verdict.id, verdict.text), fallback: true },
        fix,
        shortSha,
        plan.issueNumber,
      );
      if (postGap(gapBody, fix)) posted += 1;
    }
  }

  // 2b. Checkbox criteria. One edited or removed while the agent ran gets no gap; any old gap
  // comment for it is orphaned below.
  for (const verdict of verdicts) {
    const planned = plan.criteria.find((p) => p.id === verdict.id);
    if (!planned) continue;
    const hash = criterionHash(planned.key);
    const existing = openGaps.get(hash);
    if (verdict.status === "fail" && currentHashes.has(hash)) {
      const fix = fixOf(verdict);
      const gapBody = renderOpenGap({ id: planned.id, text: planned.text, hash }, fix, shortSha, plan.issueNumber);
      if (existing?.threadId) {
        // Reopens the thread if agent-implement-pr resolved it but the criterion still fails.
        updateGap(existing, gapBody, true);
        posted += 1;
      } else {
        // A legacy top-level gap comment can't be resolved, so a review thread replaces it.
        if (existing) {
          updateGap(existing, renderSupersededGap(existing), false);
          openGaps.delete(hash);
        }
        if (postGap(gapBody, fix)) {
          created += 1;
          posted += 1;
        }
      }
    } else if (verdict.status === "pass" && existing) {
      updateGap(existing, renderMetGap(existing, shortSha), false);
      openGaps.delete(hash);
      closed += 1;
    }
  }
  if (posted > 0) status.push(`Posted or updated ${posted} review thread(s) for unmet criteria.`);
  if (unposted > 0) status.push(`Couldn't post ${unposted} gap(s): the PR changes no files to attach a review thread to.`);
  if (closed > 0) status.push(`${closed} earlier gap(s) now met.`);

  // 3. Orphaned gaps: their criterion is no longer in the issue body.
  for (const [hash, gap] of [...openGaps]) {
    if (!currentHashes.has(hash)) {
      updateGap(gap, renderOrphanedGap(gap), false);
      openGaps.delete(hash);
    }
  }

  // 4. Ledger: one comment per PR on the linked issue, updated in place. It lists every current
  // criterion; rows this run didn't check keep the result saved in the earlier comment.
  if (result) {
    const existingLedger = findLedgerComment(listComments(plan.issueNumber), bot, PR_NUMBER);
    let rows: LedgerRow[];
    let intro: string;
    if (plan.mode === "fallback") {
      // Inferred criteria have no stable key between runs, so each run's rows replace the last.
      rows = verdicts.map((v) => ({
        key: `inferred:${v.id}`,
        id: v.id,
        text: v.text,
        status: v.status,
        evidence: v.evidence,
        sha: shortSha,
      }));
      intro = `Checked PR #${PR_NUMBER} at \`${shortSha}\` against criteria inferred from this ticket (it has no acceptance-criteria checkboxes).`;
    } else {
      const fresh = new Map<string, FreshVerdict>();
      for (const v of verdicts) {
        const planned = plan.criteria.find((p) => p.id === v.id);
        if (planned) fresh.set(planned.key, { status: v.status, evidence: v.evidence });
      }
      const previous = existingLedger ? parseLedgerRows(existingLedger.body) : [];
      rows = mergeLedgerRows(current, fresh, previous, shortSha);
      intro = `Checked ${fresh.size} of ${current.length} acceptance criteria against PR #${PR_NUMBER} at \`${shortSha}\`${
        fresh.size < current.length ? "; the other rows keep their earlier result" : ""
      }.`;
    }
    const ledger = renderLedger({
      prNumber: PR_NUMBER,
      intro: [intro],
      rows,
      footer: [
        plan.mode === "fallback"
          ? `These criteria aren't checkboxes in this issue, so nothing is ticked; each failed one has its own comment on PR #${PR_NUMBER} to act on.`
          : `Passed criteria are ticked above; each failed one has its own comment on PR #${PR_NUMBER} to act on.`,
      ],
    });
    if (existingLedger) editComment(existingLedger.id, ledger);
    else createIssueComment(plan.issueNumber, ledger);
    status.push(`Updated the verification report on #${plan.issueNumber}.`);
  }

  // 5. agent-verified, recomputed from the issue's current state. openGaps was read before
  // this run's new gap comments were posted, so add those.
  const openCount = openGaps.size + created;
  const verified = isVerified(current, openGaps) && created === 0;
  setVerifiedLabel(PR_NUMBER, plan.issueNumber, verified);

  // 6. Checklist with this run's verdicts.
  const byId = new Map(verdicts.map((v) => [v.id, v]));
  if (plan.mode === "fallback") {
    writeText(
      CHECKLIST_FILE,
      renderChecklist(
        `**Criteria inferred from #${plan.issueNumber}** (it has no acceptance-criteria checkboxes)`,
        verdicts.map((v) => ({ id: v.id, mark: v.status as ChecklistMark, overview: v.brief })),
      ),
    );
  } else if (plan.criteria.length + plan.done.length > 0) {
    const rows = [
      ...plan.criteria.map((p) => {
        const v = byId.get(p.id);
        return {
          id: p.id,
          mark: (v?.status ?? "uncertain") as ChecklistMark,
          overview: v ? v.brief : "Not assessed by the agent.",
        };
      }),
      ...plan.done.map((d) => ({ id: d.id, overview: d.text, mark: "done" as const })),
    ].sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)));
    writeText(CHECKLIST_FILE, renderChecklist(`**Acceptance criteria of #${plan.issueNumber}**`, rows));
  }

  if (plan.mode === "none") status.unshift(plan.reason);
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
