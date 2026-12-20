import * as fs from "node:fs";
import * as path from "node:path";
import * as sandcastle from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import {
  agent,
  fail,
  required,
  sh,
  writeJson,
  writeText,
} from "../shared/common";
import { loadAgentsConfig, projectDocs } from "../shared/agents-config";
import { resolvePrompt } from "../shared/prompts";
import { loadPullRequestContext } from "../shared/review-context";
import {
  filterInlineComments,
  filterReplies,
  reviewOutputSchema,
} from "../shared/review-output";
import { runWithExtraction } from "../shared/run-with-extraction";

const PR_NUMBER = required("PR_NUMBER");
const BRANCH = required("BRANCH");

try {
  const context = loadPullRequestContext();
  const config = loadAgentsConfig();

  const result = await runWithExtraction({
    name: `review-pr-${PR_NUMBER}`,
    agent: agent(),
    sandbox: noSandbox(),
    logging: { type: "stdout" },
    promptFile: resolvePrompt("review", { required: ["DIFF_PATH", "PR_COMMENTS_PATH", "LINKED_ISSUE"] }),
    promptArgs: {
      PR_NUMBER,
      BRANCH,
      PR_TITLE: context.prTitle,
      ISSUE_NUMBER: context.issueNumber || "(none)",
      ISSUE_TITLE: context.issueTitle || "(no linked issue)",
      LINKED_ISSUE: context.linkedIssue,
      // Large values go to files so a big diff/comment set can't overflow opencode's argv limit.
      DIFF_PATH: writeText("diff.txt", context.diff),
      PR_COMMENTS_PATH: writeText("pr_comments.json", context.prCommentsJson),
      // ponytail: deprecated inline aliases, kept one release for old-name overrides (issue #30).
      DIFF_TO_MAIN: context.diff,
      PR_COMMENTS_JSON: context.prCommentsJson,
      BASE_BRANCH: config.baseBranch,
      PROJECT_DOCS: projectDocs(config),
    },
    output: sandcastle.Output.object({
      tag: "output",
      schema: reviewOutputSchema,
    }),
    extractionPrompt: fs.readFileSync(
      path.join(import.meta.dirname, "extraction.md"),
      "utf8",
    ),
  });

  const validInlineComments = filterInlineComments(
    result.output.inlineComments,
    context.diffLines,
  );
  const validReplies = filterReplies(
    result.output.replies,
    context.validReplyIds,
  );
  const headSha = sh("git rev-parse HEAD").trim();

  writeJson("review_payload.json", {
    commit_id: headSha,
    event: "COMMENT",
    body: result.output.summary,
    comments: validInlineComments.map((comment) => ({
      path: comment.path,
      line: comment.line,
      side: "RIGHT",
      body: comment.body,
    })),
  });
  writeJson("replies.json", validReplies);
  writeText("summary.md", result.output.summary);

  // Review only comments; implement-pr makes the fixes. Publish never pushes, so any commit the
  // agent made anyway is dropped with the runner.
  if (result.commits.length > 0) {
    console.log(
      `::warning::The review agent made ${result.commits.length} commit(s) despite its instructions; they are discarded.`,
    );
  }

  console.log("Review complete.");
  console.log(`Inline comments: ${validInlineComments.length}.`);
  console.log(`Replies: ${validReplies.length}.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
