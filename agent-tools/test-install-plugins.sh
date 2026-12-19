#!/usr/bin/env bash
# Tests for install-plugins.sh against a fake staged plugins tree. No network, no sudo.
# Run: bash agent-tools/test-install-plugins.sh
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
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

fake_stage() { # fake_stage <dir>
  mkdir -p "$1/demo/.claude-plugin" "$1/demo/skills/hello" "$1/demo/bin"
  echo '{"name":"demo"}' >"$1/demo/.claude-plugin/plugin.json"
  echo '# hello' >"$1/demo/skills/hello/SKILL.md"
  printf '#!/usr/bin/env bash\necho hi\n' >"$1/demo/bin/tool"
  chmod 755 "$1/demo/bin/tool"
  echo '{"version":1,"plugins":[]}' >"$1/manifest.json"
}

install() { # install <stage> -> sets rc
  AGENT_PLUGINS_DIR="$work/opt/agent-plugins" INSTALL_SUDO="" INSTALL_OWNER="" \
    bash "$here/install-plugins.sh" "$1" >"$work/out" 2>&1
  rc=$?
}

# Any write bit (user, group or other) on anything in the tree.
writable_count() { find "$1" -perm -u+w -o -perm -g+w -o -perm -o+w | awk 'END {print NR}'; }
# Leftover partial copies next to the target.
partial_count() { ls -A "$work/opt" 2>/dev/null | awk '/^\.agent-plugins\.partial\./ {n++} END {print n+0}'; }

fake_stage "$work/stage"
install "$work/stage"
target="$work/opt/agent-plugins"
check "install succeeds" "$rc" "0"
check "the plugin and manifest are installed" \
  "$( [ -f "$target/manifest.json" ] && [ -f "$target/demo/skills/hello/SKILL.md" ] && echo yes)" "yes"
check "nothing in the installed tree has a write bit" "$(writable_count "$target")" "0"
check "everything stays readable" "$( [ -r "$target/demo/.claude-plugin/plugin.json" ] && echo yes)" "yes"
check "executables keep their execute bit" "$( [ -x "$target/demo/bin/tool" ] && echo yes)" "yes"
check "no partial copy is left behind" "$(partial_count)" "0"

# INSTALL_OWNER is passed to chown: the current user's own uid:gid works without sudo.
chmod -R u+w "$work/opt" && rm -rf "$work/opt"
AGENT_PLUGINS_DIR="$target" INSTALL_SUDO="" INSTALL_OWNER="$(id -u):$(id -g)" \
  bash "$here/install-plugins.sh" "$work/stage" >"$work/out" 2>&1
check "INSTALL_OWNER is applied" "$?:$(ls -n "$target/manifest.json" | awk '{print $3":"$4}')" "0:$(id -u):$(id -g)"

install "$work/stage"
check "an existing target is refused" "$rc" "1"
check "the refusal says why" "$(awk '/already exists; refusing/ {f=1} END {print f+0}' "$work/out")" "1"

chmod -R u+w "$work/opt" && rm -rf "$work/opt"
mkdir -p "$work/opt"
ln -s "$work/elsewhere" "$target"
install "$work/stage"
check "a dangling symlink at the target is refused" "$rc" "1"
rm -f "$target"

mkdir -p "$work/empty"
install "$work/empty"
check "a stage without manifest.json is refused" "$rc" "1"
check "a refused stage installs nothing" "$( [ -e "$target" ] && echo present || echo absent)" "absent"

# A failing copy leaves no target behind (the stage folder is unreadable).
fake_stage "$work/stage2"
chmod 000 "$work/stage2/demo"
install "$work/stage2"
chmod 755 "$work/stage2/demo"
if [ "$(id -u)" != 0 ]; then
  check "a failed copy exits non-zero" "$rc" "1"
  check "a failed copy leaves no target" "$( [ -e "$target" ] && echo present || echo absent)" "absent"
  check "a failed copy leaves no partial copy" "$(partial_count)" "0"
fi

echo "install-plugins tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
