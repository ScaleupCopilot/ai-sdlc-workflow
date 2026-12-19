#!/usr/bin/env bash
# Installs a staged plugins tree (one folder per plugin plus manifest.json, as
# agents/shared/install-plugins.ts stages it) into a root-owned, read-only plugins folder.
#
# Usage: install-plugins.sh <stage-dir>
# Env (overridable so tests can run without sudo):
#   AGENT_PLUGINS_DIR default /opt/agent-plugins   the plugins folder; must not exist yet
#   INSTALL_SUDO      default sudo                 set to "" to install as the current user
#   INSTALL_OWNER     default root:root            owner passed to chown -R; "" to skip
#
# The copy goes to a sibling folder first and is moved into place once it is read-only, so the
# plugins folder never exists half-installed or writable.
set -euo pipefail

src="${1:?usage: install-plugins.sh <stage-dir>}"
target="${AGENT_PLUGINS_DIR:-/opt/agent-plugins}"
sudo_cmd="${INSTALL_SUDO-sudo}"
owner="${INSTALL_OWNER-root:root}"

as_root() { if [ -n "$sudo_cmd" ]; then "$sudo_cmd" "$@"; else "$@"; fi; }

[ -f "$src/manifest.json" ] || { echo "install-plugins: $src has no manifest.json; not a staged plugins tree" >&2; exit 1; }
if [ -e "$target" ] || [ -L "$target" ]; then
  echo "install-plugins: $target already exists; refusing to overwrite it" >&2
  exit 1
fi

parent="$(dirname "$target")"
partial="$parent/.$(basename "$target").partial.$$"
as_root mkdir -p "$parent"
as_root rm -rf "$partial"
# A failed copy removes its partial folder; after the move there is nothing left to remove.
trap 'as_root rm -rf "$partial"' EXIT
as_root cp -R "$src" "$partial"
[ -n "$owner" ] && as_root chown -R "$owner" "$partial"
as_root chmod -R a-w,a+rX "$partial"
# Some systems need the owner's write bit to rename a folder; it is owned by $owner by now.
as_root chmod u+w "$partial"
as_root mv "$partial" "$target"
as_root chmod a-w "$target"
echo "install-plugins: installed plugins in $target"
