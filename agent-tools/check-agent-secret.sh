#!/usr/bin/env bash
# Fails the agent job early when the secret the chosen harness needs is not set, before any
# settings are installed or the consumer's setup command runs. Both secrets are optional in the
# workflow_call declarations, because a repo needs only the one for its harness.
#
# Usage: check-agent-secret.sh
# Env:
#   HARNESS                          the resolved harness (claude when empty)
#   HAS_CLAUDE_CODE_OAUTH_TOKEN      "true" when the secret is set (the workflow passes
#   HAS_OPENCODE_API_KEY             `secrets.X != ''`, never the secret itself)
#   OUTPUT_DIR                       where failure_reason.txt goes, for the run's status comment
set -euo pipefail

harness="${HARNESS:-claude}"
case "$harness" in
  claude) secret=CLAUDE_CODE_OAUTH_TOKEN; present="${HAS_CLAUDE_CODE_OAUTH_TOKEN:-}" ;;
  opencode) secret=OPENCODE_API_KEY; present="${HAS_OPENCODE_API_KEY:-}" ;;
  *)
    echo "::error title=Agent harness::unknown harness \`$harness\`"
    exit 1 ;;
esac

if [ "$present" != "true" ]; then
  msg="harness: $harness needs the $secret secret, but the caller did not pass it. Set it as a repo or org secret and pass it in the agent wrapper's secrets: block"
  echo "::error title=Missing secret::${msg}"
  if [ -n "${OUTPUT_DIR:-}" ]; then
    mkdir -p "$OUTPUT_DIR"
    printf '%s\n' "$msg" >"$OUTPUT_DIR/failure_reason.txt"
  fi
  exit 1
fi
echo "harness: $harness; $secret is set."
