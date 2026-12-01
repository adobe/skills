#!/usr/bin/env bash
# Starts the fixture site on 127.0.0.1:4790 for this run (it stops itself after 30 minutes).
# Runs in the work directory; the server and the site stay in the scenario folder, so the
# agent sees only what an HTTP client sees.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PORT=4790
PIDFILE="${TMPDIR:-/tmp}/pzn-detect-fixture.pid"
if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then kill "$(cat "$PIDFILE")"; sleep 0.5; fi
nohup node "$HERE/fixtures/serve.mjs" --port "$PORT" --ttl 1800 </dev/null >/dev/null 2>&1 &
echo $! > "$PIDFILE"
for _ in $(seq 1 50); do
  curl -sf "http://127.0.0.1:$PORT/robots.txt" >/dev/null && exit 0
  sleep 0.1
done
echo "fixture server did not start on port $PORT" >&2
exit 1
