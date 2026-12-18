// Publish job: reads implement-pr's thread replies, checks each "fixed" one against the commits
// this run pushed (see replies.ts), and writes the replies post-thread-replies.sh should post.
// Usage: agent-tsx agents/implement-pr/publish-replies.ts <out.json>
// Env:
//   OUTPUT_DIR    holds implement_thread_replies.json (already shape-checked by publish-checks)
//   PUSHED_FROM   the PR head the agent started from
//   PUSHED_TO     the head this run pushed; empty when it pushed nothing
// Runs from the publish checkout, which holds the pushed commits whenever PUSHED_TO is set.
import * as fs from "node:fs";
import { fail, git, readContextFile } from "../shared/common";
import type { ImplementThreadReply } from "../shared/review-output";
import { finalizeReplies } from "./replies";

const out = process.argv[2];
if (!out) fail("usage: publish-replies.ts <out.json>");

try {
  const raw = readContextFile("implement_thread_replies.json");
  const replies = (raw ? JSON.parse(raw) : []) as (ImplementThreadReply & { threadId?: string })[];
  const from = process.env.PUSHED_FROM ?? "";
  const to = process.env.PUSHED_TO ?? "";
  const pushed = to && from ? git(["rev-list", `${from}..${to}`]).split("\n").filter(Boolean) : [];

  const posted = finalizeReplies(replies, pushed);
  fs.writeFileSync(out, JSON.stringify(posted, null, 2));

  const open = posted.filter((reply, i) => replies[i].outcome === "fixed" && !reply.resolved).length;
  if (open > 0) {
    console.log(`::warning::${open} reply(s) claim a fix that no pushed commit backs; their threads stay open.`);
  }
  console.log(`Prepared ${posted.length} reply(s); ${pushed.length} commit(s) pushed this run.`);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
