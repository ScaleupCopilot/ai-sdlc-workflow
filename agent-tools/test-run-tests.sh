#!/usr/bin/env bash
# Tests for run-tests.sh: it runs every sibling test-*.sh, keeps going past a failing one, and
# exits non-zero when any failed. No network. Run: bash agent-tools/test-run-tests.sh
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

# A fixture suite whose first script fails: an early exit would skip the later ones. Each script
# records that it ran by touching a marker, so we can tell which ones the runner reached.
cp "$here/run-tests.sh" "$work/run-tests.sh"
printf '#!/usr/bin/env bash\ntouch "%s/ran-a"\nexit 1\n' "$work" >"$work/test-a.sh"
printf '#!/usr/bin/env bash\ntouch "%s/ran-b"\nexit 0\n' "$work" >"$work/test-b.sh"
printf '#!/usr/bin/env bash\ntouch "%s/ran-c"\nexit 2\n' "$work" >"$work/test-c.sh"

bash "$work/run-tests.sh" >"$work/out" 2>&1
rc=$?

check "a failing suite exits non-zero" "$rc" "1"
check "the first (failing) script ran" "$( [ -e "$work/ran-a" ] && echo yes || echo no)" "yes"
check "a later passing script still ran despite the earlier failure" \
  "$( [ -e "$work/ran-b" ] && echo yes || echo no)" "yes"
check "a later failing script still ran despite the earlier failure" \
  "$( [ -e "$work/ran-c" ] && echo yes || echo no)" "yes"

# An all-passing suite exits zero.
rm -f "$work"/test-*.sh "$work"/ran-*
printf '#!/usr/bin/env bash\nexit 0\n' >"$work/test-ok1.sh"
printf '#!/usr/bin/env bash\nexit 0\n' >"$work/test-ok2.sh"
bash "$work/run-tests.sh" >/dev/null 2>&1
check "an all-passing suite exits zero" "$?" "0"

# No test scripts at all is not an error, and the literal glob is not treated as a filename.
rm -f "$work"/test-*.sh
bash "$work/run-tests.sh" >/dev/null 2>&1
check "an empty suite exits zero" "$?" "0"

echo "run-tests tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
