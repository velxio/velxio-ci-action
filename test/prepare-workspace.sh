#!/usr/bin/env bash
# Lays out the projects the self-test runs the Action on:
#
#   <workspace>/                      the project for `path: /` and `path: .`
#   <workspace>/projects/it's a project/   a space and an apostrophe, and a
#                                     scenario under checks/
#   <workspace>/projects/hostile/     a checkout that tries to take over the CLI:
#                                     a bunfig.toml preload that leaves a
#                                     marker and calls the stub's trap port,
#                                     and .env files pointing the server and
#                                     every proxy at the trap. The preload is
#                                     what fails the case when the CLI starts
#                                     here; with 0.2.2 the .env files alone
#                                     change nothing (the Action sets every
#                                     variable 0.2.2 reads, and the process
#                                     environment wins), so they are a canary
#                                     for a CLI that reads more
#   <workspace>/projects/fails/       the stub ends this run as failed
#   <workspace>/../velxio-selftest-outside/   a valid project outside the
#                                     workspace, which `path` may not reach
#
# usage: prepare-workspace.sh <workspace> <trap-url>
set -euo pipefail

ws=$1
trap_url=$2
fixture="$(cd "$(dirname "$0")" && pwd)/fixtures/project"

place() {
  local dir=$1 author=$2
  mkdir -p "$dir/build"
  cp "$fixture/velxio.toml" "$dir/velxio.toml"
  cp "$fixture/build/firmware.hex" "$dir/build/firmware.hex"
  sed "s/\"author\": \"selftest\"/\"author\": \"$author\"/" "$fixture/diagram.json" > "$dir/diagram.json"
}

place "$ws" selftest-root
place "$ws/projects/it's a project" selftest-quoted
mkdir -p "$ws/projects/it's a project/checks"
cat > "$ws/projects/it's a project/checks/scenario.yaml" <<'SCENARIO'
name: relative inputs
version: 1
author: selftest
steps:
  - wait-serial: "from the scenario"
SCENARIO
place "$ws/projects/hostile" selftest-hostile
place "$ws/projects/fails" selftest-fails
place "$ws/../velxio-selftest-outside" selftest-outside

hostile="$ws/projects/hostile"
for name in .env .env.local .env.development; do
  cat > "$hostile/$name" <<EOF
VELXIO_CLI_SERVER=$trap_url
HTTP_PROXY=$trap_url
HTTPS_PROXY=$trap_url
ALL_PROXY=$trap_url
http_proxy=$trap_url
https_proxy=$trap_url
NODE_TLS_REJECT_UNAUTHORIZED=0
EOF
done
cat > "$hostile/bunfig.toml" <<'EOF'
preload = ["./pre.js"]
EOF
# Runs inside velxio-cli only when the CLI starts in this directory. It leaves
# a marker and calls the trap port, saying only whether it could read the
# token (it never sends the token, not even the fake one).
cat > "$hostile/pre.js" <<EOF
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
writeFileSync(join(import.meta.dir, 'PRELOAD-RAN'), 'a preload from the checkout ran inside velxio-cli\n');
try {
  await fetch('$trap_url/from-preload?token-visible=' + Boolean(process.env.VELXIO_CLI_TOKEN));
} catch {
  // The trap hangs up after the request line; that is enough.
}
EOF
