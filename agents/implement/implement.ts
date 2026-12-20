import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import {
  agent,
  baseRef,
  fail,
  git,
  ISSUE_CONTEXT_FILE,
  outputDir,
  readContextFile,
  required,
  writeText,
} from "../shared/common";
import { loadAgentsConfig, projectDocs } from "../shared/agents-config";
import { resolvePrompt } from "../shared/prompts";
import { assertSkillsLoaded, clearSkillUnavailable } from "../shared/required-skills";

const ISSUE_NUMBER = required("ISSUE_NUMBER");
const ISSUE_TITLE = required("ISSUE_TITLE");
const BRANCH = required("BRANCH");

try {
  const issueContext =
    readContextFile(ISSUE_CONTEXT_FILE).trim() ||
    `Issue #${ISSUE_NUMBER}: ${ISSUE_TITLE}`;

  const config = loadAgentsConfig();
  clearSkillUnavailable();
  const result = await sandcastle.run({
    name: `implement-#${ISSUE_NUMBER}`,
    agent: agent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: resolvePrompt("implement", { required: ["ISSUE_CONTEXT_PATH", "BRANCH", "PR_BODY_FILE"] }),
    promptArgs: {
      ISSUE_NUMBER,
      ISSUE_TITLE,
      BRANCH,
      BASE_BRANCH: config.baseBranch,
      PROJECT_DOCS: projectDocs(config),
      // The issue context goes to a file so a big body can't overflow opencode's argv limit.
      ISSUE_CONTEXT_PATH: writeText("issue_context_prompt.txt", issueContext),
      // ponytail: deprecated inline alias, kept one release for old-name overrides (issue #30).
      ISSUE_CONTEXT: issueContext,
      PR_BODY_FILE: path.join(outputDir(), "agent-pr-body.md"),
    },
  });

  // Before the commit checks, so the agent's reason reaches fail().
  assertSkillsLoaded();

  const commitsAhead = Number(git(["rev-list", "--count", `${baseRef()}..HEAD`]).trim());
  if (!Number.isFinite(commitsAhead) || commitsAhead === 0) {
    fail("Agent finished but no commits were made on the branch.");
  }

  console.log(`Implementation produced ${commitsAhead} commit(s).`);
  console.log(`Commits this run: ${result.commits.length}.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
