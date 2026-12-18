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
});
