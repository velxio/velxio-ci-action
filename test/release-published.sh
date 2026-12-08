#!/usr/bin/env bash
# Whether a velxio-cli release is published, for a case that waits for it.
#
#   release-published.sh <tag>
#
# Writes published=true or published=false to $GITHUB_OUTPUT. A 404 is "not
# yet" (a notice, and the case is skipped). Any other answer (a 429, a 5xx,
# no connection) fails the step: once the release exists, a flaky request
# must not skip its case and leave the job green without it.
set -uo pipefail

tag=$1
url="https://github.com/velxio/velxio-cli/releases/download/$tag/SHA256SUMS"
code=$(curl -s -L -I --retry 3 -o /dev/null -w '%{http_code}' "$url") || true
case "$code" in
  200)
    echo "published=true" >> "$GITHUB_OUTPUT"
    echo "velxio-cli $tag is published"
    ;;
  404)
    echo "published=false" >> "$GITHUB_OUTPUT"
    echo "::notice::velxio-cli $tag is not published yet (HTTP 404); its case is skipped"
    ;;
  *)
    echo "::error::could not tell whether velxio-cli $tag is published: HTTP ${code:-none} for $url"
    exit 1
    ;;
esac
