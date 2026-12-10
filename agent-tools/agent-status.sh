#!/usr/bin/env bash
# Keeps one status comment per agent run on the issue or PR, edited in place as the run moves on.
#
# Usage: agent-status.sh <running|done|failed|refused> [message]
#   message   appended to the comment as a new bullet (optional)
# Env:
#   GH_TOKEN, GH_REPO   as for gh
#   STATUS_NUMBER       issue or PR number
#   STATUS_LABEL        the trigger label, e.g. agent:implement
#   STATUS_DETAILS      optional file whose contents go in a collapsed "Usage" block
#
# State lives in $RUNNER_TEMP/agent-status (comment id, start time, message log). A status
# update must never fail the run, so GitHub errors are reported as warnings only.
set -uo pipefail

state="${1:?usage: agent-status.sh <running|done|failed|refused> [message]}"
message="${2:-}"
number="${STATUS_NUMBER:?STATUS_NUMBER is required}"
label="${STATUS_LABEL:?STATUS_LABEL is required}"
dir="${RUNNER_TEMP:-/tmp}/agent-status"
mkdir -p "$dir"

[ -s "$dir/start" ] || date -u +%s >"$dir/start"
[ -n "$message" ] && printf -- '- %s\n' "$message" >>"$dir/log.md"
if [ -n "${STATUS_DETAILS:-}" ] && [ -s "$STATUS_DETAILS" ]; then
  cp "$STATUS_DETAILS" "$dir/details.txt"
fi

case "$state" in
  running) heading="⏳ running" ;;
  done) heading="✅ done" ;;
  failed) heading="❌ failed" ;;
  refused) heading="⛔ refused" ;;
  *) heading="$state" ;;
esac

elapsed=$(($(date -u +%s) - $(cat "$dir/start")))
duration="$((elapsed / 60))m $((elapsed % 60))s"
run_url="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-$GH_REPO}/actions/runs/${GITHUB_RUN_ID:-}"

usage=""
if [ -s "$dir/details.txt" ]; then
  # ccusage JSON: show "<tokens> tokens · $<cost>" when the totals are present.
  usage=$(jq -r '.totals | select(.totalTokens) | "\(.totalTokens) tokens · $\(((.totalCost * 100 + 0.5) | floor) / 100)"' \
    "$dir/details.txt" 2>/dev/null || true)
fi

body="$dir/body.md"
{
  printf '**🤖 `%s` — %s**\n\n' "$label" "$heading"
  [ -s "$dir/log.md" ] && cat "$dir/log.md" && echo
  printf '<sub>%s%s · [workflow run](%s)</sub>\n' "$duration" "${usage:+ · $usage}" "$run_url"
  if [ -s "$dir/details.txt" ]; then
    printf '\n<details><summary>Usage</summary>\n\n```json\n'
    cat "$dir/details.txt"
    printf '\n```\n</details>\n'
  fi
} >"$body"

if [ -s "$dir/comment-id" ]; then
  gh api --method PATCH "repos/${GH_REPO}/issues/comments/$(cat "$dir/comment-id")" \
    -F "body=@${body}" --silent \
    || echo "::warning::agent-status: could not update the status comment"
else
  id=$(gh api --method POST "repos/${GH_REPO}/issues/${number}/comments" \
    -F "body=@${body}" --jq .id) && [ -n "$id" ] && echo "$id" >"$dir/comment-id" \
    || echo "::warning::agent-status: could not create the status comment"
fi
exit 0
