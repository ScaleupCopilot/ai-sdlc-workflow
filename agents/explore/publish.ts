// Ticks the open questions the explore agent answered, after the agent step. Runs with GH_TOKEN.
// The agent step holds no token, so it only emits the answers (answered_questions.json); this
// step re-reads the issue body just before editing -- so a concurrent human edit is never
// clobbered -- ticks the matching checkboxes (only `[ ]` -> `[x]`, never unticks), and edits the
// body only when something changed. The prose answers live in the exploration comment already.
// Usage: npx tsx .sandcastle/agents-workflow/explore/publish.ts
import { fail, gh, readContextFile, required } from "../shared/common";
import { answeredQuestionKeys, tickOpenQuestions } from "../shared/open-questions";

interface AnsweredQuestion {
  readonly question: string;
  readonly answer: string;
}

const ISSUE_NUMBER = required("ISSUE_NUMBER");

const issueBody = (issueNumber: string): string =>
  (JSON.parse(gh(["issue", "view", issueNumber, "--json", "body"])) as { body: string }).body;

try {
  const raw = readContextFile("answered_questions.json");
  const answered: AnsweredQuestion[] = raw ? (JSON.parse(raw) as AnsweredQuestion[]) : [];

  if (answered.length === 0) {
    console.log("The agent settled no open questions; nothing to tick.");
    process.exit(0);
  }

  // Re-read the body right before editing, and tick by key, so a question a human edited while
  // the agent ran no longer matches and is left alone.
  const body = issueBody(ISSUE_NUMBER);
  const keys = answeredQuestionKeys(body, answered.map((a) => a.question));
  const { body: ticked, ticked: tickedKeys } = tickOpenQuestions(body, keys);

  if (tickedKeys.length === 0) {
    console.log(
      `The agent answered ${answered.length} question(s), but none still matched an unticked checkbox on #${ISSUE_NUMBER}.`,
    );
    process.exit(0);
  }

  gh(["issue", "edit", ISSUE_NUMBER, "--body", ticked]);
  console.log(`Ticked ${tickedKeys.length} open question(s) on #${ISSUE_NUMBER}.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
