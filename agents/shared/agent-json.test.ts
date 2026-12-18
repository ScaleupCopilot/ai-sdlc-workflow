// Run: npx tsx --test agents/shared/agent-json.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTaggedJson } from "./agent-json";

describe("parseTaggedJson", () => {
  it("parses a clean JSON object inside the tag unchanged", () => {
    const transcript = `prelude\n<output>\n{"summary": "ok", "n": 1}\n</output>\ntrailer`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), {
      summary: "ok",
      n: 1,
    });
  });

  it("repairs literal newlines inside a string value", () => {
    const transcript = `<output>\n{"summary": "line one\nline two"}\n</output>`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), {
      summary: "line one\nline two",
    });
  });

  it("strips a wrapping json code fence", () => {
    const transcript =
      "<output>\n```json\n{\"a\": true}\n```\n</output>";
    assert.deepEqual(parseTaggedJson(transcript, "output"), { a: true });
  });

  it("removes a trailing comma in an object and an array", () => {
    const transcript = `<output>{"items": [1, 2,], "done": true,}</output>`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), {
      items: [1, 2],
      done: true,
    });
  });

  it("trims prose before and after the JSON inside the tag", () => {
    const transcript = `<output>Here is the result:\n{"ok": 1}\nThat's all.</output>`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), { ok: 1 });
  });

  it("takes content to the end of the string when the closing tag is missing", () => {
    const transcript = `noise\n<output>\n{"ok": true}\n`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), { ok: true });
  });

  it("uses the LAST tagged block when there are two", () => {
    const transcript = `<output>{"which": "first"}</output>\nmore\n<output>{"which": "second"}</output>`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), {
      which: "second",
    });
  });

  it("throws when there is no tag or no JSON at all", () => {
    assert.throws(() => parseTaggedJson("no tags here", "output"));
    assert.throws(() => parseTaggedJson("<output>not json</output>", "output"));
  });

  it("does not truncate a string value that contains braces, brackets and escaped quotes", () => {
    const transcript = `<output>{"body": "a {nested} value with [brackets] and a \\"quote\\""}</output>`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), {
      body: 'a {nested} value with [brackets] and a "quote"',
    });
  });

  it("parses a top-level array", () => {
    const transcript = `<output>\n[{"a": 1}, {"b": 2}]\n</output>`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), [
      { a: 1 },
      { b: 2 },
    ]);
  });

  it("escapes raw control characters other than newline/CR/tab inside a string", () => {
    // A vertical tab (U+000B) and a form feed (U+000C) have no short JSON escape;
    // JSON.parse rejects them raw, so the repair must \\u-escape them.
    const transcript = `<output>{"body": "a\u000bb\u000cc"}</output>`;
    assert.deepEqual(parseTaggedJson(transcript, "output"), {
      body: "a\u000bb\u000cc",
    });
  });

  it("truncates (and therefore rejects) when a string value contains the closing tag", () => {
    // The literal </output> closes the block early — this is why each
    // extraction.md forbids emitting the bare closing tag inside a string.
    const transcript = `<output>{"body": "mentions the </output> tag"}</output>`;
    assert.throws(() => parseTaggedJson(transcript, "output"));
  });

  it("rejects prose that carries JSON punctuation around the block (out of scope)", () => {
    // Bracket/brace-bearing prose lands the span on the wrong character; the
    // parser only absorbs punctuation-free preamble, so this fails cleanly into
    // the caller's failure path.
    const transcript = `<output>Here is the result [see notes]:\n{"ok": 1}</output>`;
    assert.throws(() => parseTaggedJson(transcript, "output"));
  });
});
