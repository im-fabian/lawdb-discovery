"""Publish structured, case-level Curia metadata without texts or topic models.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere SQL-Auswahlfilter,
Felder, Fallbacks oder Normalisierungsregeln), MUSS die Methodik-Dokumentation
im Modal „Wie werden diese Daten ermittelt" in `public/personen.js`
entsprechend angepasst werden!
"""
import argparse
from datetime import date, datetime, timedelta
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from zoneinfo import ZoneInfo
from .export import FILTER, JUDGMENTS
from .observations import COUNTRIES
from .clean import canonical_subjects

# Pro Merkmal gibt es ein eigenes Register. Ein Personencode kann in mehreren
# Rollen vorkommen, ohne dass die Auswertung diese Rollen zusammenzählt.
FIELDS = ('subjects', 'referring_countries', 'referring_courts', 'chambers', 'rapporteurs', 'advocates_general')
COUNTRY_NAMES = {code: label for code, label, _ in COUNTRIES}
# Ausgangspunkt ist die Entscheidung. LEFT JOIN erhält auch Urteile ohne
# verknüpftes Verfahren für die Abdeckungsstatistik. Verbundene Verfahren
# liefern mehrere Zeilen, die compile_report wieder zu einem Urteil bündelt.
QUERY = """
SELECT d.id,d.ecli,d.decision_date,g.slug,c.id AS case_id,
 c.subject_matter_codes,c.subject_matter_labels,c.referring_country_code,c.referring_court,
 c.formation_code,c.formation_labels,c.reporting_judge_code,c.reporting_judge_labels,
 c.advocate_general_code,c.advocate_general_labels,c.advocate_generals
FROM courts g JOIN court_decisions d ON d.court_id=g.id
LEFT JOIN court_case_decision p ON p.decision_id=d.id
LEFT JOIN court_cases c ON c.id=p.case_id
""" + FILTER + ' ORDER BY d.id,c.id'


# Je nach Datenquelle kommen die JSON-Felder bereits als Listen oder Objekte an.
# Ungültiges JSON muss den Export abbrechen, sonst sähe es wie eine Datenlücke aus.
def decoded(value, default):
    return json.loads(value) if isinstance(value, str) and value else value or default


def label(labels, fallback):
    names = decoded(labels, {})
    return names.get('de') or names.get('en') or next(iter(names.values()), fallback)


def compile_report(rows, people, asof):
    registry = {field: {} for field in FIELDS}
    documents, seen_ecli = {}, {}
    def register(field, key, name, **extra):
        key = str(key)
        previous = registry[field].get(key)
        # Eine spätere Zeile desselben Verfahrensverbunds kann nur den Code
        # liefern. In diesem Fall den zuvor gefundenen Klartext behalten.
        if previous and name in (key, key.split(':')[-1]):
            name = previous['label']
        registry[field][key] = dict(id=key, label=name, **extra)
        return key
    def person(field, code, labels):
        # Nur das Personenregister liefert Staatsangehörigkeiten. Bei fehlendem
        # Eintrag kann der Verfahrensdatensatz trotzdem den Namen liefern.
        record = people.get(code, {})
        nationalities = decoded(record.get('nationality_codes'), [])
        return register(field, code, label(record.get('labels') or labels, code),
                        nationality=', '.join(nationalities), nationalities=nationalities)
    for row in rows:
        ident = row['id']
        ecli = row.get('ecli')
        # Dieselbe ECLI darf sich durch den Join wiederholen, aber nie auf
        # zwei verschiedene Entscheidungs-IDs verweisen.
        if ecli and seen_ecli.setdefault(ecli, ident) != ident:
            raise ValueError('Doppelte Entscheidung: ' + ecli)
        day = row['decision_date'].isoformat()
        if day > asof.isoformat():
            raise ValueError('Entscheidung nach Stichtag')
        # Die Mengen zählen z. B. dieselbe Kammer in drei verbundenen Verfahren
        # nur einmal. Verschiedene Zuordnungen bleiben nebeneinander erhalten.
        doc = documents.setdefault(ident, dict(id=ident, date=day,
            court='EuGH' if row['slug'] == 'eugh' else 'EuG', **{k: set() for k in FIELDS}))
        names = decoded(row.get('subject_matter_labels'), {})
        for code in decoded(row.get('subject_matter_codes'), []):
            doc['subjects'].add(register('subjects', code, canonical_subjects([code], [label(names.get(code), code)])[0]))
        country = (row.get('referring_country_code') or '').strip().upper()
        country = {'EL': 'GR', 'UK': 'GB'}.get(country, country)
        if country:
            doc['referring_countries'].add(register('referring_countries', country, COUNTRY_NAMES.get(country, country)))
        court = ' '.join((row.get('referring_court') or '').split())
        if court:
            # Gleichnamige Gerichte verschiedener Staaten getrennt halten. Weitere
            # Namensvarianten lassen sich ohne stabile Gerichts-ID nicht sicher vereinen.
            key = country + ':' + court.casefold()
            doc['referring_courts'].add(register('referring_courts', key, court, country=country))
        code = row.get('formation_code')
        if code:
            doc['chambers'].add(register('chambers', row['slug'] + ':' + code, label(row.get('formation_labels'), code), court=doc['court']))
        code = row.get('reporting_judge_code')
        if code:
            doc['rapporteurs'].add(person('rapporteurs', code, row.get('reporting_judge_labels')))
        advocates = decoded(row.get('advocate_generals'), [])
        if not advocates:
            # Im alten Schema können mehrere Codes ein gemeinsames Namensfeld
            # haben. Dessen Reihenfolge erlaubt keine sichere Zuordnung zu Personen.
            codes = (row.get('advocate_general_code') or '').split()
            advocates = [dict(code=c, labels=row.get('advocate_general_labels') if len(codes)==1 else {}) for c in codes]
        for advocate in advocates:
            code = advocate.get('code')
            if code and not any(c.isspace() for c in code):
                doc['advocates_general'].add(person('advocates_general', code, advocate.get('labels')))
    if not documents:
        raise ValueError('Keine Urteile; bisherige Veröffentlichung bleibt erhalten')
    return dict(schema=1, asof=asof.isoformat(), registries={k: sorted(v.values(), key=lambda r:r['id']) for k,v in registry.items()},
        documents=[{k: sorted(v) if isinstance(v, set) else v for k,v in d.items()} for d in documents.values()],
        source='Strukturierte Curia-Verfahrensmetadaten in LawDB; Urteile nach Entscheidungsjahr',
        limitations=['Metadaten beziehen sich auf Verfahren, nicht gesichert auf die konkrete Urteilsbesetzung.',
        'Ein Urteil verbundener Rechtssachen zählt je Zuordnung einmal; mehrere Zuordnungen sind möglich.',
        'Vorlagen zählen hier Urteile mit Vorlagemetadaten, nicht neu eingegangene Vorabentscheidungsersuchen.',
        'Fehlende Metadaten belegen keine Nichtzuordnung; Rechtsgebiete können mehrfach vergeben sein.'])


def fetch_report(db, asof):
    with db.cursor() as cur:
        cur.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
        cur.execute('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY')
        # Nur die neuere Mehrfachspalte darf fehlen. Das SQL liefert dann NULL,
        # sodass compile_report die älteren Einzelfelder auswertet.
        cur.execute('SHOW COLUMNS FROM court_cases')
        columns = {r['Field'] for r in cur}
        query = QUERY
        if 'advocate_generals' not in columns:
            query = query.replace('c.advocate_generals', 'NULL AS advocate_generals')
        people = {}
        warnings = []
        try:
            cur.execute('SELECT code,labels,nationality_codes FROM curia_people')
            people = {r['code']: r for r in cur}
        except Exception as exc:
            # Only absent table / denied SELECT can degrade to source labels.
            if not getattr(exc, 'args', ()) or exc.args[0] not in (1142, 1146):
                raise
            warnings.append('Personenregister nicht lesbar; Nationalitäten fehlen, Verfahrensnamen werden verwendet.')
        cur.execute(query, (JUDGMENTS, asof))
        result = compile_report(cur, people, asof)
        result['warnings'] = warnings
        return result


def publish(report, folder):
    folder.mkdir(parents=True, exist_ok=True)
    # Im Zielverzeichnis schreiben, damit replace auf demselben Dateisystem
    # arbeitet. Bis zum Austausch bleibt der bisherige Bericht lesbar.
    with NamedTemporaryFile('w', encoding='utf8', dir=folder, delete=False) as handle:
        path = Path(handle.name)
        try:
            json.dump(report, handle, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
            handle.flush()
            path.chmod(0o644)
            path.replace(folder / 'personen.json')
        finally:
            path.unlink(missing_ok=True)


def main():
    import pymysql
    from .config import load_env
    load_env()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publish', type=Path, required=True)
    parser.add_argument('--through', type=date.fromisoformat, default=datetime.now(ZoneInfo('Europe/Berlin')).date()-timedelta(days=1))
    args = parser.parse_args()
    if not os.getenv('LAWDB_PASSWORD'):
        parser.error('LAWDB_PASSWORD fehlt')
    with pymysql.connect(host=os.getenv('LAWDB_HOST', 'mysql_db'), user=os.getenv('LAWDB_USER', 'lawdb_discovery_ro'),
            password=os.environ['LAWDB_PASSWORD'], database=os.getenv('LAWDB_DATABASE', 'lawdb-eu_db'),
            cursorclass=pymysql.cursors.SSDictCursor, charset='utf8mb4', autocommit=True,
            connect_timeout=15, read_timeout=180) as db:
        report = fetch_report(db, args.through)
    publish(report, args.publish)
    print(json.dumps(dict(through=report['asof'], judgments=len(report['documents']), warnings=report['warnings']), ensure_ascii=False))


if __name__ == '__main__':
    main()
