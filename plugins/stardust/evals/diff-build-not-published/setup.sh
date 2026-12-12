#!/usr/bin/env bash
# The fixture site on localhost, and the plugin scripts as the diff skill's Run it copies them.
set -euo pipefail
exec bash "$(cd "$(dirname "$0")" && pwd)/../fixture-site/start.sh" --scripts
