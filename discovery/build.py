"""Build static monthly discovery data without publishing the private corpus.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere an der Aggregation von
`annual` für `Gesamt`, `Rechtsgebiet` und `Thema`, an `coverage`,
`test_families()`, `WORD` oder den Auswahl-/Zählregeln), MUSS die
Methodik-Dokumentation in den Modalen „Wie werden diese Daten ermittelt" in
`public/jahre.js` und `public/discovery.js` (`breaksMethod()` für
„Wendepunkte im Zeitverlauf") entsprechend angepasst werden!
"""
from collections import Counter, defaultdict
from datetime import date, timedelta
from hashlib import blake2s
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import gzip
import json
import re

import duckdb
import pyarrow.parquet as pq
from .phrases import candidates, occurrences
from .signals import detect
from .topics import keep_labels

WORD = re.compile(r"[^\W\d_]+", re.UNICODE)
COURTS = ("EuGH", "EuG")
PHRASE, TOPIC, SUBJECT = "Formulierung", "Thema", "Rechtsgebiet"


def quarter(day):
    return day.year * 4 + (day.month - 1) // 3


def texts(path, column="text"):
    for batch in pq.ParquetFile(path).iter_batches(batch_size=32, columns=["id", column]):
        for row in batch.to_pylist():
            if row[column]:
                yield row["id"], row[column]


def vocabulary(path, documents, asof, columns, previous):
    """Keep catalogs independent across courts, scopes and method versions.

    The downloadable snapshot embeds its exact catalog. A replay must not
    silently import later additions from the publication directory.
    """
    source = pq.ParquetFile(path)
    if "phrase_catalog" in source.schema.names:
        catalog = dict(version=2, fullText=columns["all"] == "full_text")
        for row in source.read(columns=["court", "phrase_catalog"]).to_pylist():
            if row["phrase_catalog"]:
                values = json.loads(row["phrase_catalog"])
                if values.pop("version") != 2 or row["court"] in catalog:
                    raise ValueError("Ungültiger Formulierungskatalog")
                if values.pop("asof", asof.isoformat()) != asof.isoformat():
                    raise ValueError("Stichtag weicht vom eingebetteten Formulierungskatalog ab")
                catalog[row["court"]] = values
        for court in COURTS:
            if court not in catalog:
                if any(d["court"] == court for d in documents.values()):
                    raise ValueError(f"Fehlender Formulierungskatalog für {court}")
                catalog[court] = dict(reasons={}, all={})
        return catalog

    catalog = dict(version=2, fullText=columns["all"] == "full_text")
    if previous.get("version") != 2 or previous.get("fullText") != catalog["fullText"]:
        previous = {}
    for scope, column in columns.items():
        eligible = {i: d for i, d in documents.items()
                    if scope == "all" or d["section"] == "reasons"}
        chosen = candidates(path, eligible, asof, column)
        for court in COURTS:
            # Retained phrases remain searchable but are excluded from tests
            # until they qualify again via the general or curated ranking.
            for phrase in previous.get(court, {}).get(scope, {}):
                chosen[court].setdefault(phrase, "retained")
            catalog.setdefault(court, {})[scope] = chosen[court]
    return catalog


def test_families(series, complete):
    """Never let another court or a second text scope alter a phrase's q."""
    families = defaultdict(list)
    result = {}
    for row in series:
        key = row["key"]
        result[key] = []
        if row.get("selection") in {"recent", "historic", "retained"}:
            continue
        family = (row["court"], row.get("scope", "other"))
        families[family].append(dict(key=key, quarters=row["quarters"][:complete]))
    for entries in families.values():
        result.update(detect(entries))
    return result


def topic_position(text, label):
    # Search in the original so evidence snippets retain both spelling and position.
    terms = [re.escape(w.casefold()).replace("ss", "(?:ss|ß)") for w in WORD.findall(label)
             if len(w.casefold()) > 4]
    match = re.search('|'.join(terms), text, re.I) if terms else None
    return match.start() if match else 0


def analyze(path, topics, asof, previous=None):
    # Pre-v2 snapshots support replay on the original extracts. Never label
    # those extracts full texts. The monthly job always provides both columns.
    rich = {"full_text", "reasons_text"} <= set(pq.ParquetFile(path).schema.names)
    columns = dict(reasons="reasons_text", all="full_text") if rich else dict(reasons="text", all="text")
    with duckdb.connect(config={'memory_limit': '512MB', 'threads': 2}) as db:
        rows = db.execute("""SELECT id, court, date, ecli, case_number, subjects, url,
            section, coalesce(length(text), 0) > 0 FROM read_parquet(?) ORDER BY date,id""", [str(path)]).fetchall()
    if not rows or rows[-1][2] > asof.isoformat():
        raise ValueError("Leeres Korpus oder Datum nach Stichtag")
    first = int(rows[0][2][:4])*4
    labels = [f"{i//4} Q{i%4+1}" for i in range(first, quarter(asof)+1)]
    complete = quarter(asof + timedelta(days=1)) - first
    if complete < 1:
        raise ValueError("Kein vollständiges Quartal")
    documents = {}
    points = []
    reason_ids = set()
    coverage = defaultdict(lambda: [[0,0] for _ in labels])
    groups = defaultdict(set)
    classified = Counter()
    years = asof.year - first//4 + 1
    annual = {c: {'Gesamt': [0]*years, SUBJECT: {}, TOPIC: {}} for c in COURTS}
    for court in COURTS:
        coverage[court, '']
    for i, court, day, ecli, number, subjects, url, section, available in rows:
        assigned = keep_labels(topics["topics"].get(str(i)) or [])
        year = int(day[:4]) - first//4
        annual[court]['Gesamt'][year] += 1
        for kind, values in ((SUBJECT, subjects), (TOPIC, assigned)):
            for value in dict.fromkeys(values):
                annual[court][kind].setdefault(value, [0]*years)[year] += 1
        xy = topics.get('points',{}).get(str(i))
        if xy:
            points.append([*xy, court, day, number or ecli, url, assigned[0] if assigned else 'Ohne Themenzuordnung', subjects])
        q = quarter(date.fromisoformat(day))-first
        if available and section == "reasons":
            reason_ids.add(i)
        documents[i] = dict(date=day, ecli=ecli, case_number=number, url=url,
                            court=court, section=section, q=q)
        if subjects:
            classified[court,q] += 1
        for subject in {'', *subjects}:
            slot = coverage[court, subject][q]
            slot[0] += 1
            slot[1] += available
            groups[court,subject].add(i)
    catalog = vocabulary(path, documents, asof, columns, previous or {})
    prefixes = defaultdict(lambda: defaultdict(lambda: defaultdict(set)))
    hits = defaultdict(lambda: defaultdict(set))
    for court in COURTS:
        for scope in columns:
            for phrase in catalog[court][scope]:
                words = phrase.split()
                prefixes[court, scope][words[0]][len(words)].add(phrase)

    # Accumulate document sets, never mention counts. Use the actual number
    # of usable texts in each scope (a filtered reasons section can be empty).
    usable = defaultdict(set)
    for scope, column in columns.items():
        for i, text in texts(path, column):
            if scope == "reasons" and i not in reason_ids:
                continue
            court = documents[i]["court"]
            usable[scope].add(i)
            for phrase, _ in occurrences(text, prefixes[court, scope]):
                hits[court, scope][phrase].add(i)
    for i, _ in texts(path):
        for label in keep_labels(topics["topics"].get(str(i)) or []):
            hits[documents[i]["court"], TOPIC][label].add(i)
    series, members = [], {}

    def add(court, subject, kind, label, ids, scope=None, denominator=None):
        if not ids:
            return
        identity = [court, subject, kind, label]
        if scope:
            identity.append(scope)
        key = blake2s(json.dumps(identity).encode(),digest_size=10).hexdigest()
        counts = Counter(documents[i]['q'] for i in ids)
        # Das Frontend erwartet je Quartal [alle Urteile, Bezugsgröße, Treffer].
        # Fehlende Gebietsdaten und fehlende Texte betreffen unterschiedliche Urteile.
        quarters = [[n, classified[court,j] if kind == SUBJECT else (denominator[j] if scope else avail), counts[j]]
                    for j,(n,avail) in enumerate(coverage[court,subject])]
        series.append(dict(key=key, court=court, subject=subject, type=kind,
                           label=label, quarters=quarters))
        if scope:
            series[-1].update(scope=scope, selection=catalog[court][scope][label])
        members[key] = sorted(ids, key=lambda i: (documents[i]['date'],i))

    for (court, subject), ids in sorted(groups.items()):
        if subject:
            add(court,'',SUBJECT,subject,ids)
        if subject and len(ids)<150:
            continue
        for group, limit in [(TOPIC, 8), ("reasons", 12), ("all", 12)]:
            ranked = [(label, ids & values) for label, values in hits[court, group].items()]
            ranked.sort(key=lambda pair: (-len(pair[1]), pair[0]))
            scope = None if group == TOPIC else group
            denominator = Counter(documents[i]["q"] for i in ids & usable[group]) if scope else None
            for label, subset in ranked[:limit if subject else None]:
                if len(subset) >= 5:
                    add(court, subject, PHRASE if scope else TOPIC, label, subset, scope, denominator)
    signals = test_families(series, complete)
    requests = defaultdict(lambda: defaultdict(list))
    for s in series:
        ids = members[s['key']]
        s['signals'] = signals[s['key']]
        def examples(target, selected):
            target['examples'] = []
            for i in dict.fromkeys(selected):
                example = {k:v for k,v in documents[i].items() if k not in ('court','q')}
                example['snippet'] = ''
                target['examples'].append(example)
                requests[s.get('scope')][i].append((example,s['type'],s['label']))
        examples(s,ids[:2]+ids[-3:])
        for signal in s['signals']:
            before = [i for i in ids if signal['start']<=documents[i]['q']<signal['index']]
            after = [i for i in ids if signal['index']<=documents[i]['q']<signal['end']]
            examples(signal,before[-3:]+after[:3])
    # Evidence must come from the same column as the hit, especially when
    # a party quotes the same wording before the court's assessment.
    for scope, needed in requests.items():
        for i, text in texts(path, columns.get(scope, "text")):
            if i not in needed:
                continue
            positions = {}
            if scope:
                for phrase, pos in occurrences(text, prefixes[documents[i]["court"], scope]):
                    positions.setdefault(phrase, pos)
            for example, kind, label in needed[i]:
                pos = positions[label] if scope else (topic_position(text, label) if kind == TOPIC else 0)
                start = max(0, pos-110)
                example["snippet"] = ("…" if start else "") + " ".join(text[start:start+300].split()) + ("…" if start+300<len(text) else "")
    return dict(phraseCatalog=catalog, asof=asof.isoformat(), start=first//4, quarters=labels, series=series, annual=annual,
                model=topics['model'], map=points, coverage={c:coverage[c,''] for c in COURTS},
                sections=dict(Counter(d['section'] for d in documents.values())))


LEGACY_FILE = re.compile(r"archive\.json|(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])\.json(?:\.gz)?")


def publish(data, folder):
    folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=folder) as staging:
        report = Path(staging) / 'latest.json'
        compressed = report.with_suffix('.json.gz')
        with report.open('w', encoding='utf8') as f:
            json.dump(data, f, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
        compressed.write_bytes(gzip.compress(report.read_bytes(), compresslevel=6, mtime=0))
        report.chmod(0o644)
        compressed.chmod(0o644)
        compressed.replace(folder / compressed.name)
        report.replace(folder / report.name)
    # Only retire legacy reports once both new public files are in place.
    for path in folder.iterdir():
        if LEGACY_FILE.fullmatch(path.name) and not path.is_symlink() and path.is_file():
            path.unlink(missing_ok=True)


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('topics',type=Path)
    parser.add_argument('destination',type=Path)
    parser.add_argument('asof',type=date.fromisoformat)
    parser.add_argument("--download", type=Path, help="Korpus mit reproduzierbarem Katalog")
    args = parser.parse_args()
    latest = args.destination / "latest.json"
    previous = {}
    if latest.exists():
        last = json.loads(latest.read_text())
        if last["asof"] <= args.asof.isoformat():
            previous = last.get("phraseCatalog", {})
        del last
    result = analyze(args.source,json.loads(args.topics.read_text()),args.asof,previous)
    if not result['series'] or any(not sum(q[1] for q in values) for values in result['coverage'].values()):
        raise ValueError('Unvollständiger Datenbestand')
    if args.download:
        from .phrase_source import with_catalog
        with_catalog(args.source, args.download, result["phraseCatalog"], asof=args.asof)
    publish(result,args.destination)
    print(len(result['series']), 'Zeitreihen',sum(len(s['signals']) for s in result['series']), 'Signale')
