#!/usr/bin/env bash
# Runs every agent-tools/test-*.sh next to this script. Unlike `... || exit 1`, it keeps going
# after a failing script so one failure does not hide the rest, then exits non-zero if any failed.
# Run: bash agent-tools/run-tests.sh   (needs bash and jq >= 1.6)
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
rc=0
shopt -s nullglob
for t in "$here"/test-*.sh; do
  bash "$t" || rc=1
done
exit "$rc"
