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
# A reply whose comment no longer resolves, or doesn't belong to PR_NUMBER, is skipped. A failed
# reply or a thread that can't be resolved (or isn't this PR's, or doesn't hold the replied-to
# comment) is only a warning, so one bad reply doesn't block the rest. Exits 0 either way.
set -euo pipefail

replies="${1:?usage: post-thread-replies.sh <replies.json>}"
pr="${PR_NUMBER:?PR_NUMBER is required}"
repo="${GH_REPO:?GH_REPO is required}"
repo_lc=$(printf '%s' "$repo" | tr '[:upper:]' '[:lower:]')

# Ids go in with -f (string), never -F, which would read a file for a value starting with '@'.
count=$(jq 'length' "$replies")
# One reply per line on fd 3, so the gh calls in the loop can't read the list from stdin.
while IFS= read -r reply <&3; do
  comment_id=$(jq -r '.commentId' <<<"$reply")
  body=$(jq -r '.body' <<<"$reply")
  resolved=$(jq -r '.resolved // false' <<<"$reply")
  thread_id=$(jq -r '.threadId // empty' <<<"$reply")
  comment=$(gh api graphql -f query='query($id:ID!){ node(id:$id){ ... on PullRequestReviewComment { databaseId pullRequest { number repository { nameWithOwner } } } } }' \
    -f id="$comment_id" || true)
  rest_id=$(jq -r '.data.node.databaseId // empty' <<<"$comment" 2>/dev/null || true)
  if [ -z "$rest_id" ]; then
    echo "Could not resolve REST id for $comment_id; skipping" >&2
    continue
  fi
  owner=$(jq -r '(.data.node.pullRequest.number | tostring) + " " + (.data.node.pullRequest.repository.nameWithOwner | ascii_downcase)' <<<"$comment")
  if [ "$owner" != "$pr $repo_lc" ]; then
    echo "::warning::Comment $comment_id is not on $repo#$pr; skipping"
    continue
  fi
  if ! gh api --method POST "repos/${repo}/pulls/${pr}/comments/${rest_id}/replies" -f body="$body" --silent; then
    echo "::warning::Could not post reply to $comment_id"
    continue
  fi
  if [ "${RESOLVE_THREADS:-false}" = "true" ] && [ "$resolved" = "true" ] && [ -n "$thread_id" ]; then
    thread=$(gh api graphql -f query='query($id:ID!){ node(id:$id){ ... on PullRequestReviewThread { pullRequest { number repository { nameWithOwner } } comments(first:100){ nodes { id } } } } }' \
      -f id="$thread_id" || true)
    ok=$(jq -r --arg pr "$pr" --arg repo "$repo_lc" --arg cid "$comment_id" \
      '.data.node as $t | ($t.pullRequest.number | tostring) == $pr and ($t.pullRequest.repository.nameWithOwner | ascii_downcase) == $repo and ([$t.comments.nodes[].id] | index($cid)) != null' \
      <<<"$thread" 2>/dev/null || true)
    if [ "$ok" != "true" ]; then
      echo "::warning::Thread $thread_id is not a thread of $repo#$pr containing $comment_id; not resolving"
      continue
    fi
    gh api graphql -f query='mutation($id:ID!){ resolveReviewThread(input:{threadId:$id}){ thread { isResolved } } }' \
      -f id="$thread_id" --silent || echo "::warning::Could not resolve thread $thread_id"
  fi
done 3< <(jq -c '.[]' "$replies")
echo "Posted replies for $count thread(s)."
