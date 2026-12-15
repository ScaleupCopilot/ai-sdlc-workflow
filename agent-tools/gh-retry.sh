#!/usr/bin/env bash
# Installed as `gh` at the front of PATH by the agent workflows' "Install agent tools" step.
# Runs the real gh and retries transient GitHub failures (5xx, timeouts, dropped connections)
# with backoff. Any other failure (4xx, bad arguments) is returned immediately.
#
# REAL_GH is baked in at install time so this wrapper never resolves itself.
# GH_RETRY_ATTEMPTS (default 4) and GH_RETRY_TIMEOUT (seconds per attempt, default 120) tune it;
# GH_RETRY_ATTEMPTS=1 turns retries off for a call that must not be repeated blindly.
#
# Writes whose response was lost (e.g. a 504) may still have succeeded. Two are deduplicated:
# `gh pr create` ("already exists" on the retry) and `gh issue|pr comment` (an identical bot
# comment is already there). Other writes (review POSTs, thread replies) can post twice in that
# rare case; that is accepted over failing the run.
set -uo pipefail

# For `gh issue|pr comment <n> --body X | --body-file F`: true if a bot comment with the same body
# already exists on that issue/PR, i.e. the failed attempt actually went through.
comment_already_posted() {
  [ "${1:-}" = "issue" ] || [ "${1:-}" = "pr" ] || return 1
  [ "${2:-}" = "comment" ] || return 1
  local number="${3:-}" body_file="" args=("${@:4}") i
  [ -n "$number" ] && [ -n "${GH_REPO:-}" ] || return 1
  body_file=$(mktemp)
  for ((i = 0; i < ${#args[@]}; i++)); do
    case "${args[$i]}" in
      --body | -b) printf '%s' "${args[$((i + 1))]:-}" >"$body_file" ;;
      --body=*) printf '%s' "${args[$i]#--body=}" >"$body_file" ;;
      --body-file | -F) cat "${args[$((i + 1))]:-/dev/null}" >"$body_file" 2>/dev/null ;;
      --body-file=*) cat "${args[$i]#--body-file=}" >"$body_file" 2>/dev/null ;;
    esac
  done
  [ -s "$body_file" ] || { rm -f "$body_file"; return 1; }
  local comments_file found
  comments_file=$(mktemp)
  timeout "$attempt_timeout" "$real_gh" api --paginate --slurp "repos/${GH_REPO}/issues/${number}/comments" \
    >"$comments_file" 2>/dev/null || { rm -f "$body_file" "$comments_file"; return 1; }
  found=$(jq --rawfile b "$body_file" \
    '[.[][] | select(.user.type == "Bot" and ((.body | sub("\\s+$"; "")) == ($b | sub("\\s+$"; ""))))] | length' \
    "$comments_file" 2>/dev/null)
  rm -f "$body_file" "$comments_file"
  [ "${found:-0}" -gt 0 ] 2>/dev/null
}

real_gh="${REAL_GH:?REAL_GH must point at the real gh binary}"
max_attempts="${GH_RETRY_ATTEMPTS:-4}"
attempt_timeout="${GH_RETRY_TIMEOUT:-120}"
sleep_cmd="${GH_RETRY_SLEEP:-sleep}"
transient='HTTP 5[0-9][0-9]|status code: 5[0-9][0-9]|Gateway Timeout|Bad Gateway|Service Unavailable|timed out|i/o timeout|connection reset|connection refused|connection termination|unexpected EOF|TLS handshake'

err_file=$(mktemp)
trap 'rm -f "$err_file"' EXIT

attempt=1
while :; do
  timeout "$attempt_timeout" "$real_gh" "$@" 2>"$err_file"
  rc=$?
  [ "$rc" -eq 124 ] && echo "gh-retry: gh timed out after ${attempt_timeout}s" >>"$err_file"
  cat "$err_file" >&2
  [ "$rc" -eq 0 ] && exit 0

  # `gh pr create` that timed out may still have created the PR. On a retry, "already exists"
  # means the earlier attempt succeeded, so report the existing PR's URL as success.
  if [ "$attempt" -gt 1 ] && [ "${1:-}" = "pr" ] && [ "${2:-}" = "create" ] \
    && awk '/already exists/ {f=1} END {exit !f}' "$err_file"; then
    awk 'match($0, /https?:\/\/[^ ]+\/pull\/[0-9]+/) {print substr($0, RSTART, RLENGTH); exit}' "$err_file"
    exit 0
  fi

  if [ "$attempt" -ge "$max_attempts" ] || ! awk -v re="$transient" '$0 ~ re {f=1} END {exit !f}' "$err_file"; then
    exit "$rc"
  fi

  if comment_already_posted "$@"; then
    echo "gh-retry: the comment was posted despite the error; not posting it again" >&2
    exit 0
  fi

  delay=$((attempt * 10))
  echo "gh-retry: transient GitHub error (attempt $attempt/$max_attempts); retrying in ${delay}s" >&2
  "$sleep_cmd" "$delay"
  attempt=$((attempt + 1))
done
