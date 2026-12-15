#!/usr/bin/env bash
# Tests for gh-retry.sh and agent-status.sh against stub gh binaries. No network, no real gh.
# Run: bash agent-tools/test-agent-tools.sh   (needs bash and jq >= 1.6)
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
pass=0
fail=0

# GitHub's Linux runners have `timeout`; macOS only has coreutils' `gtimeout`.
if ! command -v timeout >/dev/null && command -v gtimeout >/dev/null; then
  mkdir -p "$work/tbin"
  ln -s "$(command -v gtimeout)" "$work/tbin/timeout"
  PATH="$work/tbin:$PATH"
fi

check() { # check <name> <actual> <expected>
  if [ "$2" = "$3" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf 'FAIL %s\n  expected: %s\n  actual:   %s\n' "$1" "$3" "$2"
  fi
}

# ---------- gh-retry.sh ----------
# Stub "real gh": behaviour per MODE, call count in $work/count, args log in $work/args.
cat >"$work/real-gh" <<'EOF'
#!/usr/bin/env bash
n=$(( $(cat "$STUB_DIR/count" 2>/dev/null || echo 0) + 1 )); echo "$n" >"$STUB_DIR/count"
echo "$*" >>"$STUB_DIR/args"
case "$MODE" in
  ok) echo "ok" ;;
  flaky) [ "$n" -lt 3 ] && { echo "HTTP 504: 504 Gateway Timeout (https://api.github.com/graphql)" >&2; exit 1; }; echo "ok-$n" ;;
  notfound) echo "HTTP 404: Not Found" >&2; exit 1 ;;
  always502) echo "HTTP 502: Bad Gateway" >&2; exit 1 ;;
  prexists)
    if [ "$n" -eq 1 ]; then echo "non-200 OK status code: 503 Service Unavailable" >&2; exit 1; fi
    echo 'a pull request for branch "x" into branch "main" already exists:' >&2
    echo "https://github.com/o/r/pull/42" >&2; exit 1 ;;
  commentlanded)
    # First call is the comment (504); then the dedupe lookup lists comments.
    case "$1 $2" in
      "issue comment") echo "failed to update: non-200 OK status code: 504 Gateway Timeout" >&2; exit 1 ;;
      "api --paginate") echo '[[{"user":{"type":"Bot"},"body":"hello world\n"}]]' ;;
    esac ;;
  commentmissing)
    case "$1 $2" in
      "issue comment") [ "$n" -eq 1 ] && { echo "HTTP 504: Gateway Timeout" >&2; exit 1; }; echo "posted" ;;
      "api --paginate") echo '[[{"user":{"type":"User"},"body":"hello world"}]]' ;;
    esac ;;
  hang) [ "$n" -eq 1 ] && sleep 5; echo "ok-$n" ;;
esac
EOF
chmod +x "$work/real-gh"

retry() { # retry <mode> <gh args...>  -> sets out, rc, calls
  rm -f "$work/count" "$work/args"
  out=$(STUB_DIR="$work" MODE="$1" REAL_GH="$work/real-gh" GH_REPO=o/r GH_RETRY_SLEEP=true \
    GH_RETRY_TIMEOUT="${TIMEOUT:-30}" bash "$here/gh-retry.sh" "${@:2}" 2>"$work/err")
  rc=$?
  calls=$(cat "$work/count" 2>/dev/null || echo 0)
}

retry ok issue edit 1
check "success passes through" "$rc/$calls/$out" "0/1/ok"
retry flaky issue edit 1
check "5xx is retried until success" "$rc/$calls/$out" "0/3/ok-3"
retry notfound api x
check "4xx is not retried" "$rc/$calls" "1/1"
retry always502 issue edit 1
check "gives up after 4 attempts" "$rc/$calls" "1/4"
retry prexists pr create --draft
check "pr create already-exists after retry is success" "$rc/$out" "0/https://github.com/o/r/pull/42"
retry commentlanded issue comment 7 --body "hello world"
check "comment that landed despite 504 is not reposted" "$rc/$(awk '/^issue comment/' "$work/args" | wc -l | tr -d ' ')" "0/1"
retry commentmissing issue comment 7 --body "hello world"
check "comment that did not land is retried" "$rc/$out" "0/posted"
TIMEOUT=1 retry hang issue edit 1
check "a hung call is timed out and retried" "$rc/$calls/$out" "0/2/ok-2"

# ---------- agent-status.sh ----------
# Stub gh on PATH: logs calls; POST returns id 555; comment GET validation and the list lookup
# are driven by STATUS_MODE.
mkdir -p "$work/bin"
cat >"$work/bin/gh" <<'EOF'
#!/usr/bin/env bash
echo "$*" >>"$STUB_DIR/gh.log"
[ "$STATUS_MODE" = "down" ] && { echo "HTTP 503" >&2; exit 1; }
case " $* " in
  *" --method POST "*)
    [ "$STATUS_MODE" = "postlost" ] && { echo 777 >"$STUB_DIR/posted-id"; echo "HTTP 504" >&2; exit 1; }
    echo 555 >"$STUB_DIR/posted-id"; echo 555 ;;
  *" --method PATCH "*) for a in "$@"; do case "$a" in body=@*) cp "${a#body=@}" "$STUB_DIR/last-body.md" ;; esac; done ;;
  *"/issues/comments/"*" --jq .body "*) cat "$STUB_DIR/last-body.md" ;;
  *"/issues/comments/"*) [ "$STATUS_MODE" = "badid" ] && echo false || echo true ;;
  *"--paginate"*) if [ "$STATUS_MODE" = "badid" ]; then echo 777; else cat "$STUB_DIR/posted-id" 2>/dev/null; fi ;;
esac
EOF
chmod +x "$work/bin/gh"

status() { # status <mode> <state> [message]
  STUB_DIR="$work" STATUS_MODE="$1" PATH="$work/bin:$PATH" RUNNER_TEMP="$work/rt" GH_REPO=o/r \
    STATUS_NUMBER=9 STATUS_LABEL=agent:implement GITHUB_WORKFLOW="Agent Bug Fix" GITHUB_RUN_ID=1 GITHUB_JOB=j GH_RETRY_SLEEP=true \
    STATUS_DETAILS="${DETAILS:-}" STATUS_BLOCK="${BLOCK:-}" bash "$here/agent-status.sh" "${@:2}" >"$work/status-out" 2>&1
}

rm -rf "$work/rt" "$work/gh.log" "$work/posted-id"
status ok running "Picked up."
check "first update creates the comment" "$(awk '/--method POST/' "$work/gh.log" | wc -l | tr -d ' ')/$(cat "$work/rt/agent-status/comment-id")" "1/555"
echo '{"totals":{"inputTokens":140,"outputTokens":35815,"cacheCreationTokens":310408,"cacheReadTokens":3291845,"totalTokens":3638208,"totalCost":1.234}}' >"$work/usage.json"
DETAILS="$work/usage.json" status ok done
check "later update patches the same comment" "$(awk '/--method PATCH/' "$work/gh.log" | awk '/comments\/555/' | wc -l | tr -d ' ')" "1"
check "body has heading, bullet, usage and marker" \
  "$(awk '/✅ done/ {a=1} /^- Picked up\./ {b=1} /tokens in 140 · tokens out 35.8k · cache write 310.4k · cache read 3.3M · \$1.23/ {c=1} /<!-- agent-status:1:agent:implement -->/ {d=1} END {print a b c d}' "$work/last-body.md")" "1111"
check "heading uses the workflow name" "$(head -n1 "$work/last-body.md")" "**🤖 Agent Bug Fix — ✅ done**"
check "raw usage JSON is not posted" "$(awk '/totalTokens|<details>/ {f=1} END {print f+0}' "$work/last-body.md")" "0"
echo '{"totals":{"totalTokens":1500,"totalCost":0.5}}' >"$work/usage-total.json"
DETAILS="$work/usage-total.json" status ok done
check "usage without a breakdown falls back to the total" \
  "$(awk '/1.5k tokens · \$0.5/ {f=1} END {print f+0}' "$work/last-body.md")" "1"

printf -- '- ⏳ AC1 One\n' >"$work/block.md"
BLOCK="$work/block.md" status ok running "Planned."
printf -- '- ✅ AC1 One\n' >"$work/block.md"
BLOCK="$work/block.md" status ok done
check "a status block sits above the bullets and is redrawn, not appended" \
  "$(awk '/⏳ AC1/ {p++} /✅ AC1/ {d=NR} /^- Planned\./ {b=NR} END {print (p+0) (d < b)}' "$work/last-body.md")" "01"
status ok done
check "the block persists on later updates without STATUS_BLOCK" \
  "$(awk '/✅ AC1/ {f=1} END {print f+0}' "$work/last-body.md")" "1"

rm -f "$work/gh.log"
status badid running "Next."
check "a stored id that is not this run's comment is replaced by the marker lookup" \
  "$(awk '/--method PATCH/' "$work/gh.log" | awk '/comments\/777/' | wc -l | tr -d ' ')/$(cat "$work/rt/agent-status/comment-id")" "1/777"

rm -rf "$work/rt" "$work/gh.log" "$work/posted-id"
status postlost running "Picked up."
check "a POST whose response was lost is found by marker, not reposted" \
  "$(awk '/--method POST/' "$work/gh.log" | wc -l | tr -d ' ')/$(cat "$work/rt/agent-status/comment-id")" "1/777"

rm -rf "$work/rt"
status down running "Picked up."
rc=$?
check "GitHub down: exits 0 with a warning" "$rc/$(awk '/::warning::/ {f=1} END {print f+0}' "$work/status-out")" "0/1"

# A later job runs on a fresh runner: no local state, so it finds the comment by its marker and
# keeps the earlier bullets, block and start time.
rm -rf "$work/rt" "$work/gh.log" "$work/posted-id"
status ok running "Picked up."
BLOCK="$work/block.md" status ok running "Prepared."
rm -rf "$work/rt"
status ok done "Published."
check "a fresh runner patches the comment it finds by marker" \
  "$(awk '/--method POST/' "$work/gh.log" | wc -l | tr -d ' ')/$(awk '/--method PATCH/' "$work/gh.log" | awk '/comments\/555/' | wc -l | tr -d ' ')" "1/2"
check "a fresh runner keeps the earlier bullets and block" \
  "$(awk '/^- Picked up\./ {a=NR} /^- Prepared\./ {b=NR} /^- Published\./ {c=NR} /✅ AC1/ {d=1} END {print (a < b) (b < c) d}' "$work/last-body.md")" "111"
check "a fresh runner keeps a single copy of each bullet" "$(awk '/^- Picked up\./' "$work/last-body.md" | wc -l | tr -d ' ')" "1"

# A block file without a trailing newline still round-trips through a fresh runner.
rm -rf "$work/rt" "$work/gh.log" "$work/posted-id"
printf -- '- ⏳ AC9 NoNewline' >"$work/block.md"
status ok running "Picked up."
BLOCK="$work/block.md" status ok running "Prepared."
rm -rf "$work/rt"
status ok failed "Broke."
check "a block without a trailing newline is recovered intact by a fresh runner" \
  "$(awk '/^<!-- block -->$/ {s=1; next} /^<!-- \/block -->$/ {s=0} s' "$work/last-body.md")" "- ⏳ AC9 NoNewline"

# The start time is hidden inside an HTML comment, and a fresh runner recovers it (old format too).
rm -rf "$work/rt" "$work/gh.log" "$work/posted-id"
status ok running "Picked up."
echo 1000 >"$work/rt/agent-status/start"
status ok running "Again."
check "the start time renders nowhere: it sits inside <!-- start:N -->" \
  "$(awk '/^[0-9]+$/ {bare++} /^<!-- start:1000 -->$/ {hidden++} END {print (bare+0) "/" (hidden+0)}' "$work/last-body.md")" "0/1"
rm -rf "$work/rt"
status ok running "Fresh."
check "a fresh runner recovers the hidden start time" "$(cat "$work/rt/agent-status/start")" "1000"
awk '/^<!-- start:[0-9]+ -->$/ {print "<!-- start -->"; print "2000"; print "<!-- /start -->"; next} {print}' \
  "$work/last-body.md" >"$work/old-body.md" && cp "$work/old-body.md" "$work/last-body.md"
rm -rf "$work/rt"
status ok running "Old format."
check "a fresh runner still reads the old visible start section" "$(cat "$work/rt/agent-status/start")" "2000"

echo "agent-tools tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
