// Finds the Open questions of a build-ticket issue body and ticks them in place.
//
// build-ticket writes open questions as task-list items in one section -- a heading
// "## 3. Open questions" (numbering and case vary) or a bold "**Open questions**" label --
// each optionally tagged for who should answer it:
//   - [ ] **User:** Is excluding archived rows ever intended?
//   - [ ] **Agent:** Where to add the test — default: tests/test_export.py
//   - [ ] Should the export button show a spinner while running?
// A checkbox carrying a User:/Agent: tag counts as an open question wherever it sits, even
// outside that section. The plan agent answers the ones it can settle (any tag; User: ones
// only when the docs or issue settle them) in its comment, and a publish step ticks the
// matching boxes here. An unticked User: question still left after that blocks the implement
// and bug-fix agents from starting (open-questions-gate.ts): only a person can answer it. The sibling of acceptance-criteria.ts:
// acceptance criteria are checkboxes too, but they are not open questions.

/** Who a tagged open question is addressed to; null when the item carries no tag. */
export type QuestionTag = "user" | "agent" | null;

/** One open-question checkbox found in an issue body. */
export interface OpenQuestion {
  /** "Q1", "Q2", … in body order. Positional, so only valid for the body it was parsed from. */
  readonly id: string;
  /** The item's first line after the `- [ ] ` marker, exactly as written (tag prefix included). */
  readonly text: string;
  readonly tag: QuestionTag;
  readonly checked: boolean;
  /** Identifies the item across re-fetches of the body: normalised tag-stripped text + occurrence. */
  readonly key: string;
}

const SECTION_NAME = /^(?:\d+\.\s*)?open questions\b/i;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BOLD_LABEL = /^\*\*([^*]+)\*\*/;
const FENCE = /^ {0,3}(```|~~~)/;
// A top-level item (at most 1 space of indent). From 2 spaces it is nested under the one above.
const CHECKBOX = /^( ?[-*+]\s+\[)([ xX])(\]\s+)(.*?)\s*$/;
const UNTICKED_PREFIX = /^( ?[-*+]\s+\[) \]/;
// A leading "User:" / "Agent:" tag, bold or plain, with the colon inside or outside the bold.
const TAG = /^\s*\*{0,2}(user|agent)\*{0,2}\s*:\s*\*{0,2}\s*/i;

const normalise = (text: string): string =>
  text.replace(/\s+/g, " ").trim().toLowerCase();

/** Strips a leading User:/Agent: tag so matching and keys are tag-insensitive. */
const stripTag = (text: string): string => text.replace(TAG, "");

const tagOf = (text: string): QuestionTag => {
  const match = text.match(TAG);
  return match ? (match[1].toLowerCase() as "user" | "agent") : null;
};

interface Located extends OpenQuestion {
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
        // Another label (e.g. "**Design**", "**Notes**") ends a bold-label section.
        sectionLevel = null;
      }
      return;
    }

    const item = line.match(CHECKBOX);
    if (!item || item[4].length === 0) return;

    const text = item[4];
    // Inside an Open-questions section every checkbox is a question; elsewhere, only a checkbox
    // carrying a User:/Agent: tag is one (tagged questions can be placed anywhere in the body).
    if (sectionLevel === null && tagOf(text) === null) return;
    const normalised = normalise(stripTag(text));
    const occurrence = occurrences.get(normalised) ?? 0;
    occurrences.set(normalised, occurrence + 1);

    found.push({
      id: `Q${found.length + 1}`,
      text,
      tag: tagOf(text),
      checked: item[2] !== " ",
      key: `${normalised}#${occurrence}`,
      line: index,
    });
  });

  return found;
};

/** Every open-question checkbox in the body, in order. Empty when there is no section. */
export const parseOpenQuestions = (body: string): OpenQuestion[] =>
  locate(body).map(({ line: _line, ...question }) => question);

/** The unticked questions tagged User: -- the ones only a person can answer. */
export const unansweredUserQuestions = (body: string): OpenQuestion[] =>
  parseOpenQuestions(body).filter((q) => q.tag === "user" && !q.checked);

/** The question's text without its User:/Agent: tag. */
export const questionText = (question: OpenQuestion): string => stripTag(question.text).trim();

/**
 * Ticks the questions whose keys are given, changing only the space inside `[ ]` of those
 * items. Keys that no longer match an item (edited or removed) are skipped. Returns the new
 * body and the keys it actually ticked; already-ticked items are left alone and not counted.
 */
export const tickOpenQuestions = (
  body: string,
  keys: Iterable<string>,
): { body: string; ticked: string[] } => {
  const wanted = new Set(keys);
  const lines = splitLines(body);
  const ticked: string[] = [];

  for (const question of locate(body)) {
    if (!wanted.has(question.key) || question.checked) continue;
    lines[question.line] = lines[question.line].replace(UNTICKED_PREFIX, "$1x]");
    ticked.push(question.key);
  }

  return { body: lines.join("\n"), ticked };
};

/**
 * Keys of the unticked open questions whose text matches one of the agent's answered questions.
 * Matching ignores the User:/Agent: tag prefix and is case/whitespace-insensitive, so the agent
 * may echo the question with or without its tag. An answer matching no question is dropped.
 */
export const answeredQuestionKeys = (
  body: string,
  answers: Iterable<string>,
): string[] => {
  const wanted = new Set([...answers].map((a) => normalise(stripTag(a))));
  return parseOpenQuestions(body)
    .filter((q) => !q.checked && wanted.has(normalise(stripTag(q.text))))
    .map((q) => q.key);
};
