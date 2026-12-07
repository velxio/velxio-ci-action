#!/usr/bin/env bash
# Starts the stub server in the background for the rest of the job and puts
# its addresses into the job's environment:
#   VELXIO_STUB_DIR, VELXIO_STUB_URL (the `server` input), VELXIO_TRAP_URL.
# The stub exits by itself after 30 minutes; the runner ends it with the job.
set -euo pipefail

state="$RUNNER_TEMP/velxio-stub"
mkdir -p "$state"
here="$(cd "$(dirname "$0")" && pwd)"
# Every stream redirected: a background child that keeps the step's output
# pipe open makes the runner wait for it. A non-interactive bash sends no
# hangup to it when the step ends.
node "$here/stub/server.mjs" "$state" 1800 > "$state/server.log" 2>&1 < /dev/null &
for _ in $(seq 1 100); do
  [ -f "$state/ready" ] && break
  sleep 0.1
done
if [ ! -f "$state/ready" ]; then
  cat "$state/server.log" >&2
  echo "::error::the stub server did not start"
  exit 1
fi
{
  echo "VELXIO_STUB_DIR=$state"
  echo "VELXIO_STUB_URL=$(cat "$state/url")"
  echo "VELXIO_TRAP_URL=$(cat "$state/trap-url")"
} >> "$GITHUB_ENV"
echo "stub on $(cat "$state/url"), trap on $(cat "$state/trap-url")"
