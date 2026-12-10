#!/usr/bin/env bash
# Installed as `gh` at the front of PATH by the agent workflows' "Install agent tools" step.
# Runs the real gh and retries transient GitHub failures (5xx, timeouts, dropped connections)
# with backoff. Any other failure (4xx, bad arguments) is returned immediately.
#
# REAL_GH is baked in at install time so this wrapper never resolves itself.
set -uo pipefail

real_gh="${REAL_GH:?REAL_GH must point at the real gh binary}"
max_attempts="${GH_RETRY_ATTEMPTS:-4}"
transient='HTTP 5[0-9][0-9]|status code: 5[0-9][0-9]|Gateway Timeout|Bad Gateway|Service Unavailable|timed out|i/o timeout|connection reset|connection refused|connection termination|unexpected EOF|TLS handshake'

err_file=$(mktemp)
trap 'rm -f "$err_file"' EXIT

attempt=1
while :; do
  "$real_gh" "$@" 2>"$err_file"
  rc=$?
  cat "$err_file" >&2
  [ "$rc" -eq 0 ] && exit 0

  # `gh pr create` that timed out may still have created the PR. On a retry, "already exists"
  # means the earlier attempt succeeded, so report the existing PR's URL as success.
  if [ "$attempt" -gt 1 ] && [ "${1:-}" = "pr" ] && [ "${2:-}" = "create" ] \
    && awk '/already exists/ {f=1} END {exit !f}' "$err_file"; then
    awk 'match($0, /https:\/\/github\.com\/[^ ]+\/pull\/[0-9]+/) {print substr($0, RSTART, RLENGTH); exit}' "$err_file"
    exit 0
  fi

  if [ "$attempt" -ge "$max_attempts" ] || ! awk -v re="$transient" '$0 ~ re {f=1} END {exit !f}' "$err_file"; then
    exit "$rc"
  fi

  delay=$((attempt * 10))
  echo "gh-retry: transient GitHub error (attempt $attempt/$max_attempts); retrying in ${delay}s" >&2
  sleep "$delay"
  attempt=$((attempt + 1))
done
