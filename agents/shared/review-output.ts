import {
  asArray,
  asOptionalString,
  asRecord,
  asString,
  standardSchema,
} from "./common";

export interface InlineComment {
  readonly path: string;
  readonly line: number;
  readonly body: string;
}

export interface ThreadReply {
  readonly commentId: string;
  readonly body: string;
  readonly resolved: boolean;
}

/** What implement-pr did about a thread. Only `fixed` names a commit. */
export type ReplyOutcome = "fixed" | "declined" | "open";

/**
 * An implement-pr reply. `resolved` follows from `outcome` (open stays unresolved); the publish
 * job resolves a `fixed` thread only when its `commit` is one the run actually pushed.
 */
export interface ImplementThreadReply extends ThreadReply {
  readonly outcome: ReplyOutcome;
  /** The commit (short or full SHA) that made the fix; set only when outcome is `fixed`. */
  readonly commit?: string;
}

export interface ReviewOutput {
  readonly summary: string;
  readonly inlineComments: InlineComment[];
  readonly replies: ThreadReply[];
}

export interface ImplementPrOutput {
  readonly threadReplies: ImplementThreadReply[];
  readonly newInlineComments: InlineComment[];
  readonly topLevelComments: { readonly body: string }[];
}

const parseLine = (value: unknown, record: Record<string, unknown>): number => {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }
  const lineRange = asOptionalString(record.lineRange);
  const firstLine = lineRange?.match(/\d+/)?.[0];
  if (firstLine) {
    return Number(firstLine);
  }
  throw new Error(
    "line must be a positive integer or lineRange must start with a line number",
  );
};

const parseInlineComment = (value: unknown): InlineComment => {
  const record = asRecord(value, "inline comment");
  return {
    path: asString(record.path ?? record.file, "inline comment path"),
    line: parseLine(record.line, record),
    body: asString(record.body ?? record.comment, "inline comment body"),
  };
};

const parseReply = (value: unknown): ThreadReply => {
  const record = asRecord(value, "reply");
  return {
    commentId: asString(record.commentId, "reply commentId"),
    body: asString(record.body ?? record.comment, "reply body"),
    resolved: record.resolved === true,
  };
};

const OUTCOMES: readonly ReplyOutcome[] = ["fixed", "declined", "open"];
const SHA = /^[0-9a-f]{7,40}$/i;

const parseImplementReply = (value: unknown): ImplementThreadReply => {
  const reply = parseReply(value);
  const record = value as Record<string, unknown>;
  const outcome = record.outcome as ReplyOutcome;
  if (!OUTCOMES.includes(outcome)) {
    throw new Error(`reply outcome must be one of ${OUTCOMES.join(", ")}`);
  }
  if (outcome !== "fixed") return { ...reply, resolved: outcome === "declined", outcome };
  const commit = asString(record.commit, "reply commit (required when outcome is fixed)").trim();
  if (!SHA.test(commit)) throw new Error("reply commit must be a commit SHA (7 to 40 hex characters)");
  return { ...reply, resolved: true, outcome, commit };
};

export const reviewOutputSchema = standardSchema<ReviewOutput>((value) => {
  const record = asRecord(value, "review output");
  return {
    summary: asString(record.summary, "summary"),
    inlineComments: asArray(record.inlineComments ?? [], "inlineComments").map(
      parseInlineComment,
    ),
    replies: asArray(record.replies ?? [], "replies").map(parseReply),
  };
});

export const implementPrOutputSchema = standardSchema<ImplementPrOutput>(
  (value) => {
    const record = asRecord(value, "implement PR output");
    return {
      threadReplies: asArray(record.threadReplies ?? [], "threadReplies").map(
        parseImplementReply,
      ),
      newInlineComments: asArray(
        record.newInlineComments ?? [],
        "newInlineComments",
      ).map(parseInlineComment),
      topLevelComments: asArray(
        record.topLevelComments ?? [],
        "topLevelComments",
      ).map((comment) => ({
        body: asString(asRecord(comment, "top-level comment").body, "body"),
      })),
    };
  },
);

export const filterInlineComments = (
  comments: readonly InlineComment[],
  diffLines: Map<string, Set<number>>,
): InlineComment[] =>
  comments.filter((comment) => {
    const fileLines = diffLines.get(comment.path);
    if (!fileLines) {
      console.warn(
        `Dropping inline comment for ${comment.path}:${comment.line}; file is not in the diff.`,
      );
      return false;
    }
    if (!fileLines.has(comment.line)) {
      console.warn(
        `Dropping inline comment for ${comment.path}:${comment.line}; line is not in the diff hunks.`,
      );
      return false;
    }
    return true;
  });

export const filterReplies = <T extends ThreadReply>(
  replies: readonly T[],
  validReplyIds: Set<string>,
): T[] =>
  replies.filter((reply) => {
    if (!validReplyIds.has(reply.commentId)) {
      console.warn(
        `Dropping reply for commentId=${reply.commentId}; it was not in fetched unresolved threads.`,
      );
      return false;
    }
    return true;
  });
  