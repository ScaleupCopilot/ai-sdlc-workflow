/**
 * Extracts and repairs a tagged JSON block from an agent transcript.
 *
 * Used on the single-run extraction path (harnesses that cannot resume a
 * session — see run-with-extraction.ts), where sandcastle's own fence-aware
 * extraction is too strict: it rejects the messy payloads a single run tends to
 * emit. This parser is deliberately forgiving — it strips code fences and
 * surrounding prose and repairs the two faults models emit most often (trailing
 * commas and un-escaped control characters inside strings) — while staying
 * schema-agnostic. Validation stays with the caller via the output schema.
 */

/** Strips a wrapping Markdown code fence (```json … ``` or ``` … ```). */
const stripFence = (text: string): string => {
  const match = text.match(/^```[^\n]*\n([\s\S]*?)\n?```$/);
  return match ? match[1].trim() : text;
};

/** Index of the first `{` or `[`, or -1 when neither appears. */
const firstJsonChar = (text: string): number => {
  const brace = text.indexOf("{");
  const bracket = text.indexOf("[");
  if (brace === -1) return bracket;
  if (bracket === -1) return brace;
  return Math.min(brace, bracket);
};

/** Index of the last `}` or `]`, or -1 when neither appears. */
const lastJsonChar = (text: string): number =>
  Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));

/** JSON escapes for every control character JSON.parse rejects raw (U+0000–U+001F). */
const escapeControlChar = (ch: string): string => {
  switch (ch) {
    case "\n":
      return "\\n";
    case "\r":
      return "\\r";
    case "\t":
      return "\\t";
    case "\b":
      return "\\b";
    case "\f":
      return "\\f";
    default:
      return `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
  }
};

/**
 * A single string-aware pass that drops trailing commas (a comma whose next
 * non-whitespace character is `}` or `]`) and escapes every raw control
 * character (U+0000–U+001F, which JSON.parse rejects unescaped) that appears
 * inside string literals. Working inside a scan means neither repair can corrupt
 * a comma or control character that is part of a string value.
 */
const repairJson = (text: string): string => {
  let out = "";
  let inString = false;
  let escape = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        out += ch;
        escape = false;
      } else if (ch === "\\") {
        out += ch;
        escape = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch < " ") {
        out += escapeControlChar(ch);
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === '"') {
      out += ch;
      inString = true;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (j < text.length && (text[j] === "}" || text[j] === "]")) {
        continue; // drop the trailing comma
      }
    }
    out += ch;
  }
  return out;
};

/**
 * Extracts the JSON payload from the LAST `<tag>…</tag>` block in `transcript`,
 * repairs it, and returns the parsed value. Throws with a descriptive message
 * when no usable JSON remains; the caller turns that into the agent's failure
 * path.
 */
export const parseTaggedJson = (transcript: string, tag: string): unknown => {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const openIdx = transcript.lastIndexOf(open);
  if (openIdx === -1) {
    throw new Error(`No <${tag}> block found in the transcript.`);
  }

  // Cut at the FIRST closing tag after the last opening tag. A string value
  // that itself contains the literal `</tag>` therefore truncates the block —
  // and on the single-run path the completionSignal already stopped the agent
  // at that same substring, so the bytes are gone before we see them. Hence
  // each extraction.md forbids emitting the bare closing tag inside a string.
  let body = transcript.slice(openIdx + open.length);
  const closeIdx = body.indexOf(close);
  if (closeIdx !== -1) {
    body = body.slice(0, closeIdx);
  }
  body = stripFence(body.trim());

  // Trimming prose is best-effort: we take the span from the first `{`/`[` to
  // the last `}`/`]`. Prose that itself contains JSON punctuation (e.g. "see
  // [notes] below:") lands the span on the wrong character and parsing fails
  // into the caller's failure path. That is out of scope — extraction.md tells
  // the agent to emit nothing outside the block, so prose here is already a
  // contract violation; we repair the common punctuation-free preamble only.
  const start = firstJsonChar(body);
  const end = lastJsonChar(body);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`No JSON object or array found inside <${tag}>.`);
  }

  const repaired = repairJson(body.slice(start, end + 1));
  try {
    return JSON.parse(repaired);
  } catch (error) {
    throw new Error(
      `Failed to parse JSON inside <${tag}>: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
};
