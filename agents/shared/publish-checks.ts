// Checks the agent job's output before the publish job acts on it. The agent job ran PR code,
// so its files are untrusted: each file an agent publishes must have the shape its publish
// step expects, and nothing may widen what the App token does (a review that approves, a
// triage label that starts another agent).
//
// Usage, in the publish job after the artifacts are merged into OUTPUT_DIR:
//   agent-tsx agents/shared/publish-checks.ts outputs <agent>
//   agent-tsx agents/shared/publish-checks.ts fence <base-sha> <head-sha>   (from the checkout)
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { fenceViolations, parseRawDiff } from "./feature-map-fence";

/** GitHub's limit for a comment or review body. */
const MAX_TEXT = 65_536;

type Check = (value: unknown, label: string) => string[];

const text: Check = (value, label) =>
  typeof value !== "string"
    ? [`${label} must be a string`]
    : value.length > MAX_TEXT
      ? [`${label} is over ${MAX_TEXT} characters`]
      : [];

const optional =
  (check: Check): Check =>
  (value, label) =>
    value === undefined || value === null ? [] : check(value, label);

/** Present, and either null or passing the check (unlike optional, a missing key fails). */
const nullable =
  (check: Check): Check =>
  (value, label) =>
    value === null ? [] : value === undefined ? [`${label} is missing`] : check(value, label);

const bool: Check = (value, label) => (typeof value === "boolean" ? [] : [`${label} must be true or false`]);

const positiveInt: Check = (value, label) =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? [] : [`${label} must be a positive integer`];

const oneOf =
  (...allowed: string[]): Check =>
  (value, label) =>
    allowed.includes(value as string) ? [] : [`${label} must be ${allowed.join(" or ")}`];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** An object with exactly these optional-or-required keys and no others. */
const object =
  (fields: Record<string, Check>): Check =>
  (value, label) => {
    if (!isRecord(value)) return [`${label} must be an object`];
    const unexpected = Object.keys(value)
      .filter((key) => !(key in fields))
      .map((key) => `${label} has unexpected key \`${key}\``);
    return [...unexpected, ...Object.entries(fields).flatMap(([key, check]) => check(value[key], `${label}.${key}`))];
  };

const anyObject: Check = (value, label) => (isRecord(value) ? [] : [`${label} must be an object`]);

const array =
  (item: Check): Check =>
  (value, label) =>
    Array.isArray(value) ? value.flatMap((entry, index) => item(entry, `${label}[${index}]`)) : [`${label} must be an array`];

/** A triage label must not be in the agents' own namespace, where adding it starts an agent. */
const topicalLabel: Check = (value, label) => {
  const problems = text(value, label);
  if (problems.length > 0) return problems;
  return /^agent[:-]/i.test(value as string) ? [`${label} \`${value}\` is in the agent namespace`] : [];
};

/** A GraphQL node id. Rejects '@file' values and anything path-like before the publish job uses it. */
const nodeId: Check = (value, label) => {
  const problems = text(value, label);
  if (problems.length > 0) return problems;
  return /^[A-Za-z0-9_=-]{1,200}$/.test(value as string) ? [] : [`${label} is not a valid node id`];
};

const reply = object({ commentId: nodeId, body: text, resolved: optional(bool), threadId: optional(nodeId) });
const sha: Check = (value, label) =>
  typeof value === "string" && /^[0-9a-f]{7,40}$/i.test(value) ? [] : [`${label} must be a commit SHA`];
const implementReply = object({
  commentId: nodeId,
  body: text,
  resolved: optional(bool),
  threadId: optional(nodeId),
  outcome: oneOf("fixed", "declined", "open"),
  commit: optional(sha),
});
const inlineComment = object({ path: text, line: positiveInt, body: text, side: optional(oneOf("RIGHT")) });

type FileSpec = { kind: "json"; check: Check } | { kind: "text" } | { kind: "flag"; values: string[] };

const json = (check: Check): FileSpec => ({ kind: "json", check });
const markdown: FileSpec = { kind: "text" };
const flag = (...values: string[]): FileSpec => ({ kind: "flag", values });
const trueFalse = flag("true", "false");

/** The files each agent's publish steps read from OUTPUT_DIR. */
export const AGENT_OUTPUTS: Record<string, Record<string, FileSpec>> = {
  plan: {
    "comment.md": markdown,
    "answered_questions.json": json(array(object({ question: text, answer: text }))),
  },
  review: {
    "review_payload.json": json(
      object({
        commit_id: optional(text),
        // A COMMENT review only: an APPROVE from the App could satisfy branch protection.
        event: (value, label) => (value === "COMMENT" ? [] : [`${label}: event must be COMMENT`]),
        body: text,
        comments: array(inlineComment),
      }),
    ),
    "replies.json": json(array(reply)),
    "summary.md": markdown,
  },
  "implement-pr": {
    "has_commits.txt": trueFalse,
    "implement_thread_replies.json": json(array(implementReply)),
    "implement_new_inline_comments.json": json(array(inlineComment)),
    "implement_top_level_comments.json": json(array(object({ body: text }))),
  },
  "update-branch": {
    "should_push.txt": trueFalse,
    "comment.md": markdown,
  },
  verify: {
    // verify/publish.ts matches each verdict to a criterion from the prepare job's plan, so only
    // the outer shape is checked here.
    "verify_result.json": json(object({ summary: text, criteria: array(anyObject) })),
  },
  triage: {
    "triage_result.json": json(
      object({
        reformatted: bool,
        formattedBody: optional(text),
        labels: array(topicalLabel),
        formatSummary: text,
        duplicateOf: nullable(positiveInt),
        dedupeRationale: text,
      }),
    ),
  },
  implement: { "agent-pr-body.md": markdown },
  "bug-fix": { "agent-pr-body.md": markdown },
  "feature-map": { "has_commits.txt": trueFalse },
};

/** ccusage output is only shown as numbers; anything else is dropped rather than posted. */
const usageIsNumeric = (raw: string): boolean => {
  try {
    const totals = (JSON.parse(raw) as { totals?: Record<string, unknown> }).totals;
    if (typeof totals !== "object" || totals === null) return false;
    return Object.values(totals).every((value) => typeof value === "number" && Number.isFinite(value));
  } catch {
    return false;
  }
};

/** Problems with the files `agent` publishes from `dir`. Files the agent didn't write are skipped. */
export const checkOutputs = (agent: string, dir: string): string[] => {
  const specs = AGENT_OUTPUTS[agent];
  if (!specs) throw new Error(`unknown agent ${agent}`);

  const usage = path.join(dir, "usage.json");
  if (fs.existsSync(usage) && !usageIsNumeric(fs.readFileSync(usage, "utf8"))) {
    console.warn("::warning::publish-checks: dropping usage.json, its totals are not all numbers");
    fs.rmSync(usage);
  }

  return Object.entries(specs).flatMap(([name, spec]) => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) return [];
    if (!fs.lstatSync(file).isFile()) return [`${name} is not a regular file`];
    const raw = fs.readFileSync(file, "utf8");
    switch (spec.kind) {
      case "text":
        return text(raw, name);
      case "flag":
        return spec.values.includes(raw.trim()) ? [] : [`${name} must be one of ${spec.values.join(", ")}`];
      case "json": {
        let value: unknown;
        try {
          value = JSON.parse(raw);
        } catch {
          return [`${name} is not valid JSON`];
        }
        return spec.check(value, name);
      }
    }
  });
};

/** Feature-map fence violations between two commits of the repo at `repoDir`. */
export const fenceCheck = (repoDir: string, base: string, head: string): string[] =>
  fenceViolations(
    parseRawDiff(
      execFileSync("git", ["diff", "--raw", "-z", "--no-renames", base, head], {
        cwd: repoDir,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      }),
    ),
  );

const isCli = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  const [command, ...args] = process.argv.slice(2);
  let problems: string[];
  if (command === "outputs" && args.length === 1) {
    problems = checkOutputs(args[0], process.env.OUTPUT_DIR ?? "/tmp");
  } else if (command === "fence" && args.length === 2) {
    problems = fenceCheck(process.cwd(), args[0], args[1]);
  } else {
    console.error("usage: publish-checks.ts outputs <agent> | fence <base> <head>");
    process.exit(2);
  }
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    if (command === "outputs") {
      const reason = `The agent's output failed checks: ${problems.slice(0, 3).join("; ")}`;
      fs.writeFileSync(path.join(process.env.OUTPUT_DIR ?? "/tmp", "failure_reason.txt"), reason);
    }
    process.exit(1);
  }
  console.log(command === "outputs" ? `The ${args[0]} output passed its checks.` : "Inside the fence.");
}
