import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import {
  agent,
  fail,
  required,
  writeJson,
  writeText,
} from "../shared/common";
import { loadAgentsConfig, projectDocs } from "../shared/agents-config";
import { resolvePrompt } from "../shared/prompts";
import { loadPullRequestContext } from "../shared/review-context";
import {
  filterInlineComments,
  filterReplies,
  implementPrOutputSchema,
} from "../shared/review-output";
import { runWithExtraction } from "../shared/run-with-extraction";

const PR_NUMBER = required("PR_NUMBER");
const BRANCH = required("BRANCH");

try {
  const context = loadPullRequestContext();
  const config = loadAgentsConfig();

  const result = await runWithExtraction({
    name: `implement-pr-${PR_NUMBER}`,
    agent: agent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: resolvePrompt("implement-pr", { required: ["DIFF_PATH", "PR_COMMENTS_PATH", "LINKED_ISSUE"] }),
    promptArgs: {
      PR_NUMBER,
      BRANCH,
      PR_TITLE: context.prTitle,
      ISSUE_NUMBER: context.issueNumber || "(none)",
      ISSUE_TITLE: context.issueTitle || "(no linked issue)",
      LINKED_ISSUE: context.linkedIssue,
      BASE_BRANCH: config.baseBranch,
      PROJECT_DOCS: projectDocs(config),
      // Large values go to files so a big diff/comment set can't overflow opencode's argv limit.
      DIFF_PATH: writeText("diff.txt", context.diff),
      PR_COMMENTS_PATH: writeText("pr_comments.json", context.prCommentsJson),
      // ponytail: deprecated inline aliases, kept one release for old-name overrides (issue #30).
      DIFF_TO_MAIN: context.diff,
      PR_COMMENTS_JSON: context.prCommentsJson,
    },
    output: sandcastle.Output.object({
      tag: "output",
      schema: implementPrOutputSchema,
    }),
    extractionPrompt: fs.readFileSync(
      path.join(import.meta.dirname, "extraction.md"),
      "utf8",
    ),
  });

  const threadReplies = filterReplies(
    result.output.threadReplies,
    context.validReplyIds,
  ).map((reply) => ({
    ...reply,
    threadId: context.threadIdByCommentId.get(reply.commentId),
  }));
  const newInlineComments = filterInlineComments(
    result.output.newInlineComments,
    context.diffLines,
  );
  const hasCommits = result.commits.length > 0;

  if (
    !hasCommits &&
    threadReplies.length === 0 &&
    newInlineComments.length === 0 &&
    result.output.topLevelComments.length === 0
  ) {
    fail("Agent finished but made no commits and emitted no comments.");
  }

  writeText("has_commits.txt", hasCommits ? "true" : "false");
  writeJson("implement_thread_replies.json", threadReplies);
  writeJson("implement_new_inline_comments.json", newInlineComments);
  writeJson(
    "implement_top_level_comments.json",
    result.output.topLevelComments,
  );

  console.log("Implement PR complete.");
  console.log(`Commits: ${result.commits.length}.`);
  console.log(`Thread replies: ${threadReplies.length}.`);
  console.log(`Inline comments: ${newInlineComments.length}.`);
  console.log(`Top-level comments: ${result.output.topLevelComments.length}.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
