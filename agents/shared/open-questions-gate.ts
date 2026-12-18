// Preflight: refuses to start an implementation while the issue still has unticked User:
// open questions -- ones only a person can answer. Runs in prepare, with GH_TOKEN.
// Writes `blocked=true|false` and, when blocked, a one-line `message` to $GITHUB_OUTPUT.
// Agent: and untagged questions never block: the agent may settle those itself.
// Usage: npx tsx agents/shared/open-questions-gate.ts
import * as fs from "node:fs";
import { fail, gh, required } from "./common";
import { questionText, unansweredUserQuestions } from "./open-questions";

const ISSUE_NUMBER = required("ISSUE_NUMBER");
const TRIGGER_LABEL = required("TRIGGER_LABEL");
const MAX_LISTED = 5;
const MAX_QUESTION_CHARS = 200;

const setOutput = (name: string, value: string): void => {
  const file = process.env.GITHUB_OUTPUT;
  if (file) fs.appendFileSync(file, `${name}=${value.replace(/[\r\n]+/g, " ")}\n`);
};

try {
  const { body } = JSON.parse(gh(["issue", "view", ISSUE_NUMBER, "--json", "body"])) as {
    body: string | null;
  };
  const open = unansweredUserQuestions(body ?? "");

  if (open.length === 0) {
    console.log(`No unanswered User: questions on #${ISSUE_NUMBER}.`);
    setOutput("blocked", "false");
    process.exit(0);
  }

  const listed = open
    .slice(0, MAX_LISTED)
    .map((q) => {
      const text = questionText(q);
      return `"${text.length > MAX_QUESTION_CHARS ? `${text.slice(0, MAX_QUESTION_CHARS)}…` : text}"`;
    })
    .join("; ");
  const more = open.length > MAX_LISTED ? ` (and ${open.length - MAX_LISTED} more)` : "";
  const message =
    `#${ISSUE_NUMBER} has ${open.length} unanswered question(s) for you: ${listed}${more}. ` +
    `Answer them in the issue and tick their boxes, then re-add \`${TRIGGER_LABEL}\`.`;

  console.log(message);
  setOutput("blocked", "true");
  setOutput("message", message);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
