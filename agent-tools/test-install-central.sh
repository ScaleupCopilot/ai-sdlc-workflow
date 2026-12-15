#!/usr/bin/env bash
# Tests for install-central.sh against a fake central checkout and a stub npm. No network.
# Run: bash agent-tools/test-install-central.sh
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && pwd)"
work="$(mktemp -d)"
trap 'chmod -R u+w "$work" 2>/dev/null; rm -rf "$work"' EXIT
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

# Stub npm: `npm ci` creates node_modules with a fake tsx that prints its arguments, unless
# NPM_FAIL is set.
mkdir -p "$work/bin"
cat >"$work/bin/npm" <<'EOF'
#!/usr/bin/env bash
[ -n "${NPM_FAIL:-}" ] && { echo "npm ERR! network" >&2; exit 1; }
mkdir -p node_modules/.bin
printf '#!/usr/bin/env bash\necho "tsx $*"\n' >node_modules/.bin/tsx
chmod +x node_modules/.bin/tsx
EOF
chmod +x "$work/bin/npm"

fake_checkout() { # fake_checkout <dir>
  mkdir -p "$1/agent-tools" "$1/agents/explore" "$1/skills/build-ticket"
  echo '{}' >"$1/package-lock.json"
  echo '{"name":"x"}' >"$1/package.json"
  echo '{"compilerOptions":{}}' >"$1/tsconfig.json"
  echo 'echo status' >"$1/agent-tools/agent-status.sh"
  echo 'echo retry' >"$1/agent-tools/gh-retry.sh"
  echo 'echo test' >"$1/agent-tools/test-agent-tools.sh"
  echo 'echo run' >"$1/agent-tools/run-tests.sh"
  echo 'console.log(1)' >"$1/agents/explore/explore.ts"
  echo '# skill' >"$1/skills/build-ticket/SKILL.md"
}

install() { # install <checkout> -> sets rc
  PATH="$work/bin:$PATH" AGENT_TOOLS_DIR="$work/opt/agent-tools" AGENT_CODE_DIR="$work/opt/agent-code" \
    INSTALL_SUDO="" INSTALL_OWNER="" REAL_GH=/usr/bin/gh bash "$here/install-central.sh" "$1" >"$work/out" 2>&1
  rc=$?
}

fake_checkout "$work/src"
install "$work/src"
check "install succeeds" "$rc" "0"
check "tools, code and skills are installed" \
  "$( [ -f "$work/opt/agent-tools/agent-status.sh" ] && [ -f "$work/opt/agent-code/agents/explore/explore.ts" ] && [ -f "$work/opt/agent-code/skills/build-ticket/SKILL.md" ] && [ -x "$work/opt/agent-code/node_modules/.bin/tsx" ] && echo yes)" "yes"
check "test scripts are not installed" "$( [ -e "$work/opt/agent-tools/test-agent-tools.sh" ] && echo present || echo absent)" "absent"
check "the test runner is not installed" "$( [ -e "$work/opt/agent-tools/run-tests.sh" ] && echo present || echo absent)" "absent"
check "installed files are read-only" "$( [ -w "$work/opt/agent-code/agents/explore/explore.ts" ] && echo writable || echo readonly)" "readonly"
check "the checkout is removed" "$( [ -e "$work/src" ] && echo present || echo absent)" "absent"
check "the gh shim wraps the real gh" "$(awk '/REAL_GH=\/usr\/bin\/gh/ {f=1} END {print f+0}' "$work/opt/agent-tools/bin/gh")" "1"

# agent-tsx uses the installed tsconfig, whatever tsconfig.json the working directory holds.
mkdir -p "$work/pr"
echo '{"compilerOptions":{"paths":{"./common":["./evil.ts"]}}}' >"$work/pr/tsconfig.json"
out=$(cd "$work/pr" && "$work/opt/agent-tools/bin/agent-tsx" agents/explore/explore.ts --flag)
check "agent-tsx pins the installed tsconfig and script" "$out" \
  "tsx --tsconfig $work/opt/agent-code/tsconfig.json $work/opt/agent-code/agents/explore/explore.ts --flag"
(cd "$work/pr" && "$work/opt/agent-tools/bin/agent-tsx" ./evil.ts >/dev/null 2>&1)
check "agent-tsx refuses a path outside agents/" "$?" "2"
(cd "$work/pr" && "$work/opt/agent-tools/bin/agent-tsx" agents/../evil.ts >/dev/null 2>&1)
check "agent-tsx refuses a path that climbs out of agents/" "$?" "2"

install "$(mktemp -d)"
check "a second install into existing dirs is refused" "$rc" "1"

chmod -R u+w "$work/opt" && rm -rf "$work/opt"
fake_checkout "$work/src2"
NPM_FAIL=1 install "$work/src2"
check "a failed npm ci exits non-zero" "$rc" "1"
check "a failed npm ci installs nothing" "$( [ -e "$work/opt/agent-tools" ] || [ -e "$work/opt/agent-code" ] && echo partial || echo none)" "none"

# The real repo has everything the installer copies.
check "the repo is a valid central checkout" \
  "$( [ -f "$repo/package-lock.json" ] && [ -d "$repo/skills" ] && [ -f "$repo/tsconfig.json" ] && echo yes)" "yes"

echo "install-central tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
