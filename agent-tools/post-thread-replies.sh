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
i=0
while [ "$i" -lt "$count" ]; do
  comment_id=$(jq -r ".[$i].commentId" "$replies")
  body=$(jq -r ".[$i].body" "$replies")
  resolved=$(jq -r ".[$i].resolved // false" "$replies")
  thread_id=$(jq -r ".[$i].threadId // empty" "$replies")
  rest_id=$(gh api graphql -f query='query($id:ID!){ node(id:$id){ ... on PullRequestReviewComment { databaseId } } }' \
    -F id="$comment_id" --jq '.data.node.databaseId' || true)
  if [ -z "$rest_id" ] || [ "$rest_id" = "null" ]; then
    echo "Could not resolve REST id for $comment_id; skipping" >&2
    i=$((i + 1))
    continue
  fi
  gh api --method POST "repos/${repo}/pulls/${pr}/comments/${rest_id}/replies" -f body="$body" --silent
  if [ "${RESOLVE_THREADS:-false}" = "true" ] && [ "$resolved" = "true" ] && [ -n "$thread_id" ]; then
    gh api graphql -f query='mutation($id:ID!){ resolveReviewThread(input:{threadId:$id}){ thread { isResolved } } }' \
      -F id="$thread_id" --silent || echo "::warning::Could not resolve thread $thread_id"
  fi
  i=$((i + 1))
done
echo "Posted replies for $count thread(s)."
