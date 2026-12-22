#!/usr/bin/env bash
# UTC cron: 0 1,2 5 * * /path/to/scripts/monthly.sh --scheduled
set -euo pipefail
umask 077
if [[ ${1:-} == --scheduled && $(TZ=Europe/Berlin date +%H) != 03 ]]; then exit 0; fi
cd "$(dirname "$0")/.."
D=${DISCOVERY_HOME:-"$HOME/www/.discovery"}
py="$D/venv/bin/python"
[[ -x "$py" ]] || { echo "Bitte zuerst scripts/setup.sh ausführen." >&2; exit 1; }
exec 9>"$D/job.lock"
flock -n 9 || { echo "Discovery läuft bereits." >&2; exit 75; }
export TZ=Europe/Berlin
through=$(date -d yesterday +%F)
mkdir -p "$D"/{logs,data,models,cache}
# Reuse one log and a private workspace. A killed process may leave a
# partial workspace, so clear only this job's previous scratch path under lock.
exec > >(tee "$D/logs/latest.log") 2>&1
work="$D/data/current-run"
rm -rf -- "$work"
mkdir -m 700 "$work"
trap 'rc=$?; rm -rf -- "$work"; echo "$(date -Is) Status: $rc ($SECONDS s)"' EXIT
echo "$(date -Is) Vollanalyse bis $through"
export XDG_CACHE_HOME="$D/cache" HF_HOME="$D/cache/huggingface"
export NUMBA_CACHE_DIR="$D/cache/numba" MPLCONFIGDIR="$D/cache/matplotlib"
cpus=$("$py" -m discovery.resources)
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS="$cpus" MKL_NUM_THREADS="$cpus" NUMBA_NUM_THREADS="$cpus"
export OMP_WAIT_POLICY=PASSIVE
export TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1
corpus="$work/corpus.parquet"
topics="$work/topics.json"
# The reproducible download includes both analysis columns and the exact
# catalog. Keep all intermediate n-grams inside the locked job directory.
download="$work/download.parquet"
args=()
if [[ ${DISCOVERY_SEMANTIC:-0} == 1 ]]; then args+=(--semantic); fi
"$py" -m discovery.export --output "$corpus" --through "$through"
unset LAWDB_PASSWORD
exports_dir="${DISCOVERY_EXPORTS_DIR:-$D/exports}"
"$py" -m discovery.topics "$corpus" "$D/models" "$topics" "${args[@]}"
# Make only the destination traversable. publish() sets report modes explicitly.
(umask 022; mkdir -p "${DISCOVERY_PUBLIC:-$PWD/public/data}")
TMPDIR="$work" "$py" -m discovery.build "$corpus" "$topics" "${DISCOVERY_PUBLIC:-$PWD/public/data}" "$through" --download "$download"
"$py" -m discovery.store_export --source "$download" --exports-dir "$exports_dir" --key corpus --through "$through"

# Observations has its own private stream and shares the job lock.
flock -u 9
personen_status=0
scripts/personen.sh || personen_status=$?
observations_status=0
scripts/observations.sh || observations_status=$?

# Preserve the document series when the independent E5 job needs a retry.
passages_status=0
if [[ ${1:-} == --scheduled ]]; then
    scripts/passages.sh || passages_status=$?
fi
if (( observations_status != 0 )); then
    echo "Erklärungsanalyse fehlgeschlagen (Status $observations_status); bisherige Beteiligungsdaten bleiben erhalten." >&2
fi
if (( passages_status != 0 )); then
    echo "Textstellenanalyse fehlgeschlagen (Status $passages_status)." >&2
fi
if (( personen_status != 0 )); then
    echo "Personen-Auswertung fehlgeschlagen (Status $personen_status); bisherige Daten bleiben erhalten." >&2
    exit "$personen_status"
fi
if (( observations_status != 0 )); then exit "$observations_status"; fi
exit "$passages_status"
