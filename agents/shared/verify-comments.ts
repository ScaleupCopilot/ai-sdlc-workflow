// The verify agent's comments: one per acceptance-criterion gap on the PR, plus a ledger on the
// linked issue (one per PR).
//
// Gap comments are file-level review threads, so agent-implement-pr picks them up with the rest
// of the unresolved review feedback, fixes them, and resolves the thread. The verify agent
// resolves a thread when its criterion passes and reopens it if the criterion still fails.
// Older runs posted gaps as top-level PR comments; those are read so they can be superseded.
//
// Each gap comment carries hidden markers naming the criterion (a hash of its key) and its
// state. Only comments authored by the agent App count, so a human can't forge a marker.
//   open        the criterion is not met; agent-implement-pr should act on it
//   met         a later run found it met; nothing to do
//   orphaned    the criterion is no longer in the issue; nothing to do
//   superseded  (fallback gaps only) replaced by a later run's gaps; nothing to do
//
// Fallback gaps come from issues with no acceptance-criteria checkboxes: the agent inferred
// the criteria, so they have no stable key across runs. They carry an extra fallback marker,
// and each run supersedes every open fallback gap before posting its own.
import { createHash } from "node:crypto";
import type { AcceptanceCriterion } from "./acceptance-criteria";

export type GapState = "open" | "met" | "orphaned" | "superseded";

export interface GapComment {
  /** REST id of the review comment that starts the thread (or of a legacy top-level comment). */
  readonly id: number;
  /** GraphQL id of its review thread; absent for a legacy top-level comment. */
  readonly threadId?: string;
  /** Whether the review thread is resolved (agent-implement-pr resolves the ones it fixed). */
  readonly resolved?: boolean;
  readonly hash: string;
  readonly state: GapState;
  /** True for a gap on an inferred criterion (the issue had no criteria checkboxes). */
  readonly fallback: boolean;
  readonly body: string;
}

/** What a fix needs, from the agent's verdict on a failed criterion. */
export interface GapFix {
  /** What is missing or wrong. */
  readonly missing: string;
  /** Files, functions, or components to change. */
  readonly where: string;
  /** The concrete change that would meet the criterion. */
  readonly change: string;
  /** How to confirm the fix: the test to add or run, or the behaviour to check. */
  readonly confirm: string;
  /** Repo-relative path, from the diff, the gap's review thread attaches to. */
  readonly file?: string;
}

/** The criterion a gap comment is about. */
export interface GapCriterion {
  readonly id: string;
  readonly text: string;
  /** criterionHash of its key, or fallbackHash for an inferred criterion. */
  readonly hash: string;
  readonly fallback?: boolean;
}

/** A comment reduced to what verify needs. Review-thread comments also carry their thread. */
export interface RawComment {
  readonly id: number;
  readonly login: string;
  readonly body: string;
  readonly threadId?: string;
  readonly resolved?: boolean;
}

/**
 * Hidden marker on a PR's ledger comment. The ledger lives on the linked issue, one per PR so
 * two PRs for the same ticket don't overwrite each other, and is updated in place each run.
 */
export const ledgerMarker = (prNumber: string): string => `<!-- agent-verify:ledger:pr-${prNumber} -->`;

const CRITERION_MARKER = /<!-- agent-verify:criterion:([0-9a-f]{12}) -->/;
const STATE_MARKER = /<!-- agent-verify:state:(open|met|orphaned|superseded) -->/;
const FALLBACK_MARKER = "<!-- agent-verify:fallback -->";
const CRITERION_LINE = /^> (.*)$/m;

/** Stable 12-hex id for a criterion key, used in its gap comment's marker. */
export const criterionHash = (key: string): string =>
  createHash("sha256").update(key).digest("hex").slice(0, 12);

/** Hash for an inferred criterion; unique per run is enough, since fallback gaps are superseded. */
export const fallbackHash = (id: string, text: string): string =>
  criterionHash(`fallback:${id}:${text}`);

const markers = (hash: string, state: GapState, fallback = false): string =>
  [
    `<!-- agent-verify:criterion:${hash} -->`,
    `<!-- agent-verify:state:${state} -->`,
    ...(fallback ? [FALLBACK_MARKER] : []),
  ].join("\n");

/** Quote a criterion as one blockquote line. */
const quote = (text: string): string => `> ${text.replace(/\s*\n\s*/g, " ")}`;

/** The gap comments among a PR's comments: App-authored and carrying a criterion marker. */
export const findGapComments = (
  comments: readonly RawComment[],
  botLogin: string,
): GapComment[] =>
  comments.flatMap((comment) => {
    if (comment.login !== botLogin) return [];
    const hash = comment.body.match(CRITERION_MARKER)?.[1];
    if (!hash) return [];
    const state = (comment.body.match(STATE_MARKER)?.[1] ?? "open") as GapState;
    const fallback = comment.body.includes(FALLBACK_MARKER);
    return [
      {
        id: comment.id,
        ...(comment.threadId ? { threadId: comment.threadId, resolved: comment.resolved ?? false } : {}),
        hash,
        state,
        fallback,
        body: comment.body,
      },
    ];
  });

/** The App-authored ledger comment for this PR among the issue's comments, if one exists. */
export const findLedgerComment = (
  comments: readonly RawComment[],
  botLogin: string,
  prNumber: string,
): RawComment | undefined =>
  comments.find((c) => c.login === botLogin && c.body.includes(ledgerMarker(prNumber)));

/** The file a gap thread attaches to: the agent's choice if the diff has it, else the first. */
export const pickGapFile = (wanted: string | undefined, changed: readonly string[]): string | undefined => {
  const clean = wanted?.trim().replace(/^\.\//, "").replace(/^[ab]\//, "");
  return clean && changed.includes(clean) ? clean : changed[0];
};

/** Open gap comments on issue checkboxes, by criterion hash (newest wins on a duplicate). */
export const openGapsByHash = (gaps: readonly GapComment[]): Map<string, GapComment> =>
  new Map(gaps.filter((g) => g.state === "open" && !g.fallback).map((g) => [g.hash, g]));

/** Open gap comments on inferred criteria, which every run with results supersedes. */
export const openFallbackGaps = (gaps: readonly GapComment[]): GapComment[] =>
  gaps.filter((g) => g.state === "open" && g.fallback);

/**
 * The criteria a run must verify: every unticked box, plus every ticked box that still has
 * an open gap comment. Ticked boxes with no open gap are done, whoever ticked them.
 */
export const selectCriteria = (
  criteria: readonly AcceptanceCriterion[],
  openGaps: ReadonlyMap<string, GapComment>,
): AcceptanceCriterion[] =>
  criteria.filter((c) => !c.checked || openGaps.has(criterionHash(c.key)));

/** The PR is verified when the issue has criteria, all are ticked, and no gap is open. */
export const isVerified = (
  criteria: readonly AcceptanceCriterion[],
  openGaps: ReadonlyMap<string, GapComment>,
): boolean => criteria.length > 0 && criteria.every((c) => c.checked) && openGaps.size === 0;

export const renderOpenGap = (
  criterion: GapCriterion,
  fix: GapFix,
  shortSha: string,
  issueNumber: string,
): string =>
  [
    markers(criterion.hash, "open", criterion.fallback),
    `### ❌ Acceptance criterion not met (${criterion.id})`,
    "",
    quote(criterion.text),
    "",
    `**What's missing** (verified at \`${shortSha}\`): ${fix.missing.trim()}`,
    "",
    `**Where:** ${fix.where.trim()}`,
    "",
    `**Change needed:** ${fix.change.trim()}`,
    "",
    `**How to confirm:** ${fix.confirm.trim()}`,
    "",
    criterion.fallback
      ? `This criterion was inferred from #${issueNumber}, which has no acceptance-criteria checkboxes.`
      : `From the acceptance criteria of #${issueNumber}.`,
    "Change the code so this criterion is met, reply with what changed, and resolve this thread. The verify agent re-checks it on its next run and reopens the thread if it still isn't met.",
    "",
  ].join("\n");

const criterionText = (body: string): string =>
  body.match(CRITERION_LINE)?.[1] ?? "(criterion text unavailable)";

export const renderMetGap = (gap: GapComment, shortSha: string): string =>
  [
    markers(gap.hash, "met"),
    `### ✅ Now met (verified at \`${shortSha}\`)`,
    "",
    quote(criterionText(gap.body)),
    "",
    "Nothing to do.",
    "",
  ].join("\n");

export const renderOrphanedGap = (gap: GapComment): string =>
  [
    markers(gap.hash, "orphaned"),
    "### Criterion no longer in the issue",
    "",
    quote(criterionText(gap.body)),
    "",
    "It was reworded or removed from the issue, so there is nothing to do here.",
    "",
  ].join("\n");

export const renderSupersededGap = (gap: GapComment): string =>
  [
    markers(gap.hash, "superseded", gap.fallback),
    "### Superseded by a later verification run",
    "",
    quote(criterionText(gap.body)),
    "",
    "A newer run re-checked this ticket; act on its open gap threads instead.",
    "",
  ].join("\n");

export type ChecklistMark = "pending" | "pass" | "fail" | "uncertain" | "done";

const MARKS: Record<ChecklistMark, string> = {
  pending: "⏳",
  pass: "✅",
  fail: "❌",
  uncertain: "❓",
  done: "☑️",
};

/** Longest overview shown per checklist line, so each criterion stays on one line. */
export const CHECKLIST_OVERVIEW_MAX = 160;

/** Collapses whitespace, drops emphasis markers, and clips at a word boundary. */
export const oneLine = (value: string, max = CHECKLIST_OVERVIEW_MAX): string => {
  const flat = value.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.—-]+$/, "")}…`;
};

/**
 * The criteria checklist in the status comment: one line per criterion, its mark, its id,
 * and a short overview. The ledger comment carries the full evidence.
 */
export const renderChecklist = (
  heading: string,
  rows: readonly { id: string; mark: ChecklistMark; overview: string }[],
): string =>
  [
    heading,
    "",
    ...rows.map((r) => `- ${MARKS[r.mark]} **${r.id}** ${oneLine(r.overview)}`),
    "",
    "<sub>⏳ checking · ✅ met · ❌ not met (see its PR comment) · ❓ couldn't confirm · ☑️ done in an earlier run</sub>",
  ].join("\n");

// ---------------------------------------------------------------------------------------------
// The ledger: the Ticket Verification report, one comment per PR on the linked issue.
//
// It always lists every current criterion of the issue. A run only re-checks some criteria, so
// the comment carries its rows in a hidden marker; the next run reads them back and replaces
// only the rows it checked. A criterion that is reworded gets a new key, so it gets a fresh row
// and its old row drops out with the old text.

export type LedgerStatus = "pass" | "fail" | "uncertain" | "pending";

export interface LedgerRow {
  /** The criterion's key (normalised text + occurrence), stable across runs. */
  readonly key: string;
  readonly id: string;
  readonly text: string;
  readonly status: LedgerStatus;
  readonly evidence: string;
  /** Short SHA the verdict was given at, or "" when no run has checked it. */
  readonly sha: string;
}

/** A verdict from this run, keyed by criterion key. */
export interface FreshVerdict {
  readonly status: Exclude<LedgerStatus, "pending">;
  readonly evidence: string;
}

const ROWS_MARKER = /<!-- agent-verify:rows:([A-Za-z0-9+/=]*) -->/;

const LEDGER_STATUS: Record<LedgerStatus, string> = {
  pass: "✅ Pass",
  fail: "❌ Fail",
  uncertain: "❓ Uncertain",
  pending: "⏳ Not checked yet",
};

/** The rows saved in an earlier ledger comment; [] when there are none or they can't be read. */
export const parseLedgerRows = (body: string): LedgerRow[] => {
  const encoded = body.match(ROWS_MARKER)?.[1];
  if (!encoded) return [];
  try {
    const rows = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as unknown;
    return Array.isArray(rows)
      ? rows.filter(
          (r): r is LedgerRow =>
            typeof r === "object" && r !== null && typeof (r as LedgerRow).key === "string",
        )
      : [];
  } catch {
    return [];
  }
};

/**
 * One row per current criterion, in issue order: this run's verdict where it gave one, else the
 * earlier row for the same key, else a placeholder (ticked before the report tracked it, or not
 * checked yet). Ids and text always come from the current issue body.
 */
export const mergeLedgerRows = (
  current: readonly { id: string; text: string; key: string; checked: boolean }[],
  fresh: ReadonlyMap<string, FreshVerdict>,
  previous: readonly LedgerRow[],
  sha: string,
): LedgerRow[] => {
  const earlier = new Map(previous.map((r) => [r.key, r]));
  return current.map((c): LedgerRow => {
    const verdict = fresh.get(c.key);
    if (verdict) return { key: c.key, id: c.id, text: c.text, ...verdict, sha };
    const before = earlier.get(c.key);
    if (before) return { ...before, id: c.id, text: c.text };
    return c.checked
      ? { key: c.key, id: c.id, text: c.text, status: "pass", evidence: "Ticked before this report tracked it.", sha: "" }
      : { key: c.key, id: c.id, text: c.text, status: "pending", evidence: "", sha: "" };
  });
};

/** Make a value safe to drop into a single markdown table cell. */
const cell = (value: string): string => value.replace(/\|/g, "\\|").replace(/\s*\r?\n\s*/g, " ").trim();

export const renderLedger = (input: {
  prNumber: string;
  /** Lines shown above the table. */
  intro: readonly string[];
  rows: readonly LedgerRow[];
  /** Lines shown below the table. */
  footer: readonly string[];
}): string => {
  const counts: Record<LedgerStatus, number> = { pass: 0, fail: 0, uncertain: 0, pending: 0 };
  for (const r of input.rows) counts[r.status] += 1;
  const totals = [
    `${counts.pass} passed`,
    `${counts.fail} failed`,
    `${counts.uncertain} uncertain`,
    ...(counts.pending > 0 ? [`${counts.pending} not checked yet`] : []),
  ].join(" · ");
  const saved = Buffer.from(JSON.stringify(input.rows), "utf8").toString("base64");
  return [
    ledgerMarker(input.prNumber),
    `<!-- agent-verify:rows:${saved} -->`,
    `## 🔎 Ticket Verification — PR #${input.prNumber}`,
    "",
    ...input.intro,
    "",
    "| # | Criterion | Status | Evidence | Checked at |",
    "| --- | --- | --- | --- | --- |",
    ...input.rows.map(
      (r) =>
        `| ${cell(r.id)} | ${cell(r.text)} | ${LEDGER_STATUS[r.status]} | ${cell(r.evidence) || "—"} | ${r.sha ? `\`${r.sha}\`` : "—"} |`,
    ),
    "",
    `**Overall:** ${totals}.`,
    ...input.footer,
    "",
  ].join("\n");
};
