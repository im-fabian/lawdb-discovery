"""Compress exported Parquet snapshots to gzip and update manifest.json atomically."""
import argparse
from datetime import date, datetime, timezone
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
from tempfile import NamedTemporaryFile


def compress_file(source: Path, dest: Path, level: int = 6) -> dict:
    """Stream-compress source to dest with gzip, returning size and sha256."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    digest = sha256()
    size = 0
    with NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
        temp_path = Path(tmp.name)
    try:
        with source.open("rb") as src, temp_path.open("wb") as raw:
            with gzip.GzipFile(filename=source.name, mode="wb", fileobj=raw, compresslevel=level) as gz:
                shutil.copyfileobj(src, gz, length=1024 * 1024)
        with temp_path.open("rb") as check:
            while chunk := check.read(1024 * 1024):
                digest.update(chunk)
                size += len(chunk)
        os.chmod(temp_path, 0o640)
        temp_path.replace(dest)
    except Exception:
        temp_path.unlink(missing_ok=True)
        raise
    return {"filename": dest.name, "size": size, "sha256": digest.hexdigest()}


def update_manifest(exports_dir: Path, key: str, meta: dict, through: str) -> Path:
    """Atomically record export metadata in manifest.json."""
    manifest_path = exports_dir / "manifest.json"
    data = {"files": {}}
    if manifest_path.is_file():
        try:
            loaded = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("files"), dict):
                data = loaded
        except (ValueError, OSError):
            pass
    data["files"][key] = {
        **meta,
        "through": through,
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    with NamedTemporaryFile(dir=exports_dir, mode="w", encoding="utf-8", delete=False) as tmp:
        json.dump(data, tmp, ensure_ascii=False, indent=2)
        tmp.write("\n")
        temp_path = Path(tmp.name)
    try:
        os.chmod(temp_path, 0o640)
        temp_path.replace(manifest_path)
    except Exception:
        temp_path.unlink(missing_ok=True)
        raise
    return manifest_path


def store_export(source: Path, exports_dir: Path, key: str, through: str, level: int = 6) -> dict:
    if key not in {"corpus", "full"}:
        raise ValueError(f"Unbekannter Export-Schlüssel: {key}")
    dest = exports_dir / f"{key}.parquet.gz"
    meta = compress_file(source, dest, level=level)
    update_manifest(exports_dir, key, meta, through)
    return meta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--exports-dir", type=Path, required=True)
    parser.add_argument("--key", choices=("corpus", "full"), required=True)
    parser.add_argument("--through", type=date.fromisoformat, required=True)
    parser.add_argument("--level", type=int, default=6)
    args = parser.parse_args()
    meta = store_export(args.source, args.exports_dir, args.key, args.through.isoformat(), level=args.level)
    print(json.dumps({"key": args.key, "through": args.through.isoformat(), **meta}, ensure_ascii=False))


if __name__ == "__main__":
    main()
