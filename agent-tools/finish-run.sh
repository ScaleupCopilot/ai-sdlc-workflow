#!/usr/bin/env bash
# Last step of every agent run, in the publish job: works out how the run ended from the job
# results, updates the status comment, and fixes up the labels.
#
# Usage: finish-run.sh
# Env:
#   GH_TOKEN, GH_REPO          as for gh
#   STATUS_NUMBER, STATUS_LABEL as for agent-status.sh
#   PREPARE_RESULT, AGENT_RESULT, PUBLISH_STATUS
#                              needs.prepare.result, needs.agent.result and job.status
#   PROCEED                    needs.prepare.outputs.proceed; anything but "true" means prepare
#                              stopped the run on purpose (a refusal it already reported)
#   RETRY_LABEL                the label a human re-adds to retry (default STATUS_LABEL)
#   RETRY_HINT                 replaces "Re-add `<RETRY_LABEL>` to retry." when set; set it
#                              empty for no hint (e.g. a run no label starts)
#   REMOVE_IN_PROGRESS         "false" to leave agent:in-progress alone (default true), for an
#                              agent that runs beside the others and never set it. A skipped
#                              run never removes it either.
#   QUIET_SUCCESS              "true" to report done only when this job already posted a status
#                              (feature-map comments only when it changed something)
#   ADD_BLOCKED                "false" to skip the agent:blocked label on failure (default true)
#   FAILURE_REASON             a reason from an earlier job, used when set
#   FAILURE_FILES              space-separated reason files, first non-empty one wins
#   USAGE_FILE                 optional ccusage JSON for the done footer
#   AGENT_STATUS               path to agent-status.sh (default: next to this script)
#
# The outcome is cancelled if any job was cancelled, failed if any job failed, skipped if
# prepare stopped the run on purpose, and done otherwise. A failure always ends up as a comment
# with the run link, even when no earlier job got as far as posting the status comment, because
# agent-status.sh creates the comment when it finds none. Prints the outcome.
set -uo pipefail

number="${STATUS_NUMBER:?STATUS_NUMBER is required}"
label="${STATUS_LABEL:?STATUS_LABEL is required}"
retry="${RETRY_LABEL:-$label}"
hint="${RETRY_HINT-Re-add \`${retry}\` to retry.}"
repo="${GH_REPO:-${GITHUB_REPOSITORY:-}}"
status_tool="${AGENT_STATUS:-$(dirname "$0")/agent-status.sh}"

results="${PREPARE_RESULT:-} ${AGENT_RESULT:-} ${PUBLISH_STATUS:-}"
case " $results " in
  *" cancelled "*) outcome=cancelled ;;
  *" failure "*) outcome=failure ;;
  *)
    if [ "${PROCEED:-}" != "true" ]; then outcome=skipped; else outcome=success; fi ;;
esac

# Reason text can come from the agent job, which ran PR code: keep one line, cap its length.
reason="${FAILURE_REASON:-}"
if [ -z "$reason" ]; then
  for file in ${FAILURE_FILES:-}; do
    if [ -s "$file" ]; then reason=$(head -c 2000 "$file"); break; fi
  done
fi
reason=$(printf '%s' "$reason" | tr '\r\n\t' '   ' | sed -e 's/  */ /g' -e 's/^ //' -e 's/ $//' | cut -c1-300)
reason="${reason%.}"
[ -n "$reason" ] || reason="(no reason recorded; check the workflow run)"

label_api() { # label_api <POST|DELETE> <label>
  if [ "$1" = POST ]; then
    gh api --method POST "repos/${repo}/issues/${number}/labels" -f "labels[]=$2" --silent
  else
    gh api --method DELETE "repos/${repo}/issues/${number}/labels/$2" --silent
  fi
}

case "$outcome" in
  success)
    if [ "${QUIET_SUCCESS:-false}" != "true" ] || [ -s "${RUNNER_TEMP:-/tmp}/agent-status/comment-id" ]; then
      STATUS_DETAILS="${USAGE_FILE:-}" "$status_tool" done
    fi ;;
  failure)
    [ "${ADD_BLOCKED:-true}" = "false" ] || label_api POST agent:blocked || true
    "$status_tool" failed "**Reason:** ${reason}.${hint:+ $hint}" ;;
  cancelled)
    "$status_tool" failed "The run was cancelled or timed out.${hint:+ $hint}" ;;
  skipped) ;;
esac

# A skipped run was refused before prepare set agent:in-progress, so the label (if any) belongs
# to another run on the same issue or PR; leave it.
if [ "$outcome" != "skipped" ] && [ "${REMOVE_IN_PROGRESS:-true}" != "false" ]; then
  label_api DELETE agent:in-progress 2>/dev/null || true
fi
echo "$outcome"
