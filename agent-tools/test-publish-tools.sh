#!/usr/bin/env bash
# Tests for finish-run.sh and post-thread-replies.sh against a stub gh. No network.
# Run: bash agent-tools/test-publish-tools.sh   (needs bash and jq)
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
count() { awk -v pat="$1" 'index($0, pat) {n++} END {print n+0}' "$2" 2>/dev/null || echo 0; }

# Stub gh: logs every call. GraphQL comment lookups: "gone" is null, "other" is on PR 9,
# "failpost" gets REST id 666 whose reply POST fails. Thread lookups: "t_other" is on PR 9,
# "t_nocomment" holds only comment "zzz"; any other thread is on o/r#5 and holds c1, c2, c3, failpost.
mkdir -p "$work/bin"
cat >"$work/bin/gh" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$STUB_DIR/gh.log"
comment() { printf '{"data":{"node":{"databaseId":%s,"pullRequest":{"number":%s,"repository":{"nameWithOwner":"O/R"}}}}}\n' "$1" "$2"; }
thread() { printf '{"data":{"node":{"pullRequest":{"number":%s,"repository":{"nameWithOwner":"o/r"}},"comments":{"nodes":[{"id":"%s"}]}}}}\n' "$1" "$2"; }
case " $* " in
  *"comments/666/replies"*) exit 1 ;;
  *"resolveReviewThread"*"id=badthread"*) exit 1 ;;
  *"PullRequestReviewThread"*"id=t_other"*) thread 9 c1 ;;
  *"PullRequestReviewThread"*"id=t_nocomment"*) thread 5 zzz ;;
  *"PullRequestReviewThread"*)
    printf '{"data":{"node":{"pullRequest":{"number":5,"repository":{"nameWithOwner":"o/r"}},"comments":{"nodes":[{"id":"c1"},{"id":"c2"},{"id":"c3"},{"id":"failpost"}]}}}}\n' ;;
  *"databaseId"*"id=gone"*) echo '{"data":{"node":null}}' ;;
  *"databaseId"*"id=other"*) comment 102 9 ;;
  *"databaseId"*"id=failpost"*) comment 666 5 ;;
  *"databaseId"*) comment 101 5 ;;
esac
exit 0
EOF
chmod +x "$work/bin/gh"

# Stub agent-status: logs its arguments.
cat >"$work/status" <<'EOF'
#!/usr/bin/env bash
printf '%s|%s|%s\n' "$1" "${2:-}" "${STATUS_DETAILS:-}" >>"$STUB_DIR/status.log"
EOF
chmod +x "$work/status"

# ---------- finish-run.sh ----------
finish() { # finish <prepare> <agent> <publish> [proceed]
  rm -f "$work/gh.log" "$work/status.log"
  outcome=$(STUB_DIR="$work" PATH="$work/bin:$PATH" GH_REPO=o/r STATUS_NUMBER=9 STATUS_LABEL=agent:review \
    PREPARE_RESULT="$1" AGENT_RESULT="$2" PUBLISH_STATUS="$3" PROCEED="${4:-true}" \
    AGENT_STATUS="$work/status" bash "$here/finish-run.sh")
}

USAGE_FILE="$work/usage.json" finish success success success
check "success reports done with usage" "$outcome/$(cat "$work/status.log")" "success/done||$work/usage.json"
check "success removes in-progress, adds no blocked" \
  "$(count 'DELETE repos/o/r/issues/9/labels/agent:in-progress' "$work/gh.log")/$(count 'agent:blocked' "$work/gh.log")" "1/0"

printf 'Branch advanced during review run.\n' >"$work/reason.txt"
FAILURE_FILES="$work/missing.txt $work/reason.txt" finish success success failure
check "a publish failure is blocked with the first reason file" "$outcome/$(cat "$work/status.log")" \
  "failure/failed|**Reason:** Branch advanced during review run. Re-add \`agent:review\` to retry.|"
check "a failure adds agent:blocked and removes in-progress" \
  "$(count 'labels[]=agent:blocked' "$work/gh.log")/$(count 'labels/agent:in-progress' "$work/gh.log")" "1/1"

FAILURE_REASON="Fix .agents/config.yaml on the default branch" finish failure skipped failure
check "a prepare failure uses the passed reason" "$(cat "$work/status.log")" \
  "failed|**Reason:** Fix .agents/config.yaml on the default branch. Re-add \`agent:review\` to retry.|"

finish failure skipped success
check "a failure with no reason still reports, with a fallback" "$(cat "$work/status.log")" \
  "failed|**Reason:** (no reason recorded; check the workflow run). Re-add \`agent:review\` to retry.|"

printf 'line one\nline two\t`x`\n%0400d' 0 >"$work/long.txt"
FAILURE_FILES="$work/long.txt" finish success failure success
reason_len=$(awk -F'|' '{print $2}' "$work/status.log" | awk '{sub(/^\*\*Reason:\*\* /, ""); sub(/\. Re-add .*/, ""); print length($0)}')
check "an agent reason is flattened to one line and capped" \
  "$(awk -F'|' 'NR == 1 && /line one line two/ {print "flat"}' "$work/status.log")/$reason_len" "flat/300"

ADD_BLOCKED=false finish success failure success
check "ADD_BLOCKED=false skips the blocked label" "$(count 'agent:blocked' "$work/gh.log")" "0"

RETRY_LABEL=agent:implement finish success success cancelled
check "cancelled names the retry label and adds no blocked" "$outcome/$(cat "$work/status.log")/$(count 'agent:blocked' "$work/gh.log")" \
  "cancelled/failed|The run was cancelled or timed out. Re-add \`agent:implement\` to retry.|/0"
finish success cancelled failure
check "cancelled wins over failure" "$outcome" "cancelled"

finish success skipped success false
check "a refusal from prepare posts nothing and leaves agent:in-progress to its owner" \
  "$outcome/$( [ -e "$work/status.log" ] && echo status || echo none)/$(count 'labels/agent:in-progress' "$work/gh.log")" "skipped/none/0"

RETRY_HINT="Edit the issue to retry." finish success failure success
check "RETRY_HINT replaces the re-add text" "$(awk -F'|' '{print $2}' "$work/status.log")" \
  "**Reason:** (no reason recorded; check the workflow run). Edit the issue to retry."
RETRY_HINT="" finish success success cancelled
check "an empty RETRY_HINT drops the hint" "$(awk -F'|' '{print $2}' "$work/status.log")" "The run was cancelled or timed out."
REMOVE_IN_PROGRESS=false finish success failure success
check "REMOVE_IN_PROGRESS=false leaves agent:in-progress alone" "$(count 'agent:in-progress' "$work/gh.log")" "0"

rm -rf "$work/rt"
RUNNER_TEMP="$work/rt" QUIET_SUCCESS=true finish success success success
check "QUIET_SUCCESS posts nothing when this job wrote no status" "$( [ -e "$work/status.log" ] && echo status || echo none)" "none"
mkdir -p "$work/rt/agent-status" && echo 5 >"$work/rt/agent-status/comment-id"
RUNNER_TEMP="$work/rt" QUIET_SUCCESS=true finish success success success
check "QUIET_SUCCESS still finishes a status this job wrote" "$(cut -d'|' -f1 "$work/status.log")" "done"

# ---------- post-thread-replies.sh ----------
replies() { # replies <json> [resolve]
  rm -f "$work/gh.log"
  printf '%s' "$1" >"$work/replies.json"
  STUB_DIR="$work" PATH="$work/bin:$PATH" GH_REPO=o/r PR_NUMBER=5 RESOLVE_THREADS="${2:-false}" \
    bash "$here/post-thread-replies.sh" "$work/replies.json" >"$work/out" 2>&1
  rc=$?
}

replies '[]'
check "no replies makes no calls" "$rc/$(count 'api' "$work/gh.log")" "0/0"

replies '[{"commentId":"gone","body":"x"},{"commentId":"c2","body":"Fixed","resolved":true,"threadId":"t2"}]'
check "a comment that doesn't resolve is skipped; the rest are posted" \
  "$rc/$(count 'pulls/5/comments/101/replies' "$work/gh.log")" "0/1"
check "threads are not resolved unless asked" "$(count 'resolveReviewThread' "$work/gh.log")" "0"

replies '[{"commentId":"c1","body":"a","resolved":false,"threadId":"t1"},{"commentId":"c2","body":"b","resolved":true,"threadId":"t2"}]' true
check "resolve mode resolves only threads marked resolved" \
  "$(count 'resolveReviewThread' "$work/gh.log")/$(count 'isResolved } } } -f id=t2' "$work/gh.log")" "1/1"

replies '[{"commentId":"c1","body":"a","resolved":true,"threadId":"badthread"},{"commentId":"c2","body":"b"}]' true
check "a thread that can't be resolved is a warning, not a failure" \
  "$rc/$(count 'replies' "$work/gh.log")" "0/2"

replies '[{"commentId":"c1","body":"a"},{"commentId":"failpost","body":"b"},{"commentId":"c3","body":"c"}]'
check "a failed reply is a warning and the next reply is still posted" \
  "$rc/$(count 'Could not post reply to failpost' "$work/out")/$(count 'comments/101/replies' "$work/gh.log")" "0/1/2"

replies '[{"commentId":"other","body":"a","resolved":true,"threadId":"t1"},{"commentId":"c1","body":"b"}]' true
check "a comment on another PR is not replied to" \
  "$(count 'comments/102/replies' "$work/gh.log")/$(count 'comments/101/replies' "$work/gh.log")/$(count 'resolveReviewThread' "$work/gh.log")" "0/1/0"

replies '[{"commentId":"c1","body":"a","resolved":true,"threadId":"t_other"}]' true
check "a thread on another PR is not resolved" \
  "$rc/$(count 'comments/101/replies' "$work/gh.log")/$(count 'resolveReviewThread' "$work/gh.log")/$(count 'not a thread of' "$work/out")" "0/1/0/1"

replies '[{"commentId":"c1","body":"a","resolved":true,"threadId":"t_nocomment"}]' true
check "a thread without the replied-to comment is not resolved" \
  "$rc/$(count 'resolveReviewThread' "$work/gh.log")/$(count 'not a thread of' "$work/out")" "0/0/1"

replies '[{"commentId":"@/etc/passwd","body":"a","resolved":true,"threadId":"@/etc/hosts"}]' true
check "ids are passed with -f, never -F" "$(count ' -F ' "$work/gh.log")" "0"

echo "publish-tools tests: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
