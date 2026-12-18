#!/usr/bin/env bash
# Tests for check-agent-secret.sh: each harness needs its own secret, and nothing else.
# Run: bash agent-tools/test-check-agent-secret.sh
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
pass=0
fail=0

check() { # check <name> <actual> <expected>
  if [ "$2" = "$3" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf 'FAIL %s\n  expected: %s\n  actual:   %s\n' "$1" "$3" "$2"
  fi
}
run() { # run <harness> <has claude> <has opencode> -> sets rc, out
  rm -rf "$work/out"
  out=$(HARNESS="$1" HAS_CLAUDE_CODE_OAUTH_TOKEN="$2" HAS_OPENCODE_API_KEY="$3" OUTPUT_DIR="$work/out" \
    bash "$here/check-agent-secret.sh" 2>&1)
  rc=$?
}
reason() { cat "$work/out/failure_reason.txt" 2>/dev/null || echo none; }

run claude true false
check "claude with its token passes" "$rc" "0"
run "" true false
check "an empty harness means claude" "$rc" "0"
run opencode false true
check "opencode with its key passes, no Claude token needed" "$rc" "0"

run claude false true
check "claude without its token fails" "$rc" "1"
check "the claude failure names the token" "$(reason | awk '/CLAUDE_CODE_OAUTH_TOKEN/ {print "named"}')" "named"
run opencode true false
check "opencode without its key fails" "$rc" "1"
check "the opencode failure names the key" "$(reason | awk '/OPENCODE_API_KEY/ {print "named"}')" "named"
check "the failure is a workflow error annotation" "$(printf '%s' "$out" | awk '/^::error title=Missing secret::/ {print "yes"}')" "yes"
run opencode "" ""
check "an unset flag counts as missing" "$rc" "1"
run other true true
check "an unknown harness fails" "$rc" "1"

printf 'check-agent-secret: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
