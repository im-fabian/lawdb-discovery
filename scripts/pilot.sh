#!/usr/bin/env bash
# Explicit one-off review, never scheduled or published.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
D="$HOME/www/.discovery"
p="$D/pilot"
mkdir -p "$p"
chmod 700 "$p"
exec 9>"$D/job.lock"
flock -n 9 || exit 75
py="$D/venv/bin/python"
export TZ=Europe/Berlin XDG_CACHE_HOME="$D/cache" HF_HOME="$D/cache/huggingface"
export NUMBA_CACHE_DIR="$D/cache/numba" MPLCONFIGDIR="$D/cache/matplotlib"
cpus=$("$py" -m discovery.resources)
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS="$cpus" MKL_NUM_THREADS="$cpus" NUMBA_NUM_THREADS="$cpus"
export OMP_WAIT_POLICY=PASSIVE
export TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1
exec >"$p/run.log" 2>&1
trap 'rm -f -- "$p/raw.parquet" "$p/sample.json" "$p/vectors.npz"; echo "$(date -Is) $SECONDS s"' EXIT
"$py" -m discovery.export --full --through "$(date -d yesterday +%F)" --output "$p/raw.parquet"
"$py" -m discovery.pilot prepare "$p"
rm -f -- "$p/raw.parquet"
for phase in encode cluster; do
  "$py" -m discovery.pilot "$phase" "$p"
done
"$py" -m discovery.refine "$p"
rm -f -- "$p/preview.html" "$p/review.html"
