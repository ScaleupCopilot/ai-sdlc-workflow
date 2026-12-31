// Fetches the issue context from GitHub and writes it to OUTPUT_DIR for the agent step to read.
// Runs in the prepare job with GH_TOKEN, so the agent step never needs a token. Fails the job when
// the fetch fails, instead of leaving the agent an empty file.
// Usage: npx tsx agents/shared/fetch-issue-context.ts <issue-number>
import { fail, ISSUE_CONTEXT_FILE, writeText } from "./common";
import { fetchIssueContext } from "./issue-context";

const issueNumber = process.argv[2];

try {
  if (!issueNumber) {
    throw new Error("usage: fetch-issue-context.ts <issue-number>");
  }
  writeText(ISSUE_CONTEXT_FILE, fetchIssueContext(issueNumber));
  console.log(`Wrote ${ISSUE_CONTEXT_FILE} for issue #${issueNumber}.`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  fail(`could not fetch issue #${issueNumber ?? "?"}: ${message}`);
}
