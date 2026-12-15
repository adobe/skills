#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"

for skill in stardust extract rollout; do
  mkdir -p "stardust/scripts/$skill"
  cp -R "$HERE/../../skills/$skill/scripts/". "stardust/scripts/$skill/"
done

nohup node "$HERE/serve.mjs" >migration-fixture.log 2>&1 </dev/null &
for _ in $(seq 1 50); do
  if [ -s migration-origins.json ]; then exit 0; fi
  sleep 0.1
done
cat migration-fixture.log >&2
exit 1
