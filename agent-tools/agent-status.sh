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
# State lives in $RUNNER_TEMP/agent-status (comment id, start time, message log). The agent step
# can write there, so the stored comment id is only trusted after checking that it is this run's
# status comment on this issue. A status update must never fail the run: GitHub errors become
# warnings only.
set -uo pipefail

state="${1:?usage: agent-status.sh <running|done|failed|refused> [message]}"
message="${2:-}"
number="${STATUS_NUMBER:?STATUS_NUMBER is required}"
label="${STATUS_LABEL:?STATUS_LABEL is required}"
repo="${GH_REPO:-${GITHUB_REPOSITORY:-}}"
dir="${RUNNER_TEMP:-/tmp}/agent-status"
mkdir -p "$dir"

if [ -z "$repo" ]; then
  echo "::warning::agent-status: GH_REPO is not set; skipping status update"
  exit 0
fi

# Hidden marker that identifies this run's status comment (the same run can retry attempts).
marker="<!-- agent-status:${GITHUB_RUN_ID:-local}:${GITHUB_JOB:-job} -->"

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
run_url="${GITHUB_SERVER_URL:-https://github.com}/${repo}/actions/runs/${GITHUB_RUN_ID:-}"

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
  printf '\n%s\n' "$marker"
} >"$body"

# Prints the id of this run's status comment on this issue, or nothing.
find_comment() {
  GH_RETRY_ATTEMPTS=2 gh api --paginate "repos/${repo}/issues/${number}/comments" \
    --jq ".[] | select(.user.type == \"Bot\" and (.body | contains(\"${marker}\"))) | .id" 2>/dev/null | tail -n1
}

id=""
if [ -s "$dir/comment-id" ]; then
  id=$(cat "$dir/comment-id")
  # Only edit the stored id if it is still this run's status comment on this issue.
  check=$(GH_RETRY_ATTEMPTS=2 gh api "repos/${repo}/issues/comments/${id}" \
    --jq "(.issue_url | endswith(\"/issues/${number}\")) and (.body | contains(\"${marker}\"))" 2>/dev/null || true)
  [ "$check" = "true" ] || id=$(find_comment)
fi

if [ -n "$id" ]; then
  if gh api --method PATCH "repos/${repo}/issues/comments/${id}" -F "body=@${body}" --silent; then
    echo "$id" >"$dir/comment-id"
  else
    echo "::warning::agent-status: could not update the status comment"
  fi
  exit 0
fi

# Create it. A POST can succeed server-side even when the response is lost, so it is not retried
# blindly: after a failure, look for the marker before trying again.
for attempt in 1 2 3; do
  id=$(GH_RETRY_ATTEMPTS=1 gh api --method POST "repos/${repo}/issues/${number}/comments" \
    -F "body=@${body}" --jq .id 2>/dev/null || true)
  [ -n "$id" ] || id=$(find_comment)
  if [ -n "$id" ]; then
    echo "$id" >"$dir/comment-id"
    exit 0
  fi
  [ "$attempt" -lt 3 ] && "${GH_RETRY_SLEEP:-sleep}" $((attempt * 10))
done
echo "::warning::agent-status: could not create the status comment"
exit 0
