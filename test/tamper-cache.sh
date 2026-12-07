#!/usr/bin/env bash
# The tool-cache copy of velxio-cli, for the self-test's tampered-cache case.
#
#   tamper-cache.sh plant  <version>   replace the cached binary with one that
#                                      is not the release (on Linux and macOS a
#                                      script that leaves TAMPERED-RAN in the
#                                      workspace; on Windows another program)
#   tamper-cache.sh verify <version>   the cached binary matches SHA256SUMS
#
# <version> as the Action resolves it (v0.2.2). The directory layout is the
# Action's own: $RUNNER_TOOL_CACHE/velxio-cli/<version>/<label>/.
set -euo pipefail

mode=$1
version=$2
case "$RUNNER_OS-$RUNNER_ARCH" in
  Linux-X64)   label=Linux_64bit ;;
  Linux-ARM64) label=Linux_ARM64 ;;
  macOS-X64)   label=macOS_64bit ;;
  macOS-ARM64) label=macOS_ARM64 ;;
  Windows-X64) label=Windows_64bit ;;
  *) echo "unsupported runner $RUNNER_OS-$RUNNER_ARCH" >&2; exit 1 ;;
esac
case "$label" in
  Windows_*) exe=velxio-cli.exe; asset="velxio-cli_${version}_${label}.exe" ;;
  *)         exe=velxio-cli;     asset="velxio-cli_${version}_${label}" ;;
esac
bin="$RUNNER_TOOL_CACHE/velxio-cli/$version/$label/$exe"

case "$mode" in
  plant)
    if [ ! -f "$bin" ]; then
      echo "no cached velxio-cli at $bin: an earlier case should have installed it" >&2
      exit 1
    fi
    if [ "$RUNNER_OS" = Windows ]; then
      # Runs and exits without talking to the stub, so the run count shows it.
      cp "$(cygpath -u "${SYSTEMROOT:-C:\\Windows}")/System32/whoami.exe" "$bin"
    else
      printf '#!/bin/sh\ntouch "%s/TAMPERED-RAN"\nexit 0\n' "$GITHUB_WORKSPACE" > "$bin"
      chmod 0755 "$bin"
    fi
    echo "planted a binary that is not velxio-cli $version at $bin"
    ;;
  verify)
    sums=$(curl -fsSL --retry 3 "https://github.com/velxio/velxio-cli/releases/download/$version/SHA256SUMS")
    want=$(printf '%s\n' "$sums" | awk -v a="$asset" '$2 == a || $2 == "*" a { print $1; exit }')
    if command -v sha256sum > /dev/null 2>&1; then have=$(sha256sum < "$bin" | awk '{ print $1 }'); else have=$(shasum -a 256 < "$bin" | awk '{ print $1 }'); fi
    if [ -z "$want" ] || [ "$have" != "$want" ]; then
      echo "the cached velxio-cli is not the release: sha256 $have, SHA256SUMS says ${want:-nothing}" >&2
      exit 1
    fi
    echo "the cached velxio-cli matches SHA256SUMS of $version ($have)"
    ;;
  *)
    echo "usage: tamper-cache.sh plant|verify <version>" >&2
    exit 2
    ;;
esac
