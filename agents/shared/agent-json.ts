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

/**
 * A single string-aware pass that drops trailing commas (a comma whose next
 * non-whitespace character is `}` or `]`) and escapes raw newlines, carriage
 * returns and tabs that appear inside string literals. Working inside a scan
 * means neither repair can corrupt a comma or control character that is part of
 * a string value.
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
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\t") {
        out += "\\t";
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

  let body = transcript.slice(openIdx + open.length);
  const closeIdx = body.indexOf(close);
  if (closeIdx !== -1) {
    body = body.slice(0, closeIdx);
  }
  body = stripFence(body.trim());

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
