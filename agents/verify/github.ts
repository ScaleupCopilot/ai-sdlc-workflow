// GitHub calls for the verify steps that hold a token (prepare.ts, publish.ts). Never imported
// by verify.ts: the agent step has no token. `gh` resolves to the retry wrapper on PATH.
import * as fs from "node:fs";
import * as path from "node:path";
import { gh, outputDir } from "../shared/common";
import type { RawComment } from "../shared/verify-comments";

export const VERIFIED_LABEL = "agent-verified";

/** The App's bot login, e.g. "ai-sdlc-workflow[bot]", from the token step's app-slug output. */
export const botLogin = (appSlug: string): string => `${appSlug}[bot]`;

/** Every top-level comment on a PR or issue (PR comments are issue comments in the REST API). */
export const listComments = (number: string): RawComment[] =>
  gh([
    "api",
    "--paginate",
    `repos/{owner}/{repo}/issues/${number}/comments`,
    "--jq",
    ".[] | {id, login: .user.login, body} | tojson",
  ])
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as RawComment);

export const issueBody = (issueNumber: string): string =>
  (JSON.parse(gh(["issue", "view", issueNumber, "--json", "body"])) as { body: string }).body;

export const prHeadSha = (prNumber: string): string =>
  gh(["pr", "view", prNumber, "--json", "headRefOid", "--jq", ".headRefOid"]).trim();

const bodyFile = (name: string, body: string): string => {
  const file = path.join(outputDir(), name);
  fs.writeFileSync(file, body);
  return file;
};

export const editIssueBody = (issueNumber: string, body: string): void => {
  gh(["issue", "edit", issueNumber, "--body-file", bodyFile("issue_body.md", body)]);
};

export const createPrComment = (prNumber: string, body: string): void => {
  gh(["pr", "comment", prNumber, "--body-file", bodyFile("new_comment.md", body)]);
};

export const createIssueComment = (issueNumber: string, body: string): void => {
  gh(["issue", "comment", issueNumber, "--body-file", bodyFile("new_issue_comment.md", body)]);
};

export const editComment = (commentId: number, body: string): void => {
  gh([
    "api",
    "-X",
    "PATCH",
    `repos/{owner}/{repo}/issues/comments/${commentId}`,
    "-F",
    `body=@${bodyFile("edited_comment.md", body)}`,
  ]);
};

/**
 * Adds or removes the agent-verified label on the PR and, when one is linked, its issue, so
 * the ticket shows the same state as the PR. Creates the label first if the repo lacks it.
 */
export const setVerifiedLabel = (
  prNumber: string,
  issueNumber: string | null | undefined,
  verified: boolean,
): void => {
  const targets: ["pr" | "issue", string][] = [["pr", prNumber]];
  if (issueNumber) targets.push(["issue", issueNumber]);
  if (verified) {
    try {
      // Fails when the label exists, which is fine: an existing label is never overwritten.
      gh([
        "label",
        "create",
        VERIFIED_LABEL,
        "--color",
        "0E8A16",
        "--description",
        "Every acceptance criterion of the linked issue is verified",
      ]);
    } catch {
      // Already exists.
    }
    for (const [kind, number] of targets) gh([kind, "edit", number, "--add-label", VERIFIED_LABEL]);
  } else {
    for (const [kind, number] of targets) {
      try {
        gh([kind, "edit", number, "--remove-label", VERIFIED_LABEL]);
      } catch {
        // Not on it, or the label doesn't exist yet.
      }
    }
  }
};
