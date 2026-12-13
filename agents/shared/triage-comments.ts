// Pure helpers for the issue triage agent's post-run writes. No GitHub calls, so they are unit
// tested directly (triage-comments.test.ts). The workflow's publish.ts turns the agent's output
// into label edits and the duplicate comment using these.

/**
 * Marker label the triage run applies when it finishes. A hyphen (not a colon), so — like
 * `agent-verified` — it starts no workflow, and its presence makes the gate skip re-triage.
 */
export const TRIAGE_MARKER_LABEL = "agent-triaged";

/** Most topical labels a single triage run may apply, so a run can't label-spam an issue. */
export const MAX_TRIAGE_LABELS = 5;

/** GitHub caps a label name at 50 characters. */
const MAX_LABEL_LENGTH = 50;

/**
 * Cleans the labels the format agent proposes before publish.ts applies them: trims, lower-cases,
 * de-dupes, drops empties/non-strings, drops `agent:*` trigger/state labels (only the harness sets
 * those) and the triage marker (publish.ts adds it itself), drops names GitHub would reject (a
 * comma or newline, or over 50 chars) so a bad LLM proposal can't make the publish step throw, and
 * caps the count. Order is preserved.
 */
export const normalizeLabels = (proposed: readonly unknown[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of proposed) {
    if (typeof raw !== "string") continue;
    const label = raw.trim().toLowerCase();
    if (!label) continue;
    if (label.startsWith("agent:")) continue;
    if (label === TRIAGE_MARKER_LABEL) continue;
    // GitHub rejects commas and newlines in a label name and caps the length; a label that would
    // fail to create/add must not reach publish.ts, where it could abort the whole run.
    if (label.length > MAX_LABEL_LENGTH) continue;
    if (/[,\n\r]/.test(label)) continue;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push(label);
    if (out.length >= MAX_TRIAGE_LABELS) break;
  }
  return out;
};

/**
 * The single comment triage posts when the dedupe agent finds a likely duplicate. It names the
 * other issue and gives the agent's reasoning, framed as a suggestion for a human to act on —
 * triage never closes an issue itself.
 */
export const buildDuplicateComment = (
  duplicateOf: number,
  rationale: string,
): string =>
  [
    `**🤖 Possible duplicate of #${duplicateOf}.**`,
    "",
    rationale.trim(),
    "",
    `If this is the same request, close whichever issue you prefer and link it to #${duplicateOf}. Triage does not close issues automatically.`,
  ].join("\n");
