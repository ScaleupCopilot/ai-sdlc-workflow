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

const THREADS_QUERY = `
query($owner:String!,$repo:String!,$number:Int!,$endCursor:String) {
  repository(owner:$owner,name:$repo) {
    pullRequest(number:$number) {
      reviewThreads(first:100, after:$endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          isResolved
          comments(first:1) { nodes { databaseId body author { __typename login } } }
        }
      }
    }
  }
}`;

/**
 * The first comment of every review thread on the PR, with its thread id and resolved state.
 * GraphQL gives a bot's login without the "[bot]" suffix that REST uses, so it is added here.
 */
export const listReviewThreads = (prNumber: string): RawComment[] => {
  const [owner, repo] = (process.env.GH_REPO ?? "").split("/");
  return gh([
    "api",
    "graphql",
    "--paginate",
    "-f",
    `query=${THREADS_QUERY}`,
    "-F",
    `owner=${owner}`,
    "-F",
    `repo=${repo}`,
    "-F",
    `number=${prNumber}`,
    "--jq",
    ".data.repository.pullRequest.reviewThreads.nodes[] | {threadId: .id, resolved: .isResolved, c: .comments.nodes[0]} | select(.c != null) | {id: .c.databaseId, body: .c.body, login: (if .c.author.__typename == \"Bot\" then .c.author.login + \"[bot]\" else (.c.author.login // \"\") end), threadId, resolved} | tojson",
  ])
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as RawComment);
};

/** Gap comments live in review threads; older runs left them as top-level PR comments. */
export const listGapSources = (prNumber: string): RawComment[] => [
  ...listReviewThreads(prNumber),
  ...listComments(prNumber),
];

/** Paths the PR changes, in the order GitHub lists them. */
export const changedFiles = (prNumber: string): string[] =>
  gh(["api", "--paginate", `repos/{owner}/{repo}/pulls/${prNumber}/files`, "--jq", ".[].filename"])
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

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

export const createIssueComment = (issueNumber: string, body: string): void => {
  gh(["issue", "comment", issueNumber, "--body-file", bodyFile("new_issue_comment.md", body)]);
};

/** Starts a file-level review thread on the PR at the given commit. */
export const createReviewThread = (prNumber: string, commitSha: string, file: string, body: string): void => {
  gh([
    "api",
    "--method",
    "POST",
    `repos/{owner}/{repo}/pulls/${prNumber}/comments`,
    "-f",
    `commit_id=${commitSha}`,
    "-f",
    `path=${file}`,
    "-f",
    "subject_type=file",
    "-F",
    `body=@${bodyFile("new_review_comment.md", body)}`,
  ]);
};

const editReviewComment = (commentId: number, body: string): void => {
  gh([
    "api",
    "-X",
    "PATCH",
    `repos/{owner}/{repo}/pulls/comments/${commentId}`,
    "-F",
    `body=@${bodyFile("edited_review_comment.md", body)}`,
  ]);
};

const setThreadResolved = (threadId: string, resolved: boolean): void => {
  const mutation = resolved ? "resolveReviewThread" : "unresolveReviewThread";
  gh([
    "api",
    "graphql",
    "-f",
    `query=mutation($id:ID!){ ${mutation}(input:{threadId:$id}){ thread { isResolved } } }`,
    "-F",
    `id=${threadId}`,
  ]);
};

/**
 * Rewrites a gap comment and sets its thread's state: resolved for a closed gap (met, orphaned,
 * superseded), unresolved for one that is still open. Legacy top-level comments are only edited.
 */
export const updateGap = (
  gap: { id: number; threadId?: string; resolved?: boolean },
  body: string,
  open: boolean,
): void => {
  if (!gap.threadId) {
    editComment(gap.id, body);
    return;
  }
  editReviewComment(gap.id, body);
  if (gap.resolved === open) setThreadResolved(gap.threadId, !open);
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
        "C2E0C6",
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
