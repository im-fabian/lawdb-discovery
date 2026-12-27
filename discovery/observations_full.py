"""Überführt den gesamten Urteilsbestand in einen statischen, beleggebundenen Beteiligungsindex.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere `QUARANTINE`, `ACCESSION`,
Qualitätsprüfungen in `quality()`, SQL-Auswahlfilter aus `discovery/export.py`
oder das Index-Schema), MUSS die Methodik-Dokumentation im Modal
„Wie werden diese Daten ermittelt" in `public/beteiligung.js` entsprechend
angepasst werden!

Aufgabe dieses Skripts:
    1. Lädt per konsistentem Read-Only-Snapshot alle deutschen Urteile von EuGH
       und EuG bis zum Stichtag `--through` (Filter: `discovery/export.py`).
    2. Prüft jedes Urteil vor der Textanalyse auf fehlende Texte, Platzhalter,
       unleserliche OCR-/Kompakttexte und bekannte Quellkonflikte (`quality()`).
    3. Extrahiert für alle `analysed`-Urteile die Beteiligungen über
       `discovery/observations.py:extract()` und verifiziert jede Belegposition.
    4. Schreibt den öffentlichen Index `observations.json` sowie unveränderliche
       Einzelbeleg-Dateien unter `observations/<version>/<id>.json` (ohne
       Volltexte zu veröffentlichen).
"""
import argparse
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
from urllib.parse import quote
from zoneinfo import ZoneInfo
from .observations import extract, VERSION, COUNTRIES, PATTERNS
from .export import FILTER, JUDGMENTS, TEXTS

# Manuell gesperrte Einzelfälle mit bekanntem Quellenproblem.
# Die Prüfung erfolgt über die SHA-256-Prüfsumme des Rohtexts, damit ein
# später korrigierter Quelltext automatisch wieder analysiert wird.
QUARANTINE = {
 'ECLI:EU:C:1984:331': ('d549b860b2be4082ca89b4b5f967d79cccd4e40ff066eb6d7a6787693053e8cf', 'Angehängter Generalanwaltstext; Quellenprüfung offen'),
 'ECLI:EU:C:2007:648': ('6ca97a0a91291ff09d68f998f814b6d2e4aa2f26788ee0aafbdf7cb5c799ac99', 'Textdatum weicht von der Urteilsidentität ab; Quellenprüfung offen'),
}

# Beitrittsdaten zu den Europäischen Gemeinschaften bzw. der EU (ISO-Datum).
# Grundlage für den Filter „Mitgliedstaaten zum Urteilsdatum" im Frontend.
# Für GB wird zusätzlich das exklusive Austrittsdatum `2020-02-01` gesetzt.
ACCESSION = {**dict.fromkeys(['BE','DE','FR','IT','LU','NL'],'1952-07-23'), **dict.fromkeys(['DK','IE','GB'],'1973-01-01'), 'GR':'1981-01-01', **dict.fromkeys(['ES','PT'],'1986-01-01'), **dict.fromkeys(['AT','FI','SE'],'1995-01-01'), **dict.fromkeys(['CY','CZ','EE','HU','LV','LT','MT','PL','SK','SI'],'2004-05-01'), 'BG':'2007-01-01','RO':'2007-01-01','HR':'2013-07-01'}

def dump(path, data):
    """Schreibt JSON kompakt in UTF-8 (ohne NaN/Infinity) und legt Elternordner an."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf-8')

def quality(ecli, raw, decision_date=None):
    """Prüft vor der Extraktion, ob ein Urteilstext verlässlich auswertbar ist.

    Mögliche Statuswerte:
        - `source_conflict`: ECLI-Jahr weicht vom Entscheidungsjahr ab, Dokument
          liegt in `QUARANTINE`, oder abweichende ECLI in den ersten 1.200 Zeichen.
        - `missing`: Kein Text vorhanden oder nur Leerzeichen.
        - `reference`: Nur Platzhalter-/Verweistext ohne Urteilsinhalt.
        - `dense`: Text >= 100 Zeichen, aber weniger als 1 % Leerzeichen.
        - `analysed`: Text darf an `extract()` übergeben werden.
    """
    identity=re.fullmatch(r'ECLI:EU:[CTF]:(\d{4}):\d+',ecli or '')
    if identity and decision_date is not None and identity[1]!=str(decision_date)[:4]:
        return 'source_conflict',[f'ECLI-Jahr {identity[1]} weicht vom Entscheidungsjahr {str(decision_date)[:4]} ab; Identitätsprüfung offen']
    if not raw or not raw.strip(): return 'missing', []
    if raw.strip().casefold() in {'urteil','tenor','auszug'} or raw.startswith('Der vollständige Wortlaut eines für die'): return 'reference', []
    if len(raw)>=100 and raw.count(' ')*100<len(raw): return 'dense', []
    known=QUARANTINE.get(ecli)
    if known and sha256(raw.encode()).hexdigest()==known[0]: return 'source_conflict',[known[1]]
    # Eine explizit abweichende ECLI in der Dokumentüberschrift ist aussagekräftiger
    # als Datumsangaben in Zusammenfassungen, Inhaltsverzeichnissen oder Zitaten.
    heading=re.search(r'(?im)^\s*ECLI:\s*(EU:[CTF]:\d{4}:\d+)\s*$',raw[:1200])
    if heading and ecli and 'ECLI:'+heading[1]!=ecli:
        return 'source_conflict',['ECLI in der Dokumentüberschrift weicht von den Metadaten ab']
    return 'analysed', []

def choose_holdout(rows, exclude, size=120):
    # Die Prüfstichprobe ist vom veröffentlichten Bestand unabhängig. Bereits
    # geprüfte IDs entfallen nur hier. Die ersten drei Ziffern des ISO-Datums
    # gruppieren z. B. 2010 bis 2019 im selben Jahrzehnt.
    groups=defaultdict(list)
    for r in rows:
        if r['id'] not in exclude: groups[r['court'],r['date'][:3]].append(r)
    total=sum(map(len,groups.values()))
    if not total:return set()
    size=min(size,total)
    # Zunächst proportional verteilen, mit mindestens einem Platz je Gruppe.
    # Rundungsreste oder Überhänge durch einzelne Schritte zur Sollgröße ausgleichen.
    # Bei sehr kleiner Stichprobe können dadurch ganze Gruppen entfallen.
    counts={k:min(len(v),max(1,int(size*len(v)/total))) for k,v in groups.items()}
    while sum(counts.values())!=size:
        step=1 if sum(counts.values())<size else -1
        options=[k for k in groups if 0<=counts[k]+step<=len(groups[k])]
        k=max(options,key=lambda k:(step*(size*len(groups[k])/total-counts[k]),k))
        counts[k]+=step
    # Der feste Präfix macht die Auswahl bei gleichem Bestand reproduzierbar,
    # auch wenn die Datenbank die Urteile in anderer Reihenfolge liefert.
    return {r['id'] for k,v in groups.items() for r in sorted(v,key=lambda r:sha256(('holdout-v1:'+str(r['id'])).encode()).digest())[:counts[k]]}

def build(rows, metadata, output, through, holdout_ids=()):
    output=Path(output)
    if 'public' in output.resolve().parts: raise ValueError('Arbeitsverzeichnis muss privat sein')
    output.mkdir(parents=True,exist_ok=True,mode=0o700)
    version=datetime.now(ZoneInfo('UTC')).strftime('%Y%m%dT%H%M%S')+'-'+os.urandom(4).hex()
    actors={ident:dict(id=ident,label=label,kind=kind,country_code=country) for ident,label,kind,country,_ in PATTERNS}; subjects={}; documents=[]; heldout=[]; top_all=[]; top_eu=[]; seen=set(); coverage=defaultdict(Counter)
    for row in rows:
        key=row['ecli'] or row['id']
        if key in seen: raise ValueError(f'Doppeltes Urteil: {key}')
        seen.add(key)
        raw=row.get('content_plain') or ''
        status,issues=quality(row['ecli'],raw,row['decision_date'])
        # Auch verworfene Quellen bleiben für die Abdeckung im Index. Der Status
        # unterscheidet sie von geprüften Urteilen ohne nachweisbare Beteiligung.
        result=extract(raw) if status=='analysed' else dict(actors=[],warnings=[],blocks=[])
        for actor in result['actors']:
            for evidence in actor['evidence']:
                # Die Positionen beziehen sich auf den bereinigten Text. Am Rohtext
                # würden etwa entfernte HTML-Tags die Ausschnitte verschieben.
                if result['cleaned_text'][evidence['start']:evidence['end']]!=evidence['text']:
                    raise ValueError(f'Ungültige Belegposition: {key}')
        for actor in result['actors']:
            actors[actor['id']]={k:actor[k] for k in ['id','label','kind','country_code']}
        # Ein gemeinsames Urteil kann mehrere Aktenzeichen, Rechtsgebiete und
        # Vorlagestaaten haben. Die erste Nennung legt die Anzeigereihenfolge fest.
        cases=metadata.get(row['id'],[]); codes=[]; numbers=[]; countries=[]
        for c in cases:
            if c.get('number') and c['number'] not in numbers:numbers.append(c['number'])
            if c.get('country') and c['country'] not in countries:countries.append(c['country'])
            names=json.loads(c.get('labels') or 'null') or {}
            for code in json.loads(c.get('codes') or 'null') or []:
                if code not in codes:codes.append(code)
                subjects[code]=(names.get(code) or {}).get('de') or subjects.get(code) or code
        detail=f'observations/{version}/{row["id"]}.json'
        doc=dict(id=row['id'],ecli=row['ecli'] or '',date=str(row['decision_date']),court='EuGH' if row['slug']=='eugh' else 'EuG',case_number=', '.join(numbers),subjects=codes,referring_countries=countries,actors=[a['id'] for a in result['actors']],status=status,warnings=result['warnings'],source_issues=issues,detail=detail,url='https://lawdb.eu/de_EU/rechtsprechung/'+quote(row['ecli'] or row.get('celex') or '',safe=':'))
        documents.append(doc)
        coverage[doc['court']]['total']+=1;coverage[doc['court']][status]+=1
        coverage[doc['court']]['with_actors']+=bool(doc['actors'])
        detail_data=dict(id=doc['id'],ecli=doc['ecli'],actors=result['actors'],warnings=result['warnings'],source_issues=issues,extractor=VERSION)
        # No raw corpus is public; only formal observation passages are retained.
        dump(output/detail,detail_data)
        if row['id'] in holdout_ids:
            heldout.append(dict(doc,raw_text=raw,result=result))
        governments=[a for a in result['actors'] if a['kind']=='government']
        # Für die private Kontrolle zwei Ranglisten parallel führen. Der Ausschluss
        # von Drittstaaten kann die Reihenfolge ändern, daher reicht es nicht, die
        # ersten 20 der Gesamtliste nachträglich zu filtern.
        if governments:
            source=dict(doc,raw_text=raw,result=result)
            n_eu=sum(ACCESSION.get(a['country_code'],'9999')<=doc['date'] and (a['country_code']!='GB' or doc['date']<'2020-02-01') for a in governments)
            for ranking,n in [(top_all,len(governments)),(top_eu,n_eu)]:
                ranking.append((n,doc['id'],source))
                ranking.sort(key=lambda item:(-item[0],item[1]))
                del ranking[20:]
        if len(documents)%500==0:print(f'Erklärungen: {len(documents)} Urteile verarbeitet',flush=True)
    if not documents or not any(d['actors'] for d in documents):raise ValueError('Kein plausibler Beteiligungsbestand')
    for a in actors.values():
        a['eu_from']=ACCESSION.get(a['country_code']);a['eu_to']='2020-02-01' if a['country_code']=='GB' else None
    index=dict(schema=1,version=version,asof=str(through),extractor=VERSION,actors=sorted(actors.values(),key=lambda a:a['id']),subjects=[dict(code=k,label=v) for k,v in sorted(subjects.items())],documents=sorted(documents,key=lambda d:(d['date'],d['id'])),coverage={c:dict(v) for c,v in coverage.items()},method=dict(unit='Ein Urteil; verbundene Rechtssachen im gemeinsamen Urteil zählen einmal',language='de',absence='Kein Treffer bedeutet keine nachgewiesene Nichtbeteiligung',membership='Mitgliedschaft in Europäischen Gemeinschaften/EU zum Urteilsdatum; Austrittsdatum exklusiv',subject_rate='Nachgewiesene Beteiligungen / analysierte Urteile im gewählten Rechtsgebiet und Zeitraum; keine Schätzung tatsächlicher Teilnahme',referral='Nur bekannte Vorlagestaaten; fehlende Herkunft bleibt unbekannt'))
    dump(output/'observations.json',index)
    # Beide Prüfdateien enthalten Rohtexte. publish darf deshalb niemals das
    # gesamte Arbeitsverzeichnis kopieren. Überschneidungen der Ranglisten
    # werden hier anhand der Entscheidungs-ID zusammengeführt.
    dump(output/'audit_top.json',dict(documents=list({item[1]:item[2] for item in top_all+top_eu}.values())))
    dump(output/'heldout.json',dict(method='Geschichtet nach Gericht/Jahrzehnt; SHA-256; ursprüngliche 300 ausgeschlossen',documents=heldout))
    return index

def fetch(output, through, exclude=()):
    import pymysql
    from .config import load_env
    load_env()
    with pymysql.connect(host=os.getenv('LAWDB_HOST','mysql_db'),user=os.getenv('LAWDB_USER','lawdb_discovery_ro'),password=os.environ['LAWDB_PASSWORD'],database=os.getenv('LAWDB_DATABASE','lawdb-eu_db'),charset='utf8mb4',cursorclass=pymysql.cursors.SSDictCursor,autocommit=True,connect_timeout=15,read_timeout=300) as db:
        with db.cursor() as cur:
            cur.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');cur.execute('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY')
            cur.execute('SELECT d.id,d.decision_date,g.slug FROM court_decisions d JOIN courts g ON g.id=d.court_id'+FILTER,(JUDGMENTS,through))
            population=[dict(id=r['id'],date=str(r['decision_date']),court=r['slug']) for r in cur]
            holdout=choose_holdout(population,set(exclude))
            cur.execute('SELECT p.decision_id,c.primary_case_number AS number,c.subject_matter_codes AS codes,c.subject_matter_labels AS labels,c.referring_country_code AS country FROM courts g JOIN court_decisions d ON d.court_id=g.id JOIN court_case_decision p ON p.decision_id=d.id JOIN court_cases c ON c.id=p.case_id'+FILTER+' ORDER BY d.id,p.sort_order,p.case_id',(JUDGMENTS,through))
            meta=defaultdict(list)
            for r in cur:meta[r['decision_id']].append(r)
            # Erst jetzt die großen Volltexte mit dem ungepufferten Cursor lesen.
            # build verbraucht ihn im selben Snapshot wie die Verfahrensmetadaten.
            cur.execute(TEXTS,(r'App\Models\DecisionExpression',JUDGMENTS,through))
            result=build(cur,meta,output,through,holdout)
        db.rollback()
    return result

def validate(stage):
    stage=Path(stage);index=json.loads((stage/'observations.json').read_text())
    if index.get('schema')!=1 or not index.get('documents'):raise ValueError('Ungültiger Index')
    ids=set(); registry={a['id'] for a in index['actors']}
    for d in index['documents']:
        if d['id'] in ids or not set(d['actors'])<=registry:raise ValueError('Inkonsistente Akteure/Urteile')
        ids.add(d['id'])
        if d['detail']!=f'observations/{index["version"]}/{d["id"]}.json':raise ValueError('Unerwarteter Versionspfad')
        if d['status']!='analysed' and d['actors']:raise ValueError('Ungeprüfte Quelle mit Akteuren')
        # Auch bei --from-stage müssen die aufgelösten Pfade im privaten
        # Arbeitsverzeichnis liegen. Ein symbolischer Link könnte herausführen.
        p=(stage/d['detail']).resolve()
        if stage.resolve() not in p.parents:raise ValueError('Ungültiger Detailpfad')
        detail=json.loads(p.read_text())
        if detail['id']!=d['id'] or {a['id'] for a in detail['actors']}!=set(d['actors']):raise ValueError('Inkonsistenter Beleg')
    return index

def publish(stage, public):
    stage,public=Path(stage),Path(public)
    index=validate(stage)
    public.mkdir(parents=True,exist_ok=True)
    public.chmod(0o755)
    target=public/'observations'/index['version']
    if target.exists():raise ValueError('Version bereits vorhanden')
    target.parent.mkdir(exist_ok=True)
    target.parent.chmod(0o755)
    # Der Index ist der Einstiegspunkt für den Browser. Zuerst alle Belege
    # der neuen Version bereitstellen, dann erst den Index austauschen.
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        data=Path(tmp)/'data';shutil.copytree(stage/'observations'/index['version'],data)
        for p in data.rglob('*'):p.chmod(0o755 if p.is_dir() else 0o644)
        data.chmod(0o755);data.replace(target)
    with tempfile.NamedTemporaryFile(dir=public,delete=False) as f:
        temp=Path(f.name);f.write((stage/'observations.json').read_bytes())
    temp.chmod(0o644);temp.replace(public/'observations.json')
    # Previous immutable versions remain valid for open browser tabs.
    return index

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output',type=Path);p.add_argument('--from-stage',type=Path);p.add_argument('--publish',type=Path)
    p.add_argument('--exclude-sample',type=Path)
    p.add_argument('--through',type=date.fromisoformat,default=datetime.now(ZoneInfo('Europe/Berlin')).date()-timedelta(days=1))
    args=p.parse_args()
    stage=args.from_stage or args.output
    if stage is None:p.error('--output oder --from-stage fehlt')
    if args.from_stage:index=validate(stage)
    else:
        exclude=[]
        if args.exclude_sample:exclude=[d['id'] for d in json.loads(args.exclude_sample.read_text())['documents']]
        index=fetch(stage,args.through,exclude)
    if args.publish:publish(stage,args.publish)
    print(json.dumps(dict(version=index['version'],judgments=len(index['documents']),coverage=index['coverage']),ensure_ascii=False))

if __name__=='__main__':main()
