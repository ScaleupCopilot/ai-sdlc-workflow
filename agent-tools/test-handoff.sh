#!/usr/bin/env bash
# Tests for handoff.sh and push-bundle.sh with real git repos and a local bare "origin".
# Run: bash agent-tools/test-handoff.sh
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
pass=0
fail=0
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

check() { # check <name> <actual> <expected>
  if [ "$2" = "$3" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf 'FAIL %s\n  expected: %s\n  actual:   %s\n' "$1" "$3" "$2"
  fi
}
commit() { # commit <repo> <file> <content>
  mkdir -p "$(dirname "$1/$2")"
  printf '%s\n' "$3" >"$1/$2"
  git -C "$1" add -A && git -C "$1" commit -qm "change $2"
}

# ---------- handoff.sh digest / verify / merge ----------
mkdir -p "$work/prep" "$work/agent" "$work/out"
echo plan >"$work/prep/verify_plan.json"
echo ctx >"$work/prep/pr_view.txt"
d=$(bash "$here/handoff.sh" digest "$work/prep")
bash "$here/handoff.sh" verify "$work/prep" "$d"
check "an unchanged prepare dir verifies" "$?" "0"
echo forged >"$work/prep/verify_plan.json"
bash "$here/handoff.sh" verify "$work/prep" "$d" 2>/dev/null
check "a changed prepare file fails verification" "$?" "1"
echo plan >"$work/prep/verify_plan.json"
echo extra >"$work/prep/extra.txt"
bash "$here/handoff.sh" verify "$work/prep" "$d" 2>/dev/null
check "an added prepare file fails verification" "$?" "1"
rm "$work/prep/extra.txt"

echo forged >"$work/agent/verify_plan.json"
echo result >"$work/agent/verify_result.json"
ln -s /etc/passwd "$work/agent/link.txt"
bash "$here/handoff.sh" merge "$work/prep" "$work/agent" "$work/out"
check "merge keeps prepare's file over the agent's copy" "$(cat "$work/out/verify_plan.json")" "plan"
check "merge takes the agent's own outputs" "$(cat "$work/out/verify_result.json")" "result"
check "merge skips symlinks" "$( [ -e "$work/out/link.txt" ] && echo present || echo absent)" "absent"

# Prepare's names are reserved whatever their size or type; only agent files are capped.
mkdir -p "$work/mprep" "$work/magent" "$work/mout"
head -c $((5 * 1024 * 1024 + 10)) /dev/zero >"$work/mprep/big.bin"
echo agentcopy >"$work/magent/big.bin"
head -c $((5 * 1024 * 1024 + 10)) /dev/zero >"$work/magent/huge.txt"
head -c $((5 * 1024 * 1024 + 10)) /dev/zero >"$work/magent/agent.bundle"
ln -s /etc/hostname "$work/mprep/X"
echo agentX >"$work/magent/X"
bash "$here/handoff.sh" merge "$work/mprep" "$work/magent" "$work/mout" 2>/dev/null
check "an oversized prepare file is kept, not replaced by the agent's copy" \
  "$(wc -c <"$work/mout/big.bin" | tr -d ' ')" "$((5 * 1024 * 1024 + 10))"
check "an agent file over 5 MB is skipped" "$( [ -e "$work/mout/huge.txt" ] && echo present || echo absent)" "absent"
check "an agent.bundle over 5 MB is kept" "$(wc -c <"$work/mout/agent.bundle" | tr -d ' ')" "$((5 * 1024 * 1024 + 10))"
check "an agent file named like a prepare symlink is not copied" \
  "$( { [ -e "$work/mout/X" ] || [ -L "$work/mout/X" ]; } && echo present || echo absent)" "absent"

# ---------- consumer repo, origin and an agent checkout ----------
git init -q --bare -b main "$work/origin.git"
git init -q -b main "$work/seed"
commit "$work/seed" README.md one
git -C "$work/seed" push -q "$work/origin.git" main:main main:refs/heads/feature
base=$(git -C "$work/seed" rev-parse HEAD)

git clone -q "$work/origin.git" "$work/agentrepo"
git -C "$work/agentrepo" checkout -q -B feature "$base"

collect() { # collect <upload-dir>
  (cd "$work/agentrepo" && OUTPUT_DIR="$work/agentout" BUNDLE_BASE="$base" bash "$here/handoff.sh" collect "$1" >/dev/null)
}

mkdir -p "$work/agentout"
echo '{}' >"$work/agentout/review_payload.json"
collect "$work/up0"
check "collect with no commits writes no bundle but copies outputs" \
  "$( [ -e "$work/up0/agent.bundle" ] && echo bundle || echo none)/$(cat "$work/up0/review_payload.json")" "none/{}"

commit "$work/agentrepo" src/fix.ts "fixed"
collect "$work/up1"
check "collect bundles the agent's commit" "$( [ -s "$work/up1/agent.bundle" ] && echo yes)" "yes"

# The publish job's checkout of origin.
git clone -q "$work/origin.git" "$work/pub"

push() { # push <bundle> <mode> [fence] -> rc, output file
  rm -f "$work/reason.txt" "$work/gh_out"
  (cd "$work/pub" && GH_TOKEN=x EXPECTED_HEAD="$base" BRANCH=feature PUSH_MODE="$2" FENCE="${3:-}" RUN_NAME=review \
    FAILURE_FILE="$work/reason.txt" GITHUB_OUTPUT="$work/gh_out" AGENT_TSX="${AGENT_TSX:-false}" \
    bash "$here/push-bundle.sh" "$1" >/dev/null 2>&1)
  rc=$?
}

push "$work/up0/agent.bundle" lease
check "no bundle: nothing pushed, exit 0" "$rc/$(cat "$work/gh_out" | head -n1)" "0/pushed=false"

push "$work/up1/agent.bundle" lease
check "a bundle on the expected head is pushed with a lease" \
  "$rc/$(git -C "$work/origin.git" rev-parse feature)" "0/$(git -C "$work/agentrepo" rev-parse HEAD)"
check "push outputs the commit count" "$(awk -F= '$1 == "commits" {print $2}' "$work/gh_out")" "1"

# The branch moves on origin after the agent started: the lease fails.
git -C "$work/seed" fetch -q "$work/origin.git" feature
git -C "$work/seed" checkout -q -B feature FETCH_HEAD
commit "$work/seed" other.txt "human"
git -C "$work/seed" push -q "$work/origin.git" feature:feature
commit "$work/agentrepo" src/fix2.ts "again"
collect "$work/up2"
git -C "$work/pub" fetch -q origin
push "$work/up2/agent.bundle" lease
check "a branch that advanced is refused with the run name" "$rc/$(cat "$work/reason.txt")" "1/Branch advanced during review run."

push "$work/up2/agent.bundle" replace
check "replace mode overwrites the branch" "$rc/$(git -C "$work/origin.git" rev-parse feature)" "0/$(git -C "$work/agentrepo" rev-parse HEAD)"

# A bundle whose tip does not descend from the expected head.
git init -q -b main "$work/rogue"
commit "$work/rogue" evil.sh "rm -rf"
(cd "$work/rogue" && git bundle create "$work/rogue.bundle" HEAD 2>/dev/null)
push "$work/rogue.bundle" replace
check "a bundle that does not build on the expected head is refused" \
  "$rc/$(awk '/do not build on/ {f=1} END {print f+0}' "$work/reason.txt")" "1/1"

printf 'not a bundle' >"$work/junk.bundle"
push "$work/junk.bundle" lease
check "an unreadable bundle is refused" "$rc/$(cat "$work/reason.txt")" "1/The agent's commits could not be read from its bundle."

# The fence check runs through agent-tsx; stub it to pass or fail.
git -C "$work/origin.git" update-ref refs/heads/feature "$base"
git -C "$work/pub" fetch -q origin
printf '#!/usr/bin/env bash\necho "src/fix.ts is outside docs/feature-map/"; exit 1\n' >"$work/fence-fail"
printf '#!/usr/bin/env bash\nexit 0\n' >"$work/fence-pass"
chmod +x "$work/fence-fail" "$work/fence-pass"
AGENT_TSX="$work/fence-fail" push "$work/up1/agent.bundle" lease feature-map
check "a fence violation is refused before pushing" \
  "$rc/$(awk '/outside its fence/ {f=1} END {print f+0}' "$work/reason.txt")/$(git -C "$work/origin.git" rev-parse feature)" "1/1/$base"
AGENT_TSX="$work/fence-pass" push "$work/up1/agent.bundle" lease feature-map
check "a bundle inside the fence is pushed" "$rc" "0"

# ---------- .github/ is off limits to the agent ----------
# agent_bundle <name> <start sha> <commands...>: a fresh agent checkout at <start sha> that runs the
# commands, then bundles what it committed after <start sha> into $work/<name>.bundle.
agent_bundle() {
  local name="$1" start="$2"
  shift 2
  git clone -q "$work/origin.git" "$work/$name"
  git -C "$work/$name" checkout -q -B feature "$start"
  "$@"
  (cd "$work/$name" && git bundle create "$work/$name.bundle" HEAD "^$start" 2>/dev/null)
}
reset_feature() {
  git -C "$work/origin.git" update-ref refs/heads/feature "$base"
  git -C "$work/pub" fetch -q origin
}

reset_feature
agent_bundle wf "$base" commit "$work/wf" .github/workflows/evil.yaml "on: push"
push "$work/wf.bundle" lease
check "a workflow edit is refused for every agent" \
  "$rc/$(awk '/under .github\/.*evil.yaml/ {f=1} END {print f+0}' "$work/reason.txt")/$(git -C "$work/origin.git" rev-parse feature)" "1/1/$base"

agent_bundle act "$base" commit "$work/act" .github/actions/x/action.yml "runs: {}"
push "$work/act.bundle" replace
check "a local action edit is refused too" "$rc/$(git -C "$work/origin.git" rev-parse feature)" "1/$base"

agent_bundle plain "$base" commit "$work/plain" src/ok.ts "fine"
push "$work/plain.bundle" lease
check "a non-.github edit is pushed" "$rc/$(git -C "$work/origin.git" rev-parse feature)" "0/$(git -C "$work/plain" rev-parse HEAD)"

# update-branch: main gains a workflow change, the agent merges main into the PR branch.
reset_feature
git -C "$work/seed" checkout -q main
commit "$work/seed" .github/workflows/ci.yaml "on: pull_request"
git -C "$work/seed" push -q "$work/origin.git" main:main
main_sha=$(git -C "$work/seed" rev-parse main)
git -C "$work/pub" fetch -q origin
merge_main() { git -C "$1" fetch -q origin main && git -C "$1" merge -q --no-edit FETCH_HEAD; }

agent_bundle ub "$base" merge_main "$work/ub"
BASE_SHA="$main_sha" push "$work/ub.bundle" lease
check "update-branch may carry the base branch's workflows" "$rc/$(git -C "$work/origin.git" rev-parse feature)" "0/$(git -C "$work/ub" rev-parse HEAD)"
push "$work/ub.bundle" replace
check "without BASE_SHA the same merge is refused" "$rc/$(awk '/under .github/ {f=1} END {print f+0}' "$work/reason.txt")" "1/1"

reset_feature
ub_extra() { merge_main "$work/ubx" && commit "$work/ubx" .github/workflows/ci.yaml "on: push"; }
agent_bundle ubx "$base" ub_extra
BASE_SHA="$main_sha" push "$work/ubx.bundle" lease
check "update-branch with its own workflow edit is refused" \
  "$rc/$(awk '/differ from the base branch/ {f=1} END {print f+0}' "$work/reason.txt")/$(git -C "$work/origin.git" rev-parse feature)" "1/1/$base"

ub_new() { merge_main "$work/ubn" && commit "$work/ubn" .github/workflows/new.yaml "on: push"; }
agent_bundle ubn "$base" ub_new
BASE_SHA="$main_sha" push "$work/ubn.bundle" lease
check "update-branch adding a workflow the base lacks is refused" "$rc/$(git -C "$work/origin.git" rev-parse feature)" "1/$base"

# ---------- a push the remote declines is not "branch advanced" ----------
reset_feature
printf '#!/bin/sh\necho "protected branch" >&2\nexit 1\n' >"$work/origin.git/hooks/pre-receive"
chmod +x "$work/origin.git/hooks/pre-receive"
push "$work/plain.bundle" lease
check "a declined push reports git's reason, not a moved branch" \
  "$([ "$rc" -ne 0 ] && echo failed)/$(cat "$work/reason.txt")" \
  "failed/The push to feature failed: ! [remote rejected] $(git -C "$work/plain" rev-parse HEAD) -> feature (pre-receive hook declined)"
rm -f "$work/origin.git/hooks/pre-receive"

echo "handoff tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
