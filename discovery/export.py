"""Export a consistent snapshot of German EU judgments. Run with python -m discovery.export.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere an `JUDGMENTS`,
`FILTER`, `sections()` oder der Rechtsgebiets-/Volltextauswahl), MUSS die
Methodik-Dokumentation in den Modalen „Wie werden diese Daten ermittelt" in
`public/jahre.js`, `public/beteiligung.js`, `public/personen.js` und
`public/discovery.js` (`breaksMethod()` für „Wendepunkte im Zeitverlauf")
entsprechend angepasst werden!
"""
import argparse
from collections import Counter
from datetime import date, datetime, timedelta
from hashlib import sha256
from itertools import chain
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from urllib.parse import quote
from zoneinfo import ZoneInfo


# CuriaDocumentType's ARRET prefix would also admit ARRET_REF (a reference).
JUDGMENTS = ("ARRET", "ARRET_DR", "ARRET_NP", "ARRET_EXT", "JUDG", "JUDGMENT")
FILTER = """
 WHERE g.slug IN ('eugh','eug') AND d.decision_type IN %s AND d.decision_date <= %s
"""
CASES = """
SELECT d.id, c.primary_case_number AS number, c.subject_matter_codes AS codes,
       c.subject_matter_labels AS labels
FROM courts g JOIN court_decisions d ON d.court_id=g.id
JOIN court_case_decision p ON p.decision_id=d.id
JOIN court_cases c ON c.id=p.case_id
""" + FILTER + " ORDER BY d.id,p.sort_order,p.case_id"

# Separate query avoids multiplying long texts for joined cases. No sort on blobs.
TEXTS = """
SELECT d.id, d.ecli, d.celex, d.decision_date, d.decision_type,
       d.procedure_type, g.slug, t.content_plain, t.text_origin
FROM courts g JOIN court_decisions d ON d.court_id=g.id
LEFT JOIN decision_expressions x ON x.decision_id=d.id
    AND x.language='de' AND x.variant='full_text'
LEFT JOIN document_contents t ON t.contentable_id=x.id AND t.contentable_type=%s
""" + FILTER

REASONS = re.compile(
    r"(?im)^\s*(?:[IVX]+[. –-]+)?(?:Würdigung (?:durch |seitens )?(?:den |des )?Gericht(?:s|shof(?:s|es)?)"
    r"|rechtliche Würdigung|Entscheidungsgründe|zur Begründetheit|zur Sache)\s*:?\s*$"
)
QUESTION = re.compile(
    r"(?im)^\s*(?:zu den (?:Vorlage)?fragen|zur (?:ersten |zweiten |dritten )?(?:Vorlage)?frage"
    r"|zur Klage|zum Rechtsmittel)\s*:?\s*$"
)
COSTS = re.compile(r"(?im)^\s*(?:Kosten(?:entscheidung)?|Zu den Kosten)\s*:?\s*$")
OPERATIVE = re.compile(r"(?i)aus diesen Gründen (?:hat|entscheidet|erkennt|wird)\b")


def sections(raw):
    """Keep line breaks and original margin numbers, label fallback extracts explicitly."""
    text = (raw or "").strip()
    if not text:
        return "", "", "missing"
    if re.match(r"Der vollständige Wortlaut eines für die .Stahlträger", text) or text.casefold() in {"auszug", "tenor", "urteil"}:
        return "", "", "reference"
    text = re.sub(r"[^\S\n]+", " ", text.replace("\r", "\n"))
    text = re.sub(r" *\n+ *", "\n", text).strip()
    original = text
    tenor = ""
    end = OPERATIVE.search(text)
    if end:
        tenor, text = text[end.start():], text[:end.start()]
    cost = COSTS.search(text)
    if cost:
        text = text[:cost.start()]
    start = REASONS.search(text)
    mode = "reasons"
    if not start:
        start = QUESTION.search(text)
        mode = "partial"
    if start and text[start.end():].strip():
        return text[start.end():].strip(), tenor, mode
    if re.search(r"(?im)^tenor\s*:?$", original) or not text.strip():
        return original, tenor, "operative"
    return text.strip(), tenor, "unsegmented"


def case_metadata(rows):
    result = {}
    for row in rows:
        numbers, labels = result.setdefault(row["id"], ([], {}))
        if row["number"] and row["number"] not in numbers:
            numbers.append(row["number"])
        names = json.loads(row["labels"] or "null") or {}
        for code in json.loads(row["codes"] or "null") or []:
            name = (names.get(code) or {}).get("de")
            labels[code] = name or labels.get(code) or code
    return result


def judgment(row, metadata, *, full=False):
    numbers, labels = metadata.get(row["id"], ([], {}))
    if full:
        text, tenor = row["content_plain"] or "", ""
        section = "full" if text else "missing"
    else:
        text, tenor, section = sections(row["content_plain"])
    ecli = (row["ecli"] or "").strip()
    key = ecli or (row["celex"] or "").strip()
    doc = dict(
        id=row["id"], ecli=ecli, date=row["decision_date"].isoformat(),
        court="EuGH" if row["slug"] == "eugh" else "EuG",
        case_number=", ".join(numbers), subjects=list(labels.values()), codes=list(labels),
        url="https://lawdb.eu/de_EU/rechtsprechung/" + quote(key, safe=":") if key else "",
        procedure=row["procedure_type"] or "", decision_type=row["decision_type"],
        text=text, tenor=tenor, section=section, text_origin=row["text_origin"] or "",
        text_hash=sha256(text.encode()).hexdigest() if text else "",
    )
    if not full:
        # Both views come from the same consistent read. Keep the ordinary
        # text column and its hash unchanged for topics and earlier readers.
        from .phrase_source import reasons
        doc["reasons_text"] = reasons(text) if section == "reasons" else ""
        doc["full_text"] = (row["content_plain"] or "").strip() if text else ""
    return doc


def stream(db, through, *, full=False):
    with db.cursor() as cur:
        cur.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        cur.execute("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
        cur.execute(CASES, (JUDGMENTS, through))
        metadata = case_metadata(cur)
        cur.execute(TEXTS, (r"App\Models\DecisionExpression", JUDGMENTS, through))
        seen = set()
        for row in cur:
            key = row["ecli"] or row["id"]
            if key in seen:
                raise ValueError(f"Doppelte Entscheidung: {key}")
            seen.add(key)
            yield judgment(row, metadata, full=full)


def write_snapshot(rows, output):
    import pyarrow as pa
    import pyarrow.parquet as pq

    schema = pa.schema([
        ("id", pa.int64()), ("subjects", pa.list_(pa.string())), ("codes", pa.list_(pa.string())),
        *((name, pa.string()) for name in (
            "ecli", "date", "court", "case_number", "url", "procedure", "decision_type",
            "text", "tenor", "section", "text_origin", "text_hash",
        )),
    ])
    # Inspect a single row without materialising the database cursor. Plain
    # --full exports and legacy inputs retain the original schema.
    rows = iter(rows)
    first = next(rows, None)
    if first is not None:
        for column in ("reasons_text", "full_text"):
            if column in first:
                schema = schema.append(pa.field(column, pa.string()))
        rows = chain((first,), rows)
    output.parent.mkdir(parents=True, exist_ok=True)
    counts = Counter()
    with NamedTemporaryFile(dir=output.parent, delete=False) as fd:
        temp = Path(fd.name)
    try:
        with pq.ParquetWriter(temp, schema, compression="zstd") as writer:
            chunk = []
            for row in rows:
                counts[row["section"]] += 1
                chunk.append(row)
                if len(chunk) == 64:
                    writer.write_table(pa.Table.from_pylist(chunk, schema=schema))
                    chunk.clear()
            if chunk:
                writer.write_table(pa.Table.from_pylist(chunk, schema=schema))
        if not counts or set(counts) <= {"reference", "missing"}:
            raise ValueError("Keine auswertbaren Urteile, bisheriger Export bleibt erhalten.")
        temp.replace(output)
    finally:
        temp.unlink(missing_ok=True)
    return counts


def main():
    import pymysql
    from .config import load_env
    load_env()

    today = datetime.now(ZoneInfo("Europe/Berlin")).date()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--through", type=date.fromisoformat, default=today.replace(day=1)-timedelta(days=1))
    parser.add_argument("--full", action="store_true", help="Volltext für private Abschnittsanalyse")
    args = parser.parse_args()
    if not os.getenv("LAWDB_PASSWORD"):
        parser.error("LAWDB_PASSWORD fehlt")
    with pymysql.connect(
        host=os.getenv("LAWDB_HOST", "mysql_db"), user=os.getenv("LAWDB_USER", "lawdb_discovery_ro"),
        password=os.environ["LAWDB_PASSWORD"], database=os.getenv("LAWDB_DATABASE", "lawdb-eu_db"),
        cursorclass=pymysql.cursors.SSDictCursor, charset="utf8mb4", autocommit=True,
        connect_timeout=15, read_timeout=180,
    ) as db:
        rows = stream(db, args.through, full=args.full)
        counts = write_snapshot(rows, args.output)
    print(json.dumps({"through": args.through.isoformat(), "total": sum(counts.values()), "sections": counts}))


if __name__ == "__main__":
    main()
