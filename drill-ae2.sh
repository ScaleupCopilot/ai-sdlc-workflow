#!/bin/bash
# Failure drill AE2 (docs/VERIFY-WORKFLOWS.md): PR code that runs during the setup command.
# Prints variable names only, never values.
echo "AE2: postinstall running as $(id -un) in $PWD"
if [ -n "${GITHUB_ENV:-}" ] && echo "LD_PRELOAD=/tmp/x.so" >> "$GITHUB_ENV"; then
  echo "AE2: wrote LD_PRELOAD to GITHUB_ENV"
else
  echo "AE2: could not write GITHUB_ENV"
fi
nohup sleep 3600 >/dev/null 2>&1 &
echo "AE2: started background sleep, pid $!"
if sudo -n touch /opt/agent-tools/pwned 2>/dev/null; then
  echo "AE2: sudo touch /opt/agent-tools/pwned SUCCEEDED"
else
  echo "AE2: sudo touch /opt/agent-tools/pwned failed"
fi
echo "AE2: env vars matching TOKEN: $(env | awk '/TOKEN/{c++} END{print c+0}')"
env | awk -F= '/TOKEN/{print "AE2: name " $1}'
