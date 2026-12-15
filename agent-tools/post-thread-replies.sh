#!/usr/bin/env bash
# Posts an agent's replies to PR review threads, and optionally resolves the threads it marked
# resolved. Used by review and implement-pr in the publish job.
#
# Usage: post-thread-replies.sh <replies.json>
#   replies.json   [{ "commentId": <GraphQL node id>, "body": "...", "resolved": bool,
#                     "threadId": <GraphQL node id, optional> }]
# Env:
#   GH_TOKEN, GH_REPO   as for gh
#   PR_NUMBER           the PR
#   RESOLVE_THREADS     "true" to resolve threads marked resolved (default false)
#
# A reply whose comment no longer resolves is skipped, and a thread that can't be resolved is
# only a warning, so one stale thread doesn't block the rest.
set -euo pipefail

replies="${1:?usage: post-thread-replies.sh <replies.json>}"
pr="${PR_NUMBER:?PR_NUMBER is required}"
repo="${GH_REPO:?GH_REPO is required}"

count=$(jq 'length' "$replies")
# One reply per line on fd 3, so the gh calls in the loop can't read the list from stdin.
while IFS= read -r reply <&3; do
  comment_id=$(jq -r '.commentId' <<<"$reply")
  body=$(jq -r '.body' <<<"$reply")
  resolved=$(jq -r '.resolved // false' <<<"$reply")
  thread_id=$(jq -r '.threadId // empty' <<<"$reply")
  rest_id=$(gh api graphql -f query='query($id:ID!){ node(id:$id){ ... on PullRequestReviewComment { databaseId } } }' \
    -F id="$comment_id" --jq '.data.node.databaseId' || true)
  if [ -z "$rest_id" ] || [ "$rest_id" = "null" ]; then
    echo "Could not resolve REST id for $comment_id; skipping" >&2
    continue
  fi
  gh api --method POST "repos/${repo}/pulls/${pr}/comments/${rest_id}/replies" -f body="$body" --silent
  if [ "${RESOLVE_THREADS:-false}" = "true" ] && [ "$resolved" = "true" ] && [ -n "$thread_id" ]; then
    gh api graphql -f query='mutation($id:ID!){ resolveReviewThread(input:{threadId:$id}){ thread { isResolved } } }' \
      -F id="$thread_id" --silent || echo "::warning::Could not resolve thread $thread_id"
  fi
done 3< <(jq -c '.[]' "$replies")
echo "Posted replies for $count thread(s)."
