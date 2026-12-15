// Fetches PR context from GitHub and writes it to OUTPUT_DIR for the agent step to read.
// Runs in its own workflow step with GH_TOKEN, so the agent step never needs a token.
// Usage: npx tsx .sandcastle/agents-workflow/shared/fetch-context.ts <pr-number>
import { fail, writeJson } from "./common";
import { fetchPullRequestData, PR_CONTEXT_FILE } from "./review-context";

const prNumber = process.argv[2];

try {
  if (!prNumber) {
    throw new Error("usage: fetch-context.ts <pr-number>");
  }
  writeJson(PR_CONTEXT_FILE, fetchPullRequestData(prNumber));
  console.log(`Wrote ${PR_CONTEXT_FILE} for PR #${prNumber}.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
