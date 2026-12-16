#!/usr/bin/env bash
# Installs a checkout of this repo (the central agents repo, at the commit the caller's pin
# resolved to) into root-owned, read-only directories, then deletes the checkout.
#
# Usage: install-central.sh <checkout-dir>
# Env (overridable so tests can run without sudo):
#   AGENT_TOOLS_DIR   default /opt/agent-tools   shell tools, plus bin/gh and bin/agent-tsx
#   AGENT_CODE_DIR    default /opt/agent-code    agents/, skills/, node_modules, tsconfig.json
#   INSTALL_SUDO      default sudo               set to "" to install as the current user
#   INSTALL_OWNER     default root:root          owner passed to install -o/-g; "" to skip
#   REAL_GH           default $(command -v gh)   the gh the retry shim wraps
#
# Afterwards add $AGENT_TOOLS_DIR/bin to PATH. Every agent script then runs as
# `agent-tsx agents/<agent>/<script>.ts`, which uses the installed tsx and tsconfig, never the
# working directory's. In the prepare and publish jobs this keeps the consumer checkout from
# changing the code that holds the App token. In the agent job it only keeps paths uniform: that
# job holds no GitHub credentials, and its output is checked again in publish. (The agent job
# drops sudo after the setup command, but the runner user can still reach root via docker.)
set -euo pipefail

src="${1:?usage: install-central.sh <checkout-dir>}"
tools="${AGENT_TOOLS_DIR:-/opt/agent-tools}"
code="${AGENT_CODE_DIR:-/opt/agent-code}"
sudo_cmd="${INSTALL_SUDO-sudo}"
owner="${INSTALL_OWNER-root:root}"
real_gh="${REAL_GH:-$(command -v gh || true)}"

as_root() { if [ -n "$sudo_cmd" ]; then "$sudo_cmd" "$@"; else "$@"; fi; }

[ -f "$src/package-lock.json" ] || { echo "install-central: $src is not a central checkout" >&2; exit 1; }
for dir in "$tools" "$code"; do
  if [ -e "$dir" ]; then
    echo "install-central: $dir already exists; refusing to overwrite it" >&2
    exit 1
  fi
done

# Lifecycle scripts are skipped: the central dependencies need none, and skipping them keeps a
# compromised dependency from running code at install time.
(cd "$src" && npm ci --ignore-scripts --no-audit --no-fund --loglevel=error)

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/tools/bin" "$stage/code"
cp "$src"/agent-tools/*.sh "$stage/tools/"
rm -f "$stage"/tools/test-*.sh "$stage/tools/run-tests.sh"
cp -R "$src/agents" "$src/skills" "$src/node_modules" "$stage/code/"
cp "$src/package.json" "$src/tsconfig.json" "$stage/code/"

printf '#!/usr/bin/env bash\nREAL_GH=%q exec bash %q "$@"\n' "$real_gh" "$tools/gh-retry.sh" >"$stage/tools/bin/gh"
cat >"$stage/tools/bin/agent-tsx" <<EOF
#!/usr/bin/env bash
# Runs one of the installed agent scripts: agent-tsx agents/<agent>/<script>.ts [args...]
set -euo pipefail
script="\${1:?usage: agent-tsx agents/<agent>/<script>.ts [args...]}"
shift
case "\$script" in
  /*|*..*) echo "agent-tsx: expected a path under agents/, got \$script" >&2; exit 2 ;;
  agents/*.ts) ;;
  *) echo "agent-tsx: expected a path under agents/, got \$script" >&2; exit 2 ;;
esac
exec $(printf %q "$code/node_modules/.bin/tsx") --tsconfig $(printf %q "$code/tsconfig.json") $(printf %q "$code")/"\$script" "\$@"
EOF
chmod 755 "$stage"/tools/*.sh "$stage"/tools/bin/*

# Copy into place, then make everything read-only and owned by root.
as_root mkdir -p "$(dirname "$tools")" "$(dirname "$code")"
as_root cp -R "$stage/tools" "$tools"
as_root cp -R "$stage/code" "$code"
for dir in "$tools" "$code"; do
  [ -n "$owner" ] && as_root chown -R "$owner" "$dir"
  as_root chmod -R a-w,a+rX "$dir"
done

# The checkout held the code that is now installed; remove it so nothing runs the writable copy.
rm -rf "$src"
echo "install-central: installed tools in $tools and agent code in $code"
