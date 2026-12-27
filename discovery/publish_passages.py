"""Publish a single pass of judgments as a compact index and versioned detail shards."""
from datetime import date
import fcntl
import json
import os
from pathlib import Path
import re
from secrets import token_hex
import shutil
from tempfile import TemporaryDirectory


def _json(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def _entries(doc, kinds, issues):
    """Keep public fields explicit. Never forward private review or source metadata."""
    public = {k: doc[k] for k in ("id", "court", "date", "case_number", "ecli", "url", "subjects")}
    blocks, details = [], []
    for block in doc["blocks"]:
        # None bedeutet von der Analyse ausgenommen. Der Zahlenwert -1 bedeutet
        # analysiert, aber ohne Thema. Diese Stellen bleiben suchbar und zählen mit.
        if block.get("topic") is None:
            continue
        # Die Reihenfolge der ersten Nennung legt die Nummern für die gesamte
        # Ausgabe fest. Der Index liefert die Wörterbücher nach dem letzten Urteil.
        kind = kinds.setdefault(block["kind"], len(kinds))
        hits = block.get("issue_evidence", {})
        mask = 0
        for label in block.get("issues", hits):
            bit = issues.setdefault(label, len(issues))
            # JavaScript verarbeitet Bitoperationen als vorzeichenbehaftete
            # 32-Bit-Werte. Für den Explorer bleiben die Bits 0 bis 30 verfügbar.
            if bit >= 31:
                raise ValueError("Zu viele Kategorien für die Bitmaske des Explorers.")
            mask |= 1 << bit
        # Vertrag mit public/passagen.js: Die Position im Blockarray verweist
        # auf dieselbe Position im Detailarray. Beide Listen stets gemeinsam
        # filtern, sonst erscheint beim Anklicken der falsche Beleg.
        blocks.append([int(block["topic"]), block.get("subtopic"), kind, mask,
                       block.get("rn_start"), block.get("rn_end")])
        details.append(dict(text=block["text"], heading=block.get("heading", ""),
                            issue_evidence=hits))
    public["blocks"] = blocks
    return public, details


def _write_shard(folder, number, rows):
    path = folder / f"{number}.json"
    path.write_text(_json(rows), encoding="utf-8")
    path.chmod(0o644)


def _stage(documents, meta, index, shards):
    """Stream the documents into the index and buffer at most 100 judgments."""
    kinds, issues = {}, {}
    current, previous = None, -1
    rows = {}
    with index.open("w", encoding="utf-8") as out:
        out.write('{"documents":[')
        for doc in documents:
            key = doc["id"]
            if type(key) is not int or key <= previous:
                raise ValueError("Nicht aufsteigende oder ungültige Entscheidungs-ID.")
            # Der Browser berechnet den Dateinamen direkt aus der ID, z. B. 723 → 7.json.
            # Durch die aufsteigende Reihenfolge kann kein bereits geschriebener
            # ID-Bereich erneut beginnen. Lücken in den IDs sind zulässig.
            bucket = key // 100
            if current is not None and current != bucket:
                _write_shard(shards, current, rows)
                rows.clear()
            public, rows[key] = _entries(doc, kinds, issues)
            if previous >= 0:
                out.write(",")
            out.write(_json(public))
            previous, current = key, bucket
        if not kinds:
            raise ValueError("Keine analysierten Textblöcke zur Veröffentlichung.")
        _write_shard(shards, current, rows)
        meta.update(kinds=list(kinds), issues=list(issues))
        out.write("],")
        # Das äußere Objekt ist seit Beginn des Streams offen. Nur die öffnende
        # Klammer der Metadaten auslassen, ihre schließende beendet den Index.
        out.write(_json(meta)[1:])
    index.chmod(0o644)


def _activate(folder, version, index, shards):
    # Serialize concurrent switches without a lock file in the public directory.
    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        target = folder / f"passages-{version}"
        shards.chmod(0o755)
        # Erst die Detaildateien bereitstellen. Schlägt der Indexwechsel fehl,
        # verweist der bisherige Index noch auf seine vollständige Version.
        shards.rename(target)
        try:
            index.replace(folder / "passages.json")
        except OSError:
            shutil.rmtree(target)
            raise
        # Die Sperre umfasst auch das Aufräumen. Sonst könnte ein paralleler
        # Lauf seine gerade aktivierte Version bereits wieder verlieren.
        for old in folder.iterdir():
            if (old != target and re.fullmatch(r"passages-[0-9a-f]{32}", old.name)
                    and not old.is_symlink() and old.is_dir()):
                shutil.rmtree(old)
    finally:
        os.close(fd)


def publish(documents, topics, subtopics, folder, asof, sample=False):
    """Consume a sorted iterator once and return the published version string."""
    version = token_hex(16)
    meta = dict(version=version, asof=date.fromisoformat(str(asof)).isoformat(),
                sample=bool(sample), topics={str(k): v for k, v in topics.items()},
                subtopics=subtopics)
    meta["topics"].setdefault("-1", "Ohne Zuordnung")
    folder = Path(folder)
    if not folder.exists():
        folder.mkdir(parents=True, exist_ok=True)
        folder.chmod(0o755)
    # Die temporären Dateien liegen auf demselben Dateisystem wie das Ziel.
    # So kann der fertige Index mit einem einzigen replace sichtbar werden.
    with TemporaryDirectory(dir=folder, prefix=".passages-") as tmp:
        index = Path(tmp) / "index.json"
        shards = Path(tmp) / "shards"
        shards.mkdir()
        _stage(documents, meta, index, shards)
        _activate(folder, version, index, shards)
    return version
