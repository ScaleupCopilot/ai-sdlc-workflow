import { baseRef, gh, git, readContextFile, safeSh } from "./common";
import { parseDiffLines } from "./diff-lines";

/** File in OUTPUT_DIR that `fetch-context.ts <pr-number>` writes and agent scripts read. */
export const PR_CONTEXT_FILE = "pr_context.json";

export interface ReviewThreadComment {
  readonly commentId: string;
  readonly threadId: string;
  readonly path: string | null;
  readonly line: number | null;
  readonly author: string;
  readonly body: string;
}

export interface PullRequestContext {
  readonly prTitle: string;
  readonly prBody: string;
  readonly issueNumber: string;
  readonly issueTitle: string;
  /** The linked issue's raw Markdown body ("" when there is none). */
  readonly issueBody: string;
  readonly linkedIssue: string;
  readonly diff: string;
  readonly prCommentsJson: string;
  readonly diffLines: Map<string, Set<number>>;
  readonly validReplyIds: Set<string>;
  readonly threadIdByCommentId: Map<string, string>;
}

/** The GitHub-sourced part of the PR context. Plain JSON so it can cross a step boundary. */
export interface PullRequestData {
  readonly prTitle: string;
  readonly prBody: string;
  readonly issueNumber: string;
  readonly issueTitle: string;
  readonly issueBody: string;
  readonly linkedIssue: string;
  readonly prCommentsJson: string;
  readonly reviewThreads: ReviewThreadComment[];
}

/**
 * Fetches PR data from GitHub. Needs a GitHub token, so it runs in its own workflow step
 * before the agent step, which never has a token in its environment.
 */
export const fetchPullRequestData = (prNumber: string): PullRequestData => {
  const prView = JSON.parse(
    gh(["pr", "view", prNumber, "--json", "title,body,comments"]),
  ) as {
    title: string;
    body?: string | null;
    comments: {
      author?: { login: string } | null;
      body: string;
      createdAt?: string;
    }[];
  };

  const issueMatch = (prView.body ?? "").match(
    /(?:closes|fixes|resolves)\s+#(\d+)/i,
  );
  const issueNumber = issueMatch?.[1] ?? "";
  const issueTitle = issueNumber
    ? safeSh(`gh issue view ${issueNumber} --json title --jq .title`).trim()
    : "";
  const issueBody = issueNumber
    ? safeSh(`gh issue view ${issueNumber} --json body --jq .body`)
    : "";
  const linkedIssue = issueNumber
    ? safeSh(`gh issue view ${issueNumber} --comments`)
    : "(no linked issue found)";

  const reviews = JSON.parse(
    gh(["api", `repos/{owner}/{repo}/pulls/${prNumber}/reviews`]),
  ) as {
    user?: { login: string } | null;
    body?: string | null;
    state: string;
    submitted_at?: string | null;
  }[];

  const [owner, repo] = (process.env.GH_REPO ?? "").split("/");
  const query = `
query($owner:String!,$repo:String!,$number:Int!) {
  repository(owner:$owner,name:$repo) {
    pullRequest(number:$number) {
      reviewThreads(first:100) {
        nodes {
          id
          isResolved
          isOutdated
          comments(first:50) {
            nodes {
              id
              path
              line
              originalLine
              body
              author { login }
            }
          }
        }
      }
    }
  }
}`;

  const threadsParsed = JSON.parse(
    gh([
      "api",
      "graphql",
      "-F",
      `owner=${owner}`,
      "-F",
      `repo=${repo}`,
      "-F",
      `number=${prNumber}`,
      "-f",
      `query=${query}`,
    ]),
  ) as {
    data?: {
      repository?: {
        pullRequest?: {
          reviewThreads?: {
            nodes?: {
              id: string;
              isResolved: boolean;
              comments: {
                nodes: {
                  id: string;
                  path: string | null;
                  line: number | null;
                  originalLine: number | null;
                  body: string;
                  author?: { login: string } | null;
                }[];
              };
            }[];
          };
        };
      };
    };
  };

  const unresolvedThreads =
    threadsParsed.data?.repository?.pullRequest?.reviewThreads?.nodes?.filter(
      (thread) => !thread.isResolved,
    ) ?? [];

  const reviewThreads: ReviewThreadComment[] = unresolvedThreads.flatMap(
    (thread) =>
      thread.comments.nodes.map((comment) => ({
        commentId: comment.id,
        threadId: thread.id,
        path: comment.path,
        line: comment.line ?? comment.originalLine,
        author: comment.author?.login ?? "unknown",
        body: comment.body,
      })),
  );

  const prComments = {
    issue_comments: prView.comments.map((comment) => ({
      author: comment.author?.login ?? "unknown",
      body: comment.body,
      createdAt: comment.createdAt,
    })),
    review_summaries: reviews
      .filter((review) => review.body && review.body.trim().length > 0)
      .map((review) => ({
        author: review.user?.login ?? "unknown",
        state: review.state,
        body: review.body,
        submittedAt: review.submitted_at,
      })),
    review_threads: reviewThreads,
  };

  return {
    prTitle: prView.title,
    prBody: prView.body ?? "",
    issueNumber,
    issueTitle,
    issueBody,
    linkedIssue,
    prCommentsJson: JSON.stringify(prComments, null, 2),
    reviewThreads,
  };
};

/** The PR's diff against the base branch: from the merge base, else a direct two-dot diff. */
const diffToBase = (): string => {
  const base = baseRef();
  try {
    const diff = git(["diff", `${base}...HEAD`]);
    if (diff) return diff;
  } catch {
    // No merge base (e.g. a shallow fetch); fall back to the direct diff below.
  }
  return git(["diff", `${base}..HEAD`]);
};

/**
 * Builds the full PR context from the data file written by `fetch-context.ts <pr-number>` plus the
 * local git diff. Makes no GitHub API calls.
 */
export const loadPullRequestContext = (): PullRequestContext => {
  const raw = readContextFile(PR_CONTEXT_FILE);
  if (!raw) {
    throw new Error(
      `${PR_CONTEXT_FILE} not found in OUTPUT_DIR; the fetch-context step must run first`,
    );
  }
  const data = JSON.parse(raw) as PullRequestData;
  const diff = diffToBase();

  return {
    prTitle: data.prTitle,
    prBody: data.prBody,
    issueNumber: data.issueNumber,
    issueTitle: data.issueTitle,
    issueBody: data.issueBody ?? "",
    linkedIssue: data.linkedIssue,
    diff,
    prCommentsJson: data.prCommentsJson,
    diffLines: parseDiffLines(diff),
    validReplyIds: new Set(
      data.reviewThreads.map((comment) => comment.commentId),
    ),
    threadIdByCommentId: new Map(
      data.reviewThreads.map((comment) => [comment.commentId, comment.threadId]),
    ),
  };
};
