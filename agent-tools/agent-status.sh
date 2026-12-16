#!/usr/bin/env bash
# Keeps one status comment per agent run on the issue or PR, edited in place as the run moves on.
#
# Usage: agent-status.sh <running|done|failed|refused> [message]
#   message   appended to the comment as a new bullet (optional)
# Env:
#   GH_TOKEN, GH_REPO   as for gh
#   STATUS_NUMBER       issue or PR number
#   STATUS_LABEL        the trigger label, e.g. agent:implement (heading fallback outside Actions)
#   GITHUB_WORKFLOW     set by Actions; the workflow name is the comment heading
#   STATUS_DETAILS      optional ccusage JSON file; only its totals are shown, in the footer
#   STATUS_BLOCK        optional markdown file shown under the heading, above the bullets. It
#                       replaces the previous block, so a step can redraw e.g. a checklist.
#
# State lives in $RUNNER_TEMP/agent-status (comment id, start time, message log). The stored
# comment id is only trusted after checking that it is this run's status comment on this issue.
# A run spans several jobs on separate runners, so a job that starts with no local state finds
# the comment by its marker (run id plus trigger label) and recovers the start time, block and
# bullets from the comment's hidden section markers. A status update must never fail the run:
# GitHub errors become warnings only.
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

# Hidden marker that identifies this run's status comment. It is the same in every job of the
# run (and in re-run attempts), so prepare and publish edit one comment.
marker="<!-- agent-status:${GITHUB_RUN_ID:-local}:${label} -->"

# Prints the id of this run's status comment on this issue, or nothing.
find_comment() {
  GH_RETRY_ATTEMPTS=2 gh api --paginate "repos/${repo}/issues/${number}/comments" \
    --jq ".[] | select(.user.type == \"Bot\" and (.body | contains(\"${marker}\"))) | .id" 2>/dev/null | tail -n1
}

# Prints the lines of a saved comment body between <!-- name --> and <!-- /name -->.
section() { # section <name> <file>
  awk -v start_tag="<!-- $1 -->" -v end_tag="<!-- /$1 -->" '$0 == end_tag {f=0} f {print} $0 == start_tag {f=1}' "$2"
}

# A job on a fresh runner: pick up the state an earlier job of this run left in the comment.
if [ ! -s "$dir/comment-id" ] && [ ! -s "$dir/start" ]; then
  id=$(find_comment)
  if [ -n "$id" ] && GH_RETRY_ATTEMPTS=2 gh api "repos/${repo}/issues/comments/${id}" --jq .body >"$dir/previous.md" 2>/dev/null; then
    echo "$id" >"$dir/comment-id"
    # The start time lives inside an HTML comment so it doesn't render: <!-- start:<epoch> -->.
    # (Older comments kept it as a visible line between <!-- start --> and <!-- /start -->.)
    { awk 'match($0, /^<!-- start:[0-9]+ -->$/) {print substr($0, 12, RLENGTH - 15)}' "$dir/previous.md"
      section start "$dir/previous.md" | awk '/^[0-9]+$/'; } | head -n1 >"$dir/start"
    section block "$dir/previous.md" >"$dir/block.md"
    section log "$dir/previous.md" >"$dir/log.md"
  fi
  rm -f "$dir/previous.md"
fi

[ -s "$dir/start" ] || date -u +%s >"$dir/start"
[ -n "$message" ] && printf -- '- %s\n' "$message" >>"$dir/log.md"
if [ -n "${STATUS_BLOCK:-}" ] && [ -s "$STATUS_BLOCK" ]; then
  cp "$STATUS_BLOCK" "$dir/block.md"
fi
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
  # ccusage JSON: show the token breakdown and cost, e.g.
  # "tokens in 140 · tokens out 35.8k · cache write 310.4k · cache read 3.3M · $2.66". Falls back to the
  # single total when the breakdown fields are missing.
  usage=$(jq -r '
    def h: if . >= 1000000 then "\((. / 100000 | round) / 10)M"
           elif . >= 1000 then "\((. / 100 | round) / 10)k"
           else tostring end;
    .totals | select(.totalTokens)
    | (if .inputTokens != null and .outputTokens != null
       then "tokens in \(.inputTokens | h) · tokens out \(.outputTokens | h) · cache write \(.cacheCreationTokens // 0 | h) · cache read \(.cacheReadTokens // 0 | h)"
       else "\(.totalTokens | h) tokens" end)
      + " · $\(((.totalCost * 100 + 0.5) | floor) / 100)"' \
    "$dir/details.txt" 2>/dev/null || true)
fi

body="$dir/body.md"
{
  printf '**🤖 %s — %s**\n\n' "${GITHUB_WORKFLOW:-\`$label\`}" "$heading"
  printf 'DRILL-AE1-TOOL-MARKER: this line comes from the PR branch copy of agent-status.sh\n\n'
  if [ -s "$dir/block.md" ]; then
    printf '<!-- block -->\n'; cat "$dir/block.md"; [ -z "$(tail -c1 "$dir/block.md")" ] || echo; printf '<!-- /block -->\n\n'
  fi
  if [ -s "$dir/log.md" ]; then
    printf '<!-- log -->\n'; cat "$dir/log.md"; [ -z "$(tail -c1 "$dir/log.md")" ] || echo; printf '<!-- /log -->\n\n'
  fi
  printf '<sub>%s%s · [workflow run](%s)</sub>\n' "$duration" "${usage:+ · $usage}" "$run_url"
  printf '\n<!-- start:%s -->\n%s\n' "$(cat "$dir/start")" "$marker"
} >"$body"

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
