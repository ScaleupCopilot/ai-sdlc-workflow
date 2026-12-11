// The verify agent's PR comments: one per acceptance-criterion gap, plus one ledger.
//
// Each gap comment carries hidden markers naming the criterion (a hash of its key) and its
// state. Only comments authored by the agent App count, so a human can't forge a marker.
//   open      the criterion is not met; agent-implement-pr should act on it
//   met       a later run found it met; nothing to do
//   orphaned  the criterion is no longer in the issue; nothing to do
import { createHash } from "node:crypto";
import type { AcceptanceCriterion } from "./acceptance-criteria";

export type GapState = "open" | "met" | "orphaned";

export interface GapComment {
  /** REST id of the PR (issue) comment. */
  readonly id: number;
  readonly hash: string;
  readonly state: GapState;
  readonly body: string;
}

/** A PR comment as listed by the REST API, reduced to what verify needs. */
export interface RawComment {
  readonly id: number;
  readonly login: string;
  readonly body: string;
}

/** Hidden marker on the single ledger comment, which is updated in place each run. */
export const LEDGER_MARKER = "<!-- agent-verify:ledger -->";

const CRITERION_MARKER = /<!-- agent-verify:criterion:([0-9a-f]{12}) -->/;
const STATE_MARKER = /<!-- agent-verify:state:(open|met|orphaned) -->/;
const CRITERION_LINE = /^> (.*)$/m;

/** Stable 12-hex id for a criterion key, used in its gap comment's marker. */
export const criterionHash = (key: string): string =>
  createHash("sha256").update(key).digest("hex").slice(0, 12);

const markers = (hash: string, state: GapState): string =>
  `<!-- agent-verify:criterion:${hash} -->\n<!-- agent-verify:state:${state} -->`;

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
    return [{ id: comment.id, hash, state, body: comment.body }];
  });

/** The App-authored ledger comment, if one exists. */
export const findLedgerComment = (
  comments: readonly RawComment[],
  botLogin: string,
): RawComment | undefined =>
  comments.find((c) => c.login === botLogin && c.body.includes(LEDGER_MARKER));

/** Open gap comments by criterion hash (the newest wins if a hash somehow has two). */
export const openGapsByHash = (gaps: readonly GapComment[]): Map<string, GapComment> =>
  new Map(gaps.filter((g) => g.state === "open").map((g) => [g.hash, g]));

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
  criterion: Pick<AcceptanceCriterion, "id" | "key" | "text">,
  missing: string,
  shortSha: string,
): string =>
  [
    markers(criterionHash(criterion.key), "open"),
    `### ❌ Acceptance criterion not met (${criterion.id})`,
    "",
    quote(criterion.text),
    "",
    `**What's missing** (verified at \`${shortSha}\`): ${missing.trim()}`,
    "",
    "Change the code so this criterion is met. The verify agent re-checks it on its next run.",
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
