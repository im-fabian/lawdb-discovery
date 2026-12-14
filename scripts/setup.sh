#!/usr/bin/env bash
# Installs only into the persistent site volume. Run again after a Python upgrade.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
requirements=(-r requirements.txt)
case "$*" in
  "") ;;
  --semantic) requirements+=(-r requirements-semantic.txt) ;;
  *) echo "Usage: $0 [--semantic]" >&2; exit 2 ;;
esac
D=${DISCOVERY_HOME:-"$HOME/www/.discovery"}
mkdir -p "$D"
chmod 700 "$D"
exec 9>"$D/job.lock"
flock -n 9 || { echo "Discovery läuft bereits." >&2; exit 75; }
mkdir -p "$D"/{cache,logs,data,models}
export XDG_CACHE_HOME="$D/cache" PIP_CACHE_DIR="$D/cache/pip"
export HF_HOME="$D/cache/huggingface"
python3 -m venv "$D/venv"
py="$D/venv/bin/python"
"$py" -m pip install --disable-pip-version-check --only-binary=:all: pip==26.3.1
"$py" -m pip install --disable-pip-version-check --only-binary=:all: "${requirements[@]}"
"$py" -m pip check
"$py" -c 'import duckdb, pymysql, pyarrow.parquet, ruptures, sklearn'
if [[ ${1:-} == --semantic ]]; then
  "$py" -c 'import torch, bertopic, sentence_transformers, umap, hdbscan'
fi
