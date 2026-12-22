"""Build static monthly discovery data without publishing the private corpus.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere an der Aggregation von
`annual` für `Gesamt`, `Rechtsgebiet` und `Thema`, an `coverage` oder an den
Auswahl-/Zählregeln), MUSS die Methodik-Dokumentation im Modal „Wie werden
diese Daten ermittelt" in `public/jahre.js` entsprechend angepasst werden!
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
from .signals import detect
from .topics import keep_labels

WORD = re.compile(r"[^\W\d_]+", re.UNICODE)
COURTS = ("EuGH", "EuG")
PHRASE, TOPIC, SUBJECT = "Formulierung", "Thema", "Rechtsgebiet"


def quarter(day):
    return day.year * 4 + (day.month - 1) // 3


def texts(path):
    for batch in pq.ParquetFile(path).iter_batches(batch_size=32, columns=["id", "text"]):
        for row in batch.to_pylist():
            if row['text']:
                yield row['id'], row['text']


def candidates(path, ids):
    # Fixed, deterministic sample for vocabulary discovery only. Count on all texts.
    sample = set(sorted(ids, key=lambda i: blake2s(str(i).encode()).digest())[:1200])
    counts = Counter()
    for i, text in sorted((i,t[:30000]) for i,t in texts(path) if i in sample):
        seen = set()
        for sentence in re.split(r'[.!?;:\n\d]+', text[:30000]):
            tokens = [word.casefold() for word in WORD.findall(sentence)]
            for n in (3, 4, 5, 6, 7, 8):
                for j in range(len(tokens)-n+1):
                    if (len(tokens[j]) >= 5 or tokens[j] in ("nach", "im", "in", "aus", "unter")) and len(tokens[j+n-1]) >= 5:
                        seen.add(' '.join(tokens[j:j+n]))
        counts.update(sorted(seen))
        if len(counts)>900000:
            counts = Counter(dict(counts.most_common(250000)))
    chosen = []
    for phrase, count in counts.most_common(5000):
        if count < 3 or len(chosen) >= 160:
            break
        if not any(phrase in p or p in phrase for p in chosen):
            chosen.append(phrase)
    return set(chosen)


def occurrences(text, prefixes):
    for sentence in re.finditer(r'[^.!?;:\n\d]+', text):
        # Match the original text first. Case-folding ß to ss changes character offsets.
        words = list(WORD.finditer(sentence[0]))
        tokens = [word[0].casefold() for word in words]
        for j, token in enumerate(tokens):
            for n, phrases in prefixes.get(token, {}).items():
                if j+n <= len(words):
                    phrase = ' '.join(tokens[j:j+n])
                    if phrase in phrases:
                        yield phrase, sentence.start()+words[j].start()


def topic_position(text, label):
    # Search in the original so evidence snippets retain both spelling and position.
    terms = [re.escape(w.casefold()).replace("ss", "(?:ss|ß)") for w in WORD.findall(label)
             if len(w.casefold()) > 4]
    match = re.search('|'.join(terms), text, re.I) if terms else None
    return match.start() if match else 0


def analyze(path, topics, asof):
    with duckdb.connect(config={'memory_limit': '512MB', 'threads': 2}) as db:
        rows = db.execute("""SELECT id, court, date, ecli, case_number, subjects, url,
            section, coalesce(length(text), 0) > 0 FROM read_parquet(?) ORDER BY date,id""", [str(path)]).fetchall()
    if not rows or rows[-1][2] > asof.isoformat():
        raise ValueError("Leeres Korpus oder Datum nach Stichtag")
    first = int(rows[0][2][:4])*4
    labels = [f"{i//4} Q{i%4+1}" for i in range(first, quarter(asof)+1)]
    length = len(labels)
    complete = quarter(asof + timedelta(days=1)) - first
    if complete < 1:
        raise ValueError("Kein vollständiges Quartal")
    documents = {}
    points = []
    text_ids = []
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
        if available:
            text_ids.append(i)
        documents[i] = dict(date=day, ecli=ecli, case_number=number, url=url,
                            court=court, section=section, q=q)
        if subjects:
            classified[court,q] += 1
        for subject in {'', *subjects}:
            slot = coverage[court, subject][q]
            slot[0] += 1
            slot[1] += available
            groups[court,subject].add(i)
    keywords = candidates(path, text_ids)
    prefixes = defaultdict(lambda: defaultdict(set))
    for phrase in keywords:
        words = phrase.split()
        prefixes[words[0]][len(words)].add(phrase)
    hits = defaultdict(set)
    for i, text in texts(path):
        for phrase, _ in occurrences(text, prefixes):
            hits[PHRASE, phrase].add(i)
        for label in keep_labels(topics["topics"].get(str(i)) or []):
            hits[TOPIC, label].add(i)
    series, members = [], {}

    def add(court, subject, kind, label, ids):
        if not ids:
            return
        key = blake2s(json.dumps([court,subject,kind,label]).encode(),digest_size=10).hexdigest()
        counts = Counter(documents[i]['q'] for i in ids)
        quarters = [[n, classified[court,j] if kind == SUBJECT else avail, counts[j]]
                    for j,(n,avail) in enumerate(coverage[court,subject])]
        series.append(dict(key=key, court=court, subject=subject, type=kind,
                           label=label, quarters=quarters))
        members[key] = sorted(ids, key=lambda i: (documents[i]['date'],i))

    for (court, subject), ids in sorted(groups.items()):
        if subject:
            add(court,'',SUBJECT,subject,ids)
        if subject and len(ids)<150:
            continue
        for kind, limit in [(TOPIC, 8), (PHRASE, 12)]:
            ranked = [(label, ids & values) for (t,label),values in hits.items() if t==kind]
            ranked.sort(key=lambda pair: (-len(pair[1]),pair[0]))
            for label, subset in ranked[:limit if subject else None]:
                if len(subset)>=5:
                    add(court,subject,kind,label,subset)
    signals = detect([dict(key=s['key'], quarters=s['quarters'][:complete]) for s in series])
    requests = defaultdict(list)
    for s in series:
        ids = members[s['key']]
        s['signals'] = signals[s['key']]
        def examples(target, selected):
            target['examples'] = []
            for i in dict.fromkeys(selected):
                example = {k:v for k,v in documents[i].items() if k not in ('court','q')}
                example['snippet'] = ''
                target['examples'].append(example)
                requests[i].append((example,s['type'],s['label']))
        examples(s,ids[:2]+ids[-3:])
        for signal in s['signals']:
            before = [i for i in ids if signal['start']<=documents[i]['q']<signal['index']]
            after = [i for i in ids if signal['index']<=documents[i]['q']<signal['end']]
            examples(signal,before[-3:]+after[:3])
    for i,text in texts(path):
        if i not in requests:
            continue
        positions = {}
        for phrase, pos in occurrences(text,prefixes):
            positions.setdefault(phrase,pos)
        for example, kind, label in requests[i]:
            pos = positions.get(label,0)
            if kind==TOPIC:
                pos = topic_position(text, label)
            start = max(0,pos-110)
            example['snippet'] = ('…' if start else '') + ' '.join(text[start:start+300].split()) + ('…' if start+300<len(text) else '')
    return dict(asof=asof.isoformat(), start=first//4, quarters=labels, series=series, annual=annual,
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
    args = parser.parse_args()
    result = analyze(args.source,json.loads(args.topics.read_text()),args.asof)
    if not result['series'] or any(not sum(q[1] for q in values) for values in result['coverage'].values()):
        raise ValueError('Unvollständiger Datenbestand')
    publish(result,args.destination)
    print(len(result['series']), 'Zeitreihen',sum(len(s['signals']) for s in result['series']), 'Signale')
