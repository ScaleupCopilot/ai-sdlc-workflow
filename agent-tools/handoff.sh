#!/usr/bin/env bash
# Moves files between the three jobs of an agent run.
#
#   handoff.sh digest <dir>
#       Prints a sha256 over the names and contents of the regular files in <dir>. Prepare
#       publishes it as a job output, which no later job can change.
#   handoff.sh verify <dir> <digest>
#       Fails unless <dir> still has that digest. Publish runs it on the prepare artifact it
#       downloaded, since the agent job (which runs PR code) could have replaced the artifact.
#   handoff.sh collect <upload-dir>
#       Agent job: copies the regular files in OUTPUT_DIR (no symlinks; only agent.bundle may be
#       over 5 MB) into
#       <upload-dir>, and writes agent.bundle with the commits after BUNDLE_BASE when there are
#       any. Run it from the consumer checkout.
#   handoff.sh merge <prepare-dir> <agent-dir> <output-dir>
#       Publish job: copies the agent's regular files into <output-dir> (5 MB cap, except
#       agent.bundle), then prepare's regular files (no cap: the prepare job is trusted and its
#       digest was verified). Invariant: any name present in <prepare-dir>, of any size or type,
#       is reserved, so the agent's file of that name is never copied.
set -euo pipefail

max_bytes=$((5 * 1024 * 1024))

regular_files() { # regular_files <dir>: top-level regular files, one name per line, sorted
  find "$1" -maxdepth 1 -type f -print | while IFS= read -r file; do basename "$file"; done | LC_ALL=C sort
}

sha() { if command -v sha256sum >/dev/null; then sha256sum | awk '{print $1}'; else shasum -a 256 | awk '{print $1}'; fi; }

digest() {
  local dir="$1"
  regular_files "$dir" | while IFS= read -r name; do
    printf '%s %s\n' "$(sha <"$dir/$name")" "$name"
  done | sha
}

copy_regular() { # copy_regular <from> <to> [reserved-dir [uncapped]]
  # Names that exist in <reserved-dir> (any type) are skipped. With "uncapped" there is no size cap.
  regular_files "$1" | while IFS= read -r name; do
    if [ -n "${3:-}" ] && { [ -e "$3/$name" ] || [ -L "$3/$name" ]; }; then
      continue
    fi
    # The bundle is checked by push-bundle.sh and can be large (a merge from a far-ahead base).
    if [ "${4:-}" != uncapped ] && [ "$name" != agent.bundle ] && [ "$(wc -c <"$1/$name")" -gt "$max_bytes" ]; then
      echo "::warning::handoff: skipping $name (over $((max_bytes / 1024 / 1024)) MB)"
      continue
    fi
    cp "$1/$name" "$2/$name"
  done
}

cmd="${1:?usage: handoff.sh <digest|verify|collect|merge> ...}"
case "$cmd" in
  digest)
    digest "${2:?usage: handoff.sh digest <dir>}" ;;
  verify)
    dir="${2:?usage: handoff.sh verify <dir> <digest>}"
    expected="${3:?usage: handoff.sh verify <dir> <digest>}"
    actual=$(digest "$dir")
    if [ "$actual" != "$expected" ]; then
      echo "handoff: the prepare files changed after the prepare job wrote them" >&2
      exit 1
    fi ;;
  collect)
    upload="${2:?usage: handoff.sh collect <upload-dir>}"
    out="${OUTPUT_DIR:?OUTPUT_DIR is required}"
    base="${BUNDLE_BASE:?BUNDLE_BASE is required}"
    mkdir -p "$upload"
    [ -d "$out" ] && copy_regular "$out" "$upload"
    rm -f "$upload/agent.bundle"
    count=$(git rev-list --count "$base..HEAD" 2>/dev/null || echo 0)
    if [ "$count" -gt 0 ]; then
      git bundle create "$upload/agent.bundle" HEAD "^$base"
      echo "handoff: bundled $count commit(s) after ${base:0:12}"
    else
      echo "handoff: no commits after ${base:0:12}"
    fi ;;
  merge)
    prepare="${2:?usage: handoff.sh merge <prepare-dir> <agent-dir> <output-dir>}"
    agent="${3:?usage: handoff.sh merge <prepare-dir> <agent-dir> <output-dir>}"
    out="${4:?usage: handoff.sh merge <prepare-dir> <agent-dir> <output-dir>}"
    mkdir -p "$out"
    if [ -d "$prepare" ]; then reserved="$prepare"; else reserved=""; fi
    [ -d "$agent" ] && copy_regular "$agent" "$out" "$reserved"
    [ -d "$prepare" ] && copy_regular "$prepare" "$out" "" uncapped
    true ;;
  *)
    echo "handoff: unknown command $cmd" >&2
    exit 2 ;;
esac
