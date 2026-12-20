#!/usr/bin/env bash
# One-off private observations review, independent of monthly publication.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
D=${DISCOVERY_HOME:-"$HOME/www/.discovery"}
mkdir -p "$D/observations-pilot"
chmod 700 "$D/observations-pilot"
exec 9>"$D/job.lock"
flock -n 9 || { echo 'Discovery läuft bereits.' >&2; exit 75; }
exec > >(tee "$D/observations-pilot/run.log") 2>&1
"$D/venv/bin/python" -m discovery.observations_pilot --output "$D/observations-pilot" "$@"
