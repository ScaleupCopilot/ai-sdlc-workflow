// Publish job: turns implement-pr's thread replies into the ones post-thread-replies.sh posts.
// The agent job ran PR code, so a reply claiming a fix is only trusted when the commit it names
// is one this run actually pushed:
//   fixed + pushed commit   -> "Fixed in <sha>." appended (GitHub links it), thread resolved
//   fixed + anything else   -> a note appended saying why, thread left open for a person
//   declined                -> resolved, body as written
//   open                    -> left open, body as written
// So a resolved "fixed" thread always points at the commit that fixed it.
import type { ImplementThreadReply } from "../shared/review-output";

/** The reply post-thread-replies.sh takes. */
export interface PostedReply {
  readonly commentId: string;
  readonly body: string;
  readonly resolved: boolean;
  readonly threadId?: string;
}

type Reply = ImplementThreadReply & { readonly threadId?: string };

const leftOpen = (reply: Reply, why: string): PostedReply => ({
  commentId: reply.commentId,
  body: `${reply.body}\n\n_Left open: ${why}, so a person should check this fix._`,
  resolved: false,
  threadId: reply.threadId,
});

/**
 * @param replies the agent's replies (implement_thread_replies.json)
 * @param pushed  full SHAs of the commits this run pushed, empty when it pushed nothing
 */
export const finalizeReplies = (replies: readonly Reply[], pushed: readonly string[]): PostedReply[] =>
  replies.map((reply) => {
    if (reply.outcome !== "fixed") {
      return {
        commentId: reply.commentId,
        body: reply.body,
        resolved: reply.outcome === "declined",
        threadId: reply.threadId,
      };
    }
    const named = (reply.commit ?? "").trim().toLowerCase();
    if (pushed.length === 0) return leftOpen(reply, "this run pushed no commits");
    if (named.length < 7) return leftOpen(reply, "the reply names no commit");
    const matches = pushed.filter((sha) => sha.toLowerCase().startsWith(named));
    if (matches.length !== 1) {
      return leftOpen(reply, `commit \`${named}\` is not one this run pushed`);
    }
    return {
      commentId: reply.commentId,
      body: `${reply.body}\n\nFixed in ${matches[0]}.`,
      resolved: true,
      threadId: reply.threadId,
    };
  });
