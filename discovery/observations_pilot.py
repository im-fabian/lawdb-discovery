"""Private, reproducible German EuGH observations pilot; never publishes data."""
import argparse
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from hashlib import sha256
from html import escape
import json
import os
from pathlib import Path
from zoneinfo import ZoneInfo

CONTROLS = {'ECLI:EU:C:2024:370', 'ECLI:EU:C:1970:114'}
JUDGMENTS = ('ARRET','ARRET_DR','ARRET_NP','ARRET_EXT','JUDG','JUDGMENT')


def choose(rows, size):
    groups = defaultdict(list)
    for row in rows:
        groups[int(str(row['date'])[:4]) // 10 * 10].append(row)
    if not len(groups) <= size <= len(rows):
        raise ValueError('Stichprobengröße passt nicht zum Bestand')
    quotas = {k: size * len(v) / len(rows) for k, v in groups.items()}
    counts = {k: max(1, int(q)) for k, q in quotas.items()}
    while sum(counts.values()) != size:
        step = 1 if sum(counts.values()) < size else -1
        candidates = [k for k in groups if 1 <= counts[k]+step <= len(groups[k])]
        key = max(candidates, key=lambda k: (step*(quotas[k]-counts[k]), k))
        counts[key] += step
    selected = []
    for decade, members in sorted(groups.items()):
        controls = sum(r.get('ecli') in CONTROLS for r in members)
        if controls > counts[decade]:
            raise ValueError('Zu wenige Plätze für Kontrollfälle')
        members.sort(key=lambda r: (r.get('ecli') not in CONTROLS, sha256(str(r['id']).encode()).digest()))
        selected.extend(members[:counts[decade]])
    return sorted(selected, key=lambda r: (str(r['date']), r['id']))


def eligible(row):
    if not row['length']:
        return 'missing'
    if row['prefix'].strip().casefold() in {'urteil','auszug','tenor'} or row['prefix'].startswith('Der vollständige Wortlaut eines für die'):
        return 'reference'
    if row['length'] >= 100 and row['spaces'] * 100 < row['length']:
        return 'dense'
    return None


def fetch(size, through):
    import pymysql
    from .config import load_env
    load_env()
    if not os.getenv('LAWDB_PASSWORD'):
        raise ValueError('LAWDB_PASSWORD fehlt')
    with pymysql.connect(host=os.getenv('LAWDB_HOST','mysql_db'), user=os.getenv('LAWDB_USER','lawdb_discovery_ro'), password=os.environ['LAWDB_PASSWORD'], database=os.getenv('LAWDB_DATABASE','lawdb-eu_db'), charset='utf8mb4', cursorclass=pymysql.cursors.DictCursor, autocommit=True, connect_timeout=15, read_timeout=180) as db:
        with db.cursor() as cur:
            cur.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
            cur.execute('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY')
            cur.execute("""SELECT d.id,d.ecli,d.celex,d.decision_date AS `date`,d.procedure_type AS `procedure`,
                COALESCE(CHAR_LENGTH(t.content_plain),0) AS `length`,
                COALESCE(CHAR_LENGTH(t.content_plain)-CHAR_LENGTH(REPLACE(t.content_plain,' ','')),0) AS `spaces`,
                COALESCE(LEFT(t.content_plain,100),'') AS `prefix`
                FROM court_decisions d JOIN courts g ON g.id=d.court_id
                LEFT JOIN decision_expressions x ON x.decision_id=d.id AND x.language='de' AND x.variant='full_text'
                LEFT JOIN document_contents t ON t.contentable_id=x.id AND t.contentable_type=%s
                WHERE g.slug='eugh' AND d.decision_type IN %s AND d.decision_date<=%s""", (r'App\Models\DecisionExpression', JUDGMENTS, through))
            rows = cur.fetchall()
            seen = set()
            for row in rows:
                key = row['ecli'] or row['id']
                if key in seen:
                    raise ValueError(f'Doppeltes Urteil: {key}')
                seen.add(key)
            exclusions = Counter(eligible(r) for r in rows)
            selected = choose([r for r in rows if eligible(r) is None], size)
            ids = tuple(r['id'] for r in selected)
            cur.execute("SHOW COLUMNS FROM court_cases")
            columns = {r['Field'] for r in cur.fetchall()}
            country = 'c.referring_country_code' if 'referring_country_code' in columns else 'NULL'
            cur.execute(f"""SELECT p.decision_id,c.id AS `case_id`,c.primary_case_number,c.subject_matter_codes,c.subject_matter_labels,{country} AS `country`
                FROM court_case_decision p JOIN court_cases c ON c.id=p.case_id
                WHERE p.decision_id IN %s ORDER BY p.decision_id,p.sort_order,p.case_id""", (ids,))
            metadata = defaultdict(list)
            for r in cur.fetchall():
                metadata[r['decision_id']].append(r)
            cur.execute("""SELECT x.decision_id,t.content_plain AS `raw_text`,t.text_origin
                FROM decision_expressions x JOIN document_contents t ON t.contentable_id=x.id AND t.contentable_type=%s
                WHERE x.language='de' AND x.variant='full_text' AND x.decision_id IN %s""", (r'App\Models\DecisionExpression', ids))
            texts = {r['decision_id']: r for r in cur.fetchall()}
            documents = []
            for r in selected:
                subjects, cases = {}, metadata[r['id']]
                for c in cases:
                    codes = json.loads(c['subject_matter_codes'] or 'null') or []
                    labels = json.loads(c['subject_matter_labels'] or 'null') or {}
                    for code in codes:
                        subjects[code] = (labels.get(code) or {}).get('de') or code
                documents.append(dict(id=r['id'],ecli=r['ecli'],celex=r['celex'],date=str(r['date']),procedure=r['procedure'],case_number=', '.join(dict.fromkeys(c['primary_case_number'] for c in cases if c['primary_case_number'])),codes=list(subjects),subjects=list(subjects.values()),referring_countries=sorted({c['country'] for c in cases if c['country']}),cases=cases,raw_text=texts[r['id']]['raw_text'],text_origin=texts[r['id']]['text_origin']))
            db.rollback()
    return dict(selection=dict(size=size,through=str(through),court='EuGH',language='de',unit='Urteil; gemeinsame Urteile zählen einmal',method='Proportional nach Jahrzehnt, mindestens eines je Jahrzehnt; SHA-256 der ID; zwei Kontrollfälle bevorzugt innerhalb ihrer Jahrzehnte',controls=sorted(CONTROLS),controls_present=sorted(r['ecli'] for r in selected if r.get('ecli') in CONTROLS),eligible=exclusions.pop(None,0),excluded=dict(exclusions),country_column_available='referring_country_code' in columns),documents=documents)


def analyze(data):
    from .observations import extract
    for d in data['documents']:
        d['result'] = extract(d['raw_text'])
    docs = data['documents']
    data['summary'] = dict(judgments=len(docs),with_actors=sum(bool(d['result']['actors']) for d in docs),without_detected_actors=sum(not d['result']['actors'] for d in docs),with_warnings=sum(bool(d['result']['warnings']) for d in docs),decades=dict(Counter(str(d['date'])[:3]+'0' for d in docs)),actors=dict(Counter(a['label'] for d in docs for a in d['result']['actors'])))
    return data


def report(data):
    cards = []
    labels = sorted({a['label'] for d in data['documents'] for a in d['result']['actors']})
    for d in data['documents']:
        r = d['result']
        evidence = ''.join('<li><b>'+escape(a['label'])+'</b> ('+escape(a['kind'])+')'+''.join('<blockquote>'+escape(e['text'])+'</blockquote><small>'+escape(e['rule'])+f" · Zeichen {e['start']}–{e['end']}</small>" for e in a['evidence'])+'</li>' for a in r['actors'])
        title = f"{d['date']} · {d['case_number']} · {d['ecli'] or d['id']}"
        warnings = '<p>'+escape('; '.join(r['warnings']))+'</p>' if r['warnings'] else ''
        cards.append('<article data-year="'+escape(str(d['date'])[:4])+'" data-actors="'+escape(json.dumps([a['label'] for a in r['actors']],ensure_ascii=False),quote=True)+'" data-warning="'+str(bool(r['warnings'])).lower()+'"><h2>'+escape(title)+'</h2><p>'+escape(', '.join(d['subjects']))+' · Vorlagestaat: '+escape(', '.join(d['referring_countries']) or 'unbekannt')+'</p>'+warnings+('<ul>'+evidence+'</ul>' if evidence else '<p>Kein Beteiligungsnachweis erkannt.</p>')+'<details><summary>Vollständiger Originaltext</summary><pre>'+escape(d['raw_text'])+'</pre></details></article>')
    options = ''.join('<option>'+escape(label)+'</option>' for label in labels)
    return '''<!doctype html><html lang="de"><meta charset="utf-8"><title>Erklärungen – privater Pilot</title><style>body{max-width:1100px;margin:2em auto;padding:1em;font:16px system-ui;color:#182923}article{border-top:1px solid #aaa;padding:1em 0}h2{font-size:1.1em}pre{white-space:pre-wrap;line-height:1.5}blockquote{white-space:pre-wrap;background:#eef4f0;padding:1em}label{display:inline-block;margin:.5em}small{color:#555}</style><h1>Erklärungen: privater Pilot</h1><p>Vorläufige automatische Erkennung in deutschen EuGH-Urteilen. Ein gemeinsames Urteil zählt einmal. Kein Treffer bedeutet nicht, dass sich niemand beteiligt hat. Die Stichprobe dient der Prüfung, nicht repräsentativen Beteiligungsquoten. Zeichenpositionen beziehen sich auf den bereinigten Text in sample.json.</p><details><summary>Auswahl und Abdeckung</summary><pre>'''+escape(json.dumps({'selection':data['selection'],'summary':data['summary']},ensure_ascii=False,indent=2))+'''</pre></details><label>Akteur <select id="actor"><option value="">Alle</option>'''+options+'''</select></label><label>Von Jahr <input id="from" type="number" min="1950" max="2100"></label><label>Bis Jahr <input id="to" type="number" min="1950" max="2100"></label><label>Nachweise <select id="state"><option value="">Alle</option><option value="yes">Mit Nachweis</option><option value="no">Ohne erkannten Nachweis</option><option value="warning">Mit Prüfhinweis</option></select></label><p id="count"></p>'''+''.join(cards)+'''<script>function filter(){let n=0;for(const c of document.querySelectorAll('article')){const a=JSON.parse(c.dataset.actors),y=+c.dataset.year,s=document.querySelector('#state').value,selected=document.querySelector('#actor').value,lo=+document.querySelector('#from').value,hi=+document.querySelector('#to').value;c.hidden=!!((selected&&!a.includes(selected))||(lo&&y<lo)||(hi&&y>hi)||(s==='yes'&&!a.length)||(s==='no'&&a.length)||(s==='warning'&&c.dataset.warning!=='true'));if(!c.hidden)n++}document.querySelector('#count').textContent=n+' Urteile angezeigt'}document.querySelectorAll('input,select').forEach(x=>x.addEventListener('input',filter));filter()</script></html>'''


def write(data, output):
    output = output.resolve()
    if 'public' in output.parts:
        raise ValueError('Pilot darf nicht im öffentlichen Verzeichnis liegen')
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    output.chmod(0o700)
    public = dict(data, documents=[{**{k:v for k,v in d.items() if k!='raw_text'}, 'result':{k:v for k,v in d['result'].items() if k!='cleaned_text'}} for d in data['documents']])
    for name, content in [('sample.json',json.dumps(data,ensure_ascii=False,default=str)),('results.json',json.dumps(public,ensure_ascii=False,default=str)),('review.html',report(data))]:
        p = output/name
        p.write_text(content,encoding='utf-8')
        p.chmod(0o600)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output',type=Path,required=True)
    p.add_argument('--input',type=Path)
    p.add_argument('--size',type=int,default=300)
    p.add_argument('--through',type=date.fromisoformat,default=datetime.now(ZoneInfo('Europe/Berlin')).date()-timedelta(days=1))
    args = p.parse_args()
    if 'public' in args.output.resolve().parts:
        p.error('Nur private Ausgabe erlaubt')
    data = json.loads(args.input.read_text()) if args.input else fetch(args.size,args.through)
    analyze(data)
    write(data,args.output)
    print(json.dumps(data['summary'],ensure_ascii=False))


if __name__ == '__main__':
    main()
