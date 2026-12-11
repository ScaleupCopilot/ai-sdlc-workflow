// Ticks the acceptance criteria the verify agent passed, in the linked issue's body.
// Runs in its own workflow step after the agent, with GH_TOKEN; the agent never has a token.
// Only flips `[ ]` to `[x]` on the passed items: no other text in the body changes.
// Usage: npx tsx .sandcastle/agents-workflow/verify/tick-criteria.ts
import * as fs from "node:fs";
import * as path from "node:path";
import {
  fail,
  gh,
  outputDir,
  readContextFile,
  required,
  writeText,
} from "../shared/common";
import {
  tickAcceptanceCriteria,
  VERIFY_TICKS_FILE,
} from "../shared/acceptance-criteria";

/** One-line outcome the workflow adds to the status comment. */
const SUMMARY_FILE = "tick_summary.txt";

const PR_NUMBER = required("PR_NUMBER");
const BRANCH_HEAD_SHA = required("BRANCH_HEAD_SHA");

try {
  const raw = readContextFile(VERIFY_TICKS_FILE);
  if (!raw) {
    throw new Error(`${VERIFY_TICKS_FILE} not found in OUTPUT_DIR; the verify step must run first`);
  }
  const { issueNumber, keys } = JSON.parse(raw) as {
    issueNumber: string;
    keys: string[];
  };

  if (!issueNumber || keys.length === 0) {
    writeText(SUMMARY_FILE, "");
    console.log("No passed criteria to tick.");
    process.exit(0);
  }

  // A push since this run started means the verdicts describe an older diff.
  const currentHead = gh(["pr", "view", PR_NUMBER, "--json", "headRefOid", "--jq", ".headRefOid"]).trim();
  if (currentHead !== BRANCH_HEAD_SHA) {
    const message = `Branch moved during verification (\`${BRANCH_HEAD_SHA.slice(0, 7)}\` → \`${currentHead.slice(0, 7)}\`); left the issue's checkboxes unchanged.`;
    writeText(SUMMARY_FILE, message);
    console.log(message);
    process.exit(0);
  }

  // Re-fetch right before editing so changes made while the agent ran are kept.
  const { body } = JSON.parse(gh(["issue", "view", issueNumber, "--json", "body"])) as {
    body: string;
  };
  const result = tickAcceptanceCriteria(body, keys);
  const skipped = keys.length - result.ticked.length;

  if (result.ticked.length > 0) {
    const bodyFile = path.join(outputDir(), "issue_body_ticked.md");
    fs.writeFileSync(bodyFile, result.body);
    gh(["issue", "edit", issueNumber, "--body-file", bodyFile]);
  }

  const message =
    `Ticked ${result.ticked.length} verified criteria on #${issueNumber}` +
    (skipped > 0 ? ` (${skipped} already ticked or changed since the run started).` : ".");
  writeText(SUMMARY_FILE, message);
  console.log(message);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
