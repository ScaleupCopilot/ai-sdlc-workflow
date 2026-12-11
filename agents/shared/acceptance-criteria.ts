// Finds the acceptance criteria of a build-ticket issue body and ticks them in place.
//
// build-ticket writes criteria as task-list items in one section:
//   bug / small feature change  -> "## 2. Acceptance criteria"
//   feature spec                -> "**Acceptance criteria**" label inside "## 2. Requirements"
//   spike                       -> "## 2. Done when"
// Only the items in that section count; open questions and release/launch checklists are
// checkboxes too, but they are not criteria.

/**
 * File in OUTPUT_DIR that verify.ts writes and tick-criteria.ts reads:
 * `{ issueNumber: string, keys: string[] }`, the keys of criteria that passed.
 */
export const VERIFY_TICKS_FILE = "verify_ticks.json";

/** One acceptance-criterion checkbox found in an issue body. */
export interface AcceptanceCriterion {
  /** "AC1", "AC2", … in body order. Positional, so only valid for the body it was parsed from. */
  readonly id: string;
  /** The item's first line after the `- [ ] ` marker, exactly as written. */
  readonly text: string;
  readonly checked: boolean;
  /** Identifies the item across re-fetches of the body: normalised text + occurrence index. */
  readonly key: string;
}

const SECTION_NAME = /^(?:\d+\.\s*)?(acceptance criteria|done when)\b/i;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BOLD_LABEL = /^\*\*([^*]+)\*\*/;
const FENCE = /^ {0,3}(```|~~~)/;
// A top-level item (at most 1 space of indent). From 2 spaces it is nested under the one above.
const CHECKBOX = /^( ?[-*+]\s+\[)([ xX])(\]\s+)(.*?)\s*$/;
const UNTICKED_PREFIX = /^( ?[-*+]\s+\[) \]/;

const normalise = (text: string): string =>
  text.replace(/\s+/g, " ").trim().toLowerCase();

interface Located extends AcceptanceCriterion {
  /** Index into the body's lines. */
  readonly line: number;
}

/** Splits on "\n" and keeps any "\r" so rewriting preserves every other byte. */
const splitLines = (body: string): string[] => body.split("\n");

const locate = (body: string): Located[] => {
  const lines = splitLines(body);
  const found: Located[] = [];
  const occurrences = new Map<string, number>();

  let inFence = false;
  let fenceMarker = "";
  // Heading level of the open section (0 for a bold-label section), or null outside one.
  let sectionLevel: number | null = null;

  lines.forEach((rawLine, index) => {
    const line = rawLine.replace(/\r$/, "");

    const fence = line.match(FENCE);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceMarker = fence[1];
      } else if (fence[1] === fenceMarker) {
        inFence = false;
      }
      return;
    }
    if (inFence) return;

    const heading = line.match(HEADING);
    if (heading) {
      const level = heading[1].length;
      if (SECTION_NAME.test(heading[2])) {
        sectionLevel = level;
      } else if (sectionLevel !== null && (sectionLevel === 0 || level <= sectionLevel)) {
        sectionLevel = null;
      }
      return;
    }

    const label = line.match(BOLD_LABEL);
    if (label) {
      if (SECTION_NAME.test(label[1].trim())) {
        sectionLevel = 0;
      } else if (sectionLevel !== null) {
        // Another label (e.g. "**Design**", "**Non-functional requirements**") ends the section.
        sectionLevel = null;
      }
      return;
    }

    if (sectionLevel === null) return;

    const item = line.match(CHECKBOX);
    if (!item || item[4].length === 0) return;

    const text = item[4];
    const normalised = normalise(text);
    const occurrence = occurrences.get(normalised) ?? 0;
    occurrences.set(normalised, occurrence + 1);

    found.push({
      id: `AC${found.length + 1}`,
      text,
      checked: item[2] !== " ",
      key: `${normalised}#${occurrence}`,
      line: index,
    });
  });

  return found;
};

/** Every acceptance-criterion checkbox in the body, in order. Empty when there is no section. */
export const parseAcceptanceCriteria = (body: string): AcceptanceCriterion[] =>
  locate(body).map(({ line: _line, ...criterion }) => criterion);

/**
 * Ticks the criteria whose keys are given, changing only the space inside `[ ]` of those
 * items. Keys that no longer match an item (edited or removed) are skipped. Returns the new
 * body and the keys it actually ticked; already-ticked items are left alone and not counted.
 */
export const tickAcceptanceCriteria = (
  body: string,
  keys: Iterable<string>,
): { body: string; ticked: string[] } => {
  const wanted = new Set(keys);
  const lines = splitLines(body);
  const ticked: string[] = [];

  for (const criterion of locate(body)) {
    if (!wanted.has(criterion.key) || criterion.checked) continue;
    lines[criterion.line] = lines[criterion.line].replace(UNTICKED_PREFIX, "$1x]");
    ticked.push(criterion.key);
  }

  return { body: lines.join("\n"), ticked };
};
