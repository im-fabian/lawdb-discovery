#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
D=${DISCOVERY_HOME:-"$HOME/www/.discovery"}
home="$D/passages"
work="$home/work"
py="$D/venv/bin/python"
mkdir -p "$home" "$D/logs"
chmod 700 "$home"
exec 8>"$home/lock"
flock -n 8 || exit 75
exec 9>"$D/job.lock"
flock 9
export TZ=Europe/Berlin XDG_CACHE_HOME="$D/cache" HF_HOME="$D/cache/huggingface"
export NUMBA_CACHE_DIR="$D/cache/numba" MPLCONFIGDIR="$D/cache/matplotlib"
cpus=$("$py" -m discovery.resources)
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS="$cpus" MKL_NUM_THREADS="$cpus" NUMBA_NUM_THREADS="$cpus"
export OMP_WAIT_POLICY=PASSIVE
export TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1 HF_HUB_OFFLINE=1
exec > "$D/logs/passages.log" 2>&1
out=${DISCOVERY_PUBLIC:-"$PWD/public/data"}
echo "Start $(date -Is)"
trap 'rc=$?; echo "$(date -Is) Status: $rc ($SECONDS s)"' EXIT
if [[ ${1:-} != --resume ]]; then
    rm -rf -- "$work"
    mkdir -m 700 "$work"
    date -d yesterday +%F > "$work/asof"
    "$py" -m discovery.export --full --through "$(cat "$work/asof")" --output "$work/raw.parquet"
    exports_dir="${DISCOVERY_EXPORTS_DIR:-$D/exports}"
    "$py" -m discovery.store_export --source "$work/raw.parquet" --exports-dir "$exports_dir" --key full --through "$(cat "$work/asof")"
    "$py" -m discovery.corpus prepare "$home" "$out"
    rm -f -- "$work/raw.parquet"
    touch "$work/ready"
fi
test -f "$work/ready"
for phase in embed fit assign refine publish; do
    "$py" -m discovery.corpus "$phase" "$home" "$out"
done
rm -rf -- "$work"
