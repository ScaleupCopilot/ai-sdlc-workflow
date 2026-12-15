#!/usr/bin/env bash
# Publish job: checks the agent's commits and pushes them. The bundle came from the agent job,
# which ran PR code, so nothing in it is trusted until it passes these checks.
#
# Usage: push-bundle.sh <agent.bundle>
#   Run from a checkout of the consumer repo that has EXPECTED_HEAD (fetch-depth: 0).
# Env:
#   GH_TOKEN        App token used for the push
#   EXPECTED_HEAD   the commit the agent started from: the PR head, or the base branch tip for
#                   a new issue branch
#   BRANCH          the branch to push to
#   PUSH_MODE       lease (an existing PR branch: only if it is still at EXPECTED_HEAD) or
#                   replace (the agent's own issue branch, which a re-run overwrites)
#   FENCE           optional; "feature-map" only allows plain files under docs/feature-map/
#   BASE_SHA        optional; the base branch commit an update-branch run merged in, read by the
#                   publish job itself (never from the agent's output). Without it the agent may
#                   not change anything under .github/; with it, each .github/ path the agent
#                   changed must end up exactly as it is in BASE_SHA.
#   RUN_NAME        e.g. "review", for "Branch advanced during review run."
#   FAILURE_FILE    where to write the reason when the push is refused
#   GITHUB_OUTPUT   receives pushed=true|false, commits=<n>, head_sha=<sha>
#   AGENT_TSX       default agent-tsx; runs the fence check
set -uo pipefail

bundle="${1:?usage: push-bundle.sh <agent.bundle>}"
expected="${EXPECTED_HEAD:?EXPECTED_HEAD is required}"
branch="${BRANCH:?BRANCH is required}"
mode="${PUSH_MODE:?PUSH_MODE is required}"
failure_file="${FAILURE_FILE:-${RUNNER_TEMP:-/tmp}/failure_reason.txt}"
out="${GITHUB_OUTPUT:-/dev/null}"
tsx="${AGENT_TSX:-agent-tsx}"

refuse() { # refuse <reason> [exit status]
  echo "$1" >"$failure_file"
  echo "push-bundle: $1" >&2
  exit "${2:-1}"
}
safe_git() { git -c core.hooksPath=/dev/null -c core.fsmonitor=false "$@"; }
no_commits() {
  echo "No commits to push."
  printf 'pushed=false\ncommits=0\nhead_sha=%s\n' "$expected" >>"$out"
  exit 0
}

[ -s "$bundle" ] || no_commits

safe_git cat-file -e "${expected}^{commit}" 2>/dev/null || refuse "The publish checkout does not have ${expected:0:12}."
safe_git fetch --quiet --no-tags --no-write-fetch-head "$bundle" "+HEAD:refs/agent/result" 2>/dev/null \
  || refuse "The agent's commits could not be read from its bundle."
result=$(git rev-parse refs/agent/result)

safe_git merge-base --is-ancestor "$expected" "$result" \
  || refuse "The agent's commits do not build on ${expected:0:12}; refusing to push."
commits=$(git rev-list --count "$expected..$result")
[ "$commits" -gt 0 ] || no_commits

case "${FENCE:-}" in
  "") ;;
  feature-map)
    violations=$("$tsx" agents/shared/publish-checks.ts fence "$expected" "$result" 2>&1) \
      || refuse "The agent changed files outside its fence: $(printf '%s' "$violations" | tr '\n' ';')" ;;
  *) refuse "Unknown fence ${FENCE}." 2 ;;
esac

# The App token can write workflows, so a planted workflow or local action would run with the
# repo's secrets. No agent may change .github/, except that update-branch may bring in the base
# branch's own versions of those files.
github_paths=()
while IFS= read -r -d '' path; do github_paths+=("$path"); done \
  < <(safe_git diff -z --name-only --no-renames "$expected" "$result" -- .github/)
if [ "${#github_paths[@]}" -gt 0 ]; then
  listed=$(printf '%s, ' "${github_paths[@]}")
  listed="${listed%, }"
  if [ -z "${BASE_SHA:-}" ]; then
    refuse "The agent changed files under .github/, which agents may not push: ${listed}."
  fi
  safe_git cat-file -e "${BASE_SHA}^{commit}" 2>/dev/null \
    || refuse "The publish checkout does not have the base commit ${BASE_SHA:0:12}."
  safe_git --literal-pathspecs diff --quiet "$BASE_SHA" "$result" -- "${github_paths[@]}" \
    || refuse "The agent changed files under .github/ that differ from the base branch (${BASE_SHA:0:12}): ${listed}."
fi

case "$mode" in
  lease) lease="--force-with-lease=refs/heads/${branch}:${expected}" ;;
  replace) lease="--force" ;;
  *) refuse "Unknown push mode ${mode}." 2 ;;
esac

auth=$(printf 'x-access-token:%s' "${GH_TOKEN:?GH_TOKEN is required}" | base64 | tr -d '\n')
err=$(mktemp)
safe_git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $auth" \
  push "$lease" origin "${result}:refs/heads/${branch}" 2>"$err"
status=$?
if [ "$status" -ne 0 ]; then
  cat "$err" >&2
  if awk 'tolower($0) ~ /non-fast-forward|fetch first|stale info/ {f=1} END {exit !f}' "$err"; then
    refuse "Branch advanced during ${RUN_NAME:-agent} run."
  fi
  # Anything else (a protected branch, a declined hook, a missing permission): say what git said.
  detail=$(awk '
    { sub(/^[ \t]+/, ""); sub(/[ \t\r]+$/, "") }
    /^! \[remote rejected\]/ && !r { r = $0 }
    /^error:/ && !e { e = $0 }
    /^remote:/ && !m { m = $0 }
    END { print (r != "" ? r : (e != "" ? e : m)) }' "$err" | cut -c1-300)
  refuse "The push to ${branch} failed: ${detail:-git push exited with status ${status}}" "$status"
fi
printf 'pushed=true\ncommits=%s\nhead_sha=%s\n' "$commits" "$result" >>"$out"
echo "Pushed $commits commit(s) to $branch."
