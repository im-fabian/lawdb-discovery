"""Konservative, beleggebundene Extraktion aus formellen Abschnitten deutscher Urteile.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere Filter, Schwellenwerte,
Abschnittsregeln, Länderlisten oder RegEx-Muster), MUSS die Methodik-Dokumentation
im Modal „Wie werden diese Daten ermittelt" in `public/beteiligung.js`
entsprechend angepasst werden!

Aufgabe dieses Moduls:
    Erkennt in deutschsprachigen Urteilstexten von EuGH und EuG ausdrücklich
    belegte Beteiligungen (Erklärungen von Regierungen, EU-Organen, EU-Agenturen
    sowie der EFTA-Überwachungsbehörde) anhand strenger formaler Textabschnitte.
    Jeder Treffer liefert eine exakte Textstelle (Zitat + Zeichenposition im
    bereinigten Text), damit Ergebnisse im Frontend jederzeit prüfbar sind.
"""
import re
from .clean import clean_text

# Versionskennung des Extraktors; wird in observations.json und allen
# Einzelbeleg-Dateien gespeichert, um Datenstände eindeutig nachzuverfolgen.
VERSION = 'observations-de-10'

# Unterstützte Staaten: (ISO-2-Code, Anzeigename, Adjektivstamm für RegEx).
# Umfasst die 27 EU-Mitgliedstaaten, das Vereinigte Königreich (ehem. Mitglied)
# sowie relevante EWR-/Drittstaaten (NO, IS, LI, CH, TR).
# Die Einordnung als EU-Mitglied zum Urteilsdatum erfolgt nicht hier, sondern
# in `discovery/observations_full.py` über `ACCESSION`.
COUNTRIES = [
('AT','Österreich','österreichisch'),('BE','Belgien','belgisch'),('BG','Bulgarien','bulgarisch'),
('HR','Kroatien','kroatisch'),('CY','Zypern','zyprisch'),('CZ','Tschechien','tschechisch'),
('DK','Dänemark','dänisch'),('EE','Estland','estnisch'),('FI','Finnland','finnisch'),
('FR','Frankreich','französisch'),('DE','Deutschland','deutsch'),('GR','Griechenland','griechisch'),
('HU','Ungarn','ungarisch'),('IE','Irland','irisch'),('IT','Italien','italienisch'),
('LV','Lettland','lettisch'),('LT','Litauen','litauisch'),('LU','Luxemburg','luxemburgisch'),
('MT','Malta','maltesisch'),('NL','Niederlande','niederländisch'),('PL','Polen','polnisch'),
('PT','Portugal','portugiesisch'),('RO','Rumänien','rumänisch'),('SK','Slowakei','slowakisch'),
('SI','Slowenien','slowenisch'),('ES','Spanien','spanisch'),('SE','Schweden','schwedisch'),
('GB','Vereinigtes Königreich','britisch'),('NO','Norwegen','norwegisch'),
('IS','Island','isländisch'),('LI','Liechtenstein','liechtensteinisch'),('CH','Schweiz','schweizerisch'),
('TR','Türkei','türkisch')]


def _patterns():
    """Kompiliert alle Suchmuster (RegEx) für Regierungen, EU-Organe und Einrichtungen.

    Rückgabe:
        Liste aus Tupeln `(id, label, kind, country_code, compiled_regex)`.
    """
    result = []
    # --- 1. Nationale Regierungen ---
    for code, label, adj in COUNTRIES:
        # Amtliche bzw. historische Staatsbezeichnungen im Genitiv/Nominativ,
        # wie sie in EuGH-/EuG-Urteilen vorkommen.
        noun = {'GB':r'vereinigten\s+königreichs(?:\s+großbritannien\s+und\s+nordirland)?',
                'DE':r'(?:bundesrepublik\s+)?deutschland',
                'NL':r'(?:königreichs\s+der\s+)?niederlanden?',
                'CZ':r'(?:tschechischen\s+republik|tschechien)',
                'SK':r'(?:slowakischen\s+republik|slowakei)',
                'GR':r'(?:(?:hellenischen|griechischen)\s+republik|griechenland)',
                'PT':r'(?:portugiesischen\s+republik|portugal)',
                'LI':r'(?:fürstentums\s+)?liechtenstein',
                'LU':r'(?:großherzogtums\s+)?luxemburg',
                'FR':r'(?:französischen\s+republik|frankreich)',
                'IT':r'(?:italienischen\s+republik|italien)'}.get(code, re.escape(label.lower())+r's?')

        # Grundmuster:
        # - Adjektivform + „Regierung“ (z. B. „deutsche Regierung“) oder vor „und [Adj.] Regierung“
        # - „Regierung [des/der/von] [Republik/Königreichs] <Staatsname>“
        pat = rf'\b(?:{adj}(?:e|en|er)(?:\s+regierung|(?=\s+und\s+(?:der\s+)?[a-zäöü]+\s+regierung))|regierung\s+(?:(?:des|der|von)\s+)?(?:republik\s+|königreichs?\s+)?{noun})\b'

        # Länderspezifische Zusatzmuster für amtliche Bezeichnungen und
        # dokumentierte historische Schreibvarianten / Tippfehler im Quellenkorpus:
        if code == 'DE':
            pat += r'|\b(?:bundesregierung|bundesrepublik\s+deutschland)\b'
        if code == 'SK':
            pat += r'|\bslowakisch(?:e|en|er)\s+republik\b'
        if code == 'GB':
            # Enthält Tippfehler-Variante „Königsreichs“ / „Vereinigtes Königreichs“
            pat += r'|\bregierung\s+des\s+vereinigte(?:n|s)\s+königs?reichs\b'
        if code == 'HU':
            # Dokumentierte Tippfehler-Variante „ungarischem Regierung“
            pat += r'|\bungarischem\s+regierung\b'
        if code == 'CH':
            pat += r'|\bschweizerisch(?:e|en|er)\s+eidgenossenschaft\b'
            pat += r'|\bschweizer\s+regierung\b'
        if code == 'CY':
            pat += r'|\bzypriotisch(?:e|en|er)\s+regierung\b'
        if code == 'FR':
            # Dokumentierte Tippfehler-Variante „französichen“ (fehlendes „s“)
            pat += r'|\bfranzösich(?:e|en|er)\s+regierung\b'
        if code == 'GR':
            pat += r'|\bhellenisch(?:e|en|er)\s+regierung\b'
        if code == 'BE':
            pat += r'|\bkönigreichs?\s+belgien\b'
        # Irland und das Vereinigte Königreich treten in Listen oft nur mit dem
        # Staatsnamen (ohne das Wort „Regierung“) auf.
        if code in ('IE','GB'):
            pat += rf'|\b{noun}\b'
        result.append((f'government:{code}',label,'government',code,re.compile(pat,re.I)))

    # --- 2. EU-Organe, EU-Einrichtungen und EFTA-Überwachungsbehörde ---
    # Erfasst aktuelle und historische Bezeichnungen (z. B. EWG-/EG-Kommission,
    # Rat der Europäischen Gemeinschaften) inkl. einzelner Tippfehler in Alttexten.
    for ident,label,kind,pat in [
        ('COM','Europäische Kommission','eu_institution',r'\b(?:(?:EWG|EG)[ -‑–]kommission|europäischen?\s+kommission|(?:der|die)\s+kommission(?=\s*[,;]|\s+(?:und|sowie)\s+|\s+hat\s+erklärungen|$)|kommission\s+der\.?\s+(?:EWG|EG|europäischen\.?\s+(?:gem(?:e)?inschaft(?:en)?|wirtschaftsgemeinschaft)))\b'),
        ('EP','Europäisches Parlament','eu_institution',r'\beuropäischen?\s+parlament(?:s)?\b'),
        ('EUCO','Europäischer Rat','eu_institution',r'\beuropäischen?\s+rat(?:s|es)?\b'),
        ('COUNCIL','Rat der Europäischen Union','eu_institution',r'\brat(?:s|es)?\s+der\s+europäischen\s+(?:union|gemeinschaften|wirtschaftsgemeinschaft)\b'),
        ('ECB','Europäische Zentralbank','eu_institution',r'\beuropäischen?\s+zentralbank\b'),
        ('ECA','Europäischer Rechnungshof','eu_institution',r'\b(?:europäischen?\s+rechnungshof(?:s|es)?|rechnungshof(?:s|es)?\s+der\s+europäischen\s+(?:union|gemeinschaften))\b'),
        ('CJEU','Gerichtshof der Europäischen Union','eu_institution',r'\bgerichtshof(?:s|es)?\s+der\s+europäischen\s+(?:union|gemeinschaften)\b'),
        ('FRA','Agentur der Europäischen Union für Grundrechte','eu_body',r'\bagentur\s+der\s+europäischen\s+union\s+für\s+grundrechte\b'),
        ('EMA','Europäische Arzneimittel-Agentur','eu_body',r'\beuropäischen?\s+arzneimittel[ -‑–]agentur\b'),
        ('EASA','Europäische Agentur für Flugsicherheit','eu_body',r'\beuropäischen?\s+agentur\s+für\s+flugsicherheit\b'),
        ('EDPS','Europäischer Datenschutzbeauftragter','eu_body',r'\beuropäischen?\s+datenschutzbeauftragten\b'),
        ('ENISA','ENISA','eu_body',r'\b(?:agentur\s+der\s+europäischen\s+union\s+für\s+cybersicherheit|ENISA)\b'),
        ('ESA','EFTA-Überwachungsbehörde','other',r'\b(?:EFTA[ -‑–]überwachungsbehörde|überwachungsbehörde\s+der\s+EFTA)\b')]:
        prefix = 'institution' if kind == 'eu_institution' else 'body'
        result.append((f'{prefix}:{ident}',label,kind,None,re.compile(pat,re.I)))
    return result

# Vorab kompilierte Liste aller Akteurs-Suchmuster.
PATTERNS = _patterns()

# Start-Marker für die formelle Erklärungsliste im Rubrum (Regel `preamble-list`).
START = re.compile(r'\b(?:unter\s+berücksichtigung|nach\s+anhörung)\s+der\s+(?:(?:schriftlichen|mündlichen)\s+)?erklärungen\b|\bbeteiligte,\s*die\s+erklärungen\s+abgegeben\s+haben\s*:',re.I)

# End-Marker, der die Erklärungsliste im Rubrum beendet (z. B. Schlussanträge,
# Sitzungsbericht, Urteilsbeginn oder erneute Einleitungsformel).
STOP = re.compile(r'\b(?:nach\s+anhörung|aufgrund\s+des\s+(?:beschlusses|sitzungsberichts)|folgendes\s+urteil|unter\s+berücksichtigung\s+der)\b',re.I)

# Überschrift des Kostenabschnitts für die Zusatzregel `costs-explicit`.
# Unterstützt optionales Markdown (`##`), Randnummern (`[Rn. 26]` / `26.`)
# sowie ID-Anker (`{#...}`) aus der Volltextaufbereitung.
COST_HEAD = re.compile(r'(?im)^\s*(?:#{1,6}\s+)?(?:(?:\[Rn\.\s*\d+\]|\d+)[ .]*)?(?:kosten(?:entscheidung)?|zu den kosten)(?:\s*:?(?:\s*\{#[^}\n]+\})?\s*$|(?=\s+KOSTEN\b))')


def extract(raw):
    """Extrahiert belegte Beteiligungen aus einem deutschsprachigen Urteilsroh­text.

    Ablauf:
        1. Textbereinigung über `clean_text()` (entfernt HTML-Tags, Layout-Zeilen
           und unsichtbare Zeichen, erhält Randnummern und Schreibweise).
        2. Erkennung formaler Erklärungsblöcke:
           a) `preamble-list`: Erklärungslisten vor Beginn der Entscheidungsgründe.
              Auch wiederholte Listen (z. B. nach Wiedereröffnung) werden erfasst.
           b) `costs-explicit`: Sätze in der Kostenentscheidung der zweiten
              Texthälfte, sofern sie Erklärungen im aktuellen Verfahren belegen.
        3. Segmentierung der Listen-Einträge und Abtrennung von „vertreten durch …“,
           damit Nationalitäten von Bevollmächtigten nicht als Akteur gelten.
        4. Abgleich gegen alle Muster in `PATTERNS` inkl. Sonderregeln
           (z. B. Ausschluss von „vor dem Gerichtshof“ als bloße Orts-/Forumangabe).

    Rückgabe:
        Dict mit `version`, `cleaned_text`, `actors` (sortiert nach ID, jeweils mit
        `evidence`-Liste aus Text/start/end/rule), `warnings` und `blocks`.
    """
    text = clean_text(raw or '')
    blocks, warnings = [], []

    # --- Schritt 1: Obergrenze für Rubrumslisten bestimmen ---
    # Erklärungslisten stehen immer vor den Urteilsgründen. Als Begrenzung dient
    # zuerst „folgendes Urteil“, hilfsweise „[Rn. 1]“ oder „Tatbestand“/„Entscheidungsgründe“.
    body = re.search(r'\bfolgendes\s+urteil\b',text,re.I)
    if not body:
        body = re.search(r'(?m)^\s*\[Rn\.\s*1\]',text)
    if not body:
        body = re.search(r'(?im)^\s*(?:#{1,6}\s+)?(?:tatbestand|entscheidungsgründe)\s*(?:\{#[^}]+\})?\s*$',text)
    limit = body.start() if body else len(text)

    # Alle Erklärungslisten im Kopfteil einsammeln (inkl. Wiedereröffnungen).
    for match in START.finditer(text,0,limit):
        end = STOP.search(text,match.end())
        stop = min(end.start() if end else limit,limit)
        blocks.append({'start':match.end(),'end':stop,'rule':'preamble-list'})

    # --- Schritt 2: Kostenabschnitte prüfen (Regel `costs-explicit`) ---
    # Historische Urteile nennen die beteiligten Regierungen mitunter nicht im
    # Rubrum, sondern ausdrücklich in der Kostenentscheidung.
    headings = list(COST_HEAD.finditer(text))
    # Nur Kostenüberschriften in der zweiten Texthälfte zulassen; fehlt eine
    # eindeutige Überschrift, erfolgt bewusst kein unsicherer Rückfall auf den Volltext.
    for heading in headings:
        if heading.start() < len(text)//2:
            continue
        tail = text[heading.end():]
        boundary = re.search(r'(?im)^\s*(?:#{1,6}\s+)?(?:tenor|aus diesen gründen)\b',tail)
        end = heading.end() + (boundary.start() if boundary else min(len(tail),6000))
        # Evidenz auf einzelne Sätze beschränken; allgemeine Kostenfloskeln ohne
        # Akteursnamen liefern keinen Treffer.
        for match in re.finditer(r'[^.]+(?:\.|$)',text[heading.end():end]):
            sentence = match.group()
            # Kostengründe können frühere/andere Verfahren referenzieren. Deshalb
            # ist entweder eine Erstattungsformel oder die direkte Feststellungsformel nötig.
            direct = re.search(r'^\s*(?:KOSTEN\s+)?(?:\[Rn\.\s*\d+\]\s*|\d+\s+)?DIE\s+REGIERUNG\b[^.]{0,900}\bHABEN\s+VOR\s+DEM\s+GERICHTSHOF\s+ERKLÄRUNGEN\s+ABGEGEBEN\s*\.?\s*$',sentence,re.I)
            reimbursement = re.search(r'(?:erstatt|ersatz)',sentence,re.I)
            foreign = re.search(r'\b(?:ander(?:en|es|em)\s+(?:urteils?|verfahrens?)|damaligen\s+verfahren|früheren\s+(?:urteil|verfahren))\b',sentence,re.I)
            if foreign or not (reimbursement or direct):
                continue
            # Ausdrückliche Verneinungen („keine schriftlichen Erklärungen“) ausschließen.
            if re.search(r'\bkeine(?:rlei)?\s+(?:schriftlichen\s+)?erklärungen\b',sentence,re.I):
                continue
            if re.search(r'\berklärungen\b',sentence,re.I) and re.search(r'\b(?:eingereicht|abgegeben)\b',sentence,re.I):
                blocks.append({'start':heading.end()+match.start(),'end':heading.end()+match.end(),'rule':'costs-explicit'})

    # --- Schritt 3 & 4: Blöcke segmentieren und gegen PATTERNS abgleichen ---
    actors = {}
    for block in blocks:
        part = text[block['start']:block['end']]
        ranges = [(0,len(part))]
        if block['rule']=='preamble-list':
            # Aufzählungszeichen können durch PDF-/HTML-Konvertierung in einer Zeile
            # stehen. Deshalb wird an Gedanken-/Bindestrichen, Bullets, Semikolons
            # sowie Zeilenumbrüchen vor typischen Einleitungen getrennt — nicht aber
            # an normalen Kommas (die oft innerhalb von Namen/Titeln vorkommen).
            divider = re.compile(r'(?:^|(?<=\s))[–—−‑•·-]\s+|;\s*|\n(?=(?:der|des|von|Irlands|Irland|dem)\s)',re.I)
            starts = [0] + [m.end() for m in divider.finditer(part)]
            ends = [m.start() for m in divider.finditer(part)] + [len(part)]
            ranges = [(lo,hi) for lo,hi in zip(starts,ends) if part[lo:hi].strip()]
            # Wenn ein Eintrag mehr als einmal „vertreten durch“ enthält, war die
            # Trennung vermutlich unvollständig; Warnung für die manuelle Prüfung erzeugen.
            if any(len(re.findall(r'\bvertreten\s+durch\b',part[lo:hi],re.I))>1 for lo,hi in ranges):
                warnings.append('Erklärungsliste nicht vollständig segmentiert; mögliche weitere Akteure prüfen')
        for lo,hi in ranges:
            evidence = part[lo:hi]
            # Vertreterangaben abschneiden, damit Nationalitäten von Anwälten oder
            # Bevollmächtigten niemals dem falschen Staat zugeschrieben werden.
            actor_text = re.split(r',?\s+vertreten\s+durch\b',evidence,flags=re.I)[0]
            # Bekannten Silbentrennungsfehler bei „spani schen“ / „iri schen“ reparieren.
            actor_text = re.sub(r'(?i)\b(spani|iri)\s+(schen)\b',r'\1\2',actor_text)
            found = False
            for ident,label,kind,country,pattern in PATTERNS:
                matched = bool(pattern.search(actor_text))
                if ident == 'institution:CJEU':
                    # „vor dem Gerichtshof der Europäischen Union“ nennt das angerufene
                    # Forum, nicht den erklärenden Akteur.
                    matched = any(not re.search(r'\b(?:vor\s+dem|bei\s+dem|beim|am|an\s+den|dem)\s*$',actor_text[:m.start()],re.I)
                                  for m in pattern.finditer(actor_text))
                if block['rule']=='costs-explicit' and country:
                    # In Kostensätzen stehen oft koordinierte Aufzählungen wie:
                    # „der italienischen, der griechischen und der österreichischen Regierung“
                    # oder „der Regierungen Belgiens, Dänemarks, Frankreichs ...“.
                    _,country_label,adj = next(c for c in COUNTRIES if c[0]==country)
                    matched |= bool(re.search(rf'\b{adj}(?:e|en|er)(?=[^.;]{{0,240}}\bregierung\b)',actor_text,re.I))
                    if re.search(r'\bregierungen\b',actor_text,re.I):
                        matched |= bool(re.search(rf'\b{re.escape(country_label)}s?\b',actor_text,re.I))
                if ident=='institution:COUNCIL' and block['rule']=='costs-explicit':
                    # Kurzformel in historischen Kostensätzen: „des Rates und der Kommission“.
                    matched |= bool(re.search(r'\bdes\s+rates\s+und\s+der\s+kommission',actor_text,re.I))
                if not matched:
                    continue
                found = True
                actor = actors.setdefault(ident,dict(id=ident,label=label,kind=kind,country_code=country,evidence=[]))
                item = dict(text=evidence,start=block['start']+lo,end=block['start']+hi,rule=block['rule'])
                if item not in actor['evidence']:
                    actor['evidence'].append(item)
            # Falls ein Eintrag nach einem staatlichen/institutionellen Akteur aussieht,
            # aber keinem Muster entspricht (z. B. Regionalregierung oder Tippfehler),
            # wird eine Prüfwarnung protokolliert.
            if not found and re.search(r'\b(?:regierung|kommission|rat|parlament|agentur|behörde)\b',actor_text,re.I):
                warnings.append('Unbekannter Akteur: '+actor_text.strip()[:300])
    if not blocks:
        warnings.append('Kein sicherer Erklärungsabschnitt erkannt')
    return dict(version=VERSION,cleaned_text=text,actors=sorted(actors.values(),key=lambda a:a['id']),warnings=list(dict.fromkeys(warnings)),blocks=blocks)
