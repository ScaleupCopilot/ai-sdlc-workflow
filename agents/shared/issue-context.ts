// The issue context the plan, implement and bug-fix agents plan from: title, labels, body and
// comments as plain text. Fetched in the prepare job (which has a token) with `gh --json` -- plain
// `gh issue view` also queries the issue's project items, which an App token without project
// access can't read, so it fails for any issue on a Projects board.
import { gh, ISSUE_CONTEXT_FILE, readContextFile } from "./common";

export interface IssueData {
  readonly title: string;
  readonly state: string;
  readonly author: { readonly login: string } | null;
  readonly labels: readonly { readonly name: string }[];
  readonly body: string;
  readonly comments: readonly {
    readonly author: { readonly login: string } | null;
    readonly createdAt: string;
    readonly body: string;
  }[];
}

const ISSUE_FIELDS = "title,state,author,labels,body,comments";

const login = (author: { readonly login: string } | null): string => author?.login ?? "ghost";

/** Formats the issue as the text the agents read. */
export const formatIssueContext = (issueNumber: string, issue: IssueData): string => {
  const lines = [
    `title:\t${issue.title}`,
    `number:\t${issueNumber}`,
    `state:\t${issue.state}`,
    `author:\t${login(issue.author)}`,
    `labels:\t${issue.labels.map((label) => label.name).join(", ")}`,
    "--",
    issue.body.trim() || "(empty body)",
  ];
  for (const comment of issue.comments) {
    lines.push("", "--", `comment by ${login(comment.author)} at ${comment.createdAt}:`, "", comment.body.trim());
  }
  return `${lines.join("\n")}\n`;
};

/** Fetches the issue with `gh --json`. Throws when gh fails. */
export const fetchIssueContext = (issueNumber: string): string =>
  formatIssueContext(
    issueNumber,
    JSON.parse(gh(["issue", "view", issueNumber, "--json", ISSUE_FIELDS])) as IssueData,
  );

/**
 * Reads the issue context the prepare job wrote. Throws when it is missing or empty, so an agent
 * never plans or codes from the title alone.
 */
export const readIssueContext = (issueNumber: string): string => {
  const context = readContextFile(ISSUE_CONTEXT_FILE).trim();
  if (!context) {
    throw new Error(
      `${ISSUE_CONTEXT_FILE} is missing or empty, so issue #${issueNumber}'s body was not fetched. ` +
        `Check the prepare job's "Fetch issue context" step.`,
    );
  }
  return context;
};
