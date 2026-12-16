#!/usr/bin/env bash
# The fixture site on localhost, for an uplift run that extracts it.
set -euo pipefail
exec bash "$(cd "$(dirname "$0")" && pwd)/../fixture-site/start.sh"
