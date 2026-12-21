#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
D=${DISCOVERY_HOME:-"$HOME/www/.discovery"}
mkdir -p "$D/observations" "$D/logs"
exec 9>"$D/job.lock"
flock -n 9 || { echo 'Discovery läuft bereits.' >&2; exit 75; }
exec > >(tee "$D/logs/observations.log") 2>&1
stage="$D/observations/stage-$(date -u +%Y%m%dT%H%M%S)"
args=()
if [[ -f "$D/observations-pilot/sample.json" ]]; then args+=(--exclude-sample "$D/observations-pilot/sample.json"); fi
"$D/venv/bin/python" -m discovery.observations_full --output "$stage" --publish "${DISCOVERY_PUBLIC:-$PWD/public/data}" "${args[@]}" "$@"
