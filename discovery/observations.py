"""Conservative, evidence-bearing extraction from German judgment formal sections."""
import re
from .clean import clean_text

VERSION = 'observations-de-10'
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
    result = []
    for code, label, adj in COUNTRIES:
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
        pat = rf'\b(?:{adj}(?:e|en|er)(?:\s+regierung|(?=\s+und\s+(?:der\s+)?[a-zäöü]+\s+regierung))|regierung\s+(?:(?:des|der|von)\s+)?(?:republik\s+|königreichs?\s+)?{noun})\b'
        if code == 'DE':
            pat += r'|\b(?:bundesregierung|bundesrepublik\s+deutschland)\b'
        if code == 'SK':
            pat += r'|\bslowakisch(?:e|en|er)\s+republik\b'
        if code == 'GB':
            pat += r'|\bregierung\s+des\s+vereinigte(?:n|s)\s+königs?reichs\b'
        if code == 'HU':
            pat += r'|\bungarischem\s+regierung\b'
        if code == 'CH':
            pat += r'|\bschweizerisch(?:e|en|er)\s+eidgenossenschaft\b'
            pat += r'|\bschweizer\s+regierung\b'
        if code == 'CY':
            pat += r'|\bzypriotisch(?:e|en|er)\s+regierung\b'
        if code == 'FR':
            pat += r'|\bfranzösich(?:e|en|er)\s+regierung\b'
        if code == 'GR':
            pat += r'|\bhellenisch(?:e|en|er)\s+regierung\b'
        if code == 'BE':
            pat += r'|\bkönigreichs?\s+belgien\b'
        if code in ('IE','GB'):
            pat += rf'|\b{noun}\b'
        result.append((f'government:{code}',label,'government',code,re.compile(pat,re.I)))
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

PATTERNS = _patterns()
START = re.compile(r'\b(?:unter\s+berücksichtigung|nach\s+anhörung)\s+der\s+(?:(?:schriftlichen|mündlichen)\s+)?erklärungen\b|\bbeteiligte,\s*die\s+erklärungen\s+abgegeben\s+haben\s*:',re.I)
STOP = re.compile(r'\b(?:nach\s+anhörung|aufgrund\s+des\s+(?:beschlusses|sitzungsberichts)|folgendes\s+urteil|unter\s+berücksichtigung\s+der)\b',re.I)
COST_HEAD = re.compile(r'(?im)^\s*(?:#{1,6}\s+)?(?:(?:\[Rn\.\s*\d+\]|\d+)[ .]*)?(?:kosten(?:entscheidung)?|zu den kosten)(?:\s*:?(?:\s*\{#[^}\n]+\})?\s*$|(?=\s+KOSTEN\b))')


def extract(raw):
    text = clean_text(raw or '')
    blocks, warnings = [], []
    body = re.search(r'\bfolgendes\s+urteil\b',text,re.I)
    if not body:
        body = re.search(r'(?m)^\s*\[Rn\.\s*1\]',text)
    if not body:
        body = re.search(r'(?im)^\s*(?:#{1,6}\s+)?(?:tatbestand|entscheidungsgründe)\s*(?:\{#[^}]+\})?\s*$',text)
    # Lists occur before the judgment's reasoning; reopening lists are all retained.
    limit = body.start() if body else len(text)
    for match in START.finditer(text,0,limit):
        end = STOP.search(text,match.end())
        stop = min(end.start() if end else limit,limit)
        blocks.append({'start':match.end(),'end':stop,'rule':'preamble-list'})
    headings = list(COST_HEAD.finditer(text))
    # Only costs sections in the final half qualify; no heading means no safe fallback.
    for heading in headings:
        if heading.start() < len(text)//2:
            continue
        tail = text[heading.end():]
        boundary = re.search(r'(?im)^\s*(?:#{1,6}\s+)?(?:tenor|aus diesen gründen)\b',tail)
        end = heading.end() + (boundary.start() if boundary else min(len(tail),6000))
        # Costs refer expressly to observations in the current proceeding.
        # Restrict evidence to the sentence; generic unnamed costs yield no actor.
        for match in re.finditer(r'[^.]+(?:\.|$)',text[heading.end():end]):
            sentence = match.group()
            # Costs reasoning can report other proceedings. Require the usual
            # reimbursement statement or an affirmative formal declaration.
            direct = re.search(r'^\s*(?:KOSTEN\s+)?(?:\[Rn\.\s*\d+\]\s*|\d+\s+)?DIE\s+REGIERUNG\b[^.]{0,900}\bHABEN\s+VOR\s+DEM\s+GERICHTSHOF\s+ERKLÄRUNGEN\s+ABGEGEBEN\s*\.?\s*$',sentence,re.I)
            reimbursement = re.search(r'(?:erstatt|ersatz)',sentence,re.I)
            foreign = re.search(r'\b(?:ander(?:en|es|em)\s+(?:urteils?|verfahrens?)|damaligen\s+verfahren|früheren\s+(?:urteil|verfahren))\b',sentence,re.I)
            if foreign or not (reimbursement or direct):
                continue
            if re.search(r'\bkeine(?:rlei)?\s+(?:schriftlichen\s+)?erklärungen\b',sentence,re.I):
                continue
            if re.search(r'\berklärungen\b',sentence,re.I) and re.search(r'\b(?:eingereicht|abgegeben)\b',sentence,re.I):
                blocks.append({'start':heading.end()+match.start(),'end':heading.end()+match.end(),'rule':'costs-explicit'})
    actors = {}
    for block in blocks:
        part = text[block['start']:block['end']]
        # Each list item is evidence, never representatives' nationalities.
        ranges = [(0,len(part))]
        if block['rule']=='preamble-list':
            # Bullets may be flattened into one line by PDF/HTML extraction.
            # Also support semicolons and unbulleted actor lines. Do not split
            # on ordinary commas inside names or representatives' titles.
            divider = re.compile(r'(?:^|(?<=\s))[–—−‑•·-]\s+|;\s*|\n(?=(?:der|des|von|Irlands|Irland|dem)\s)',re.I)
            starts = [0] + [m.end() for m in divider.finditer(part)]
            ends = [m.start() for m in divider.finditer(part)] + [len(part)]
            ranges = [(lo,hi) for lo,hi in zip(starts,ends) if part[lo:hi].strip()]
            if any(len(re.findall(r'\bvertreten\s+durch\b',part[lo:hi],re.I))>1 for lo,hi in ranges):
                warnings.append('Erklärungsliste nicht vollständig segmentiert; mögliche weitere Akteure prüfen')
        for lo,hi in ranges:
            evidence = part[lo:hi]
            actor_text = re.split(r',?\s+vertreten\s+durch\b',evidence,flags=re.I)[0]
            actor_text = re.sub(r'(?i)\b(spani|iri)\s+(schen)\b',r'\1\2',actor_text)
            found = False
            for ident,label,kind,country,pattern in PATTERNS:
                matched = bool(pattern.search(actor_text))
                if ident == 'institution:CJEU':
                    # A named court may identify the forum for observations,
                    # rather than the institution submitting them.
                    matched = any(not re.search(r'\b(?:vor\s+dem|bei\s+dem|beim|am|an\s+den|dem)\s*$',actor_text[:m.start()],re.I)
                                  for m in pattern.finditer(actor_text))
                if block['rule']=='costs-explicit' and country:
                    _,country_label,adj = next(c for c in COUNTRIES if c[0]==country)
                    matched |= bool(re.search(rf'\b{adj}(?:e|en|er)(?=[^.;]{{0,240}}\bregierung\b)',actor_text,re.I))
                    if re.search(r'\bregierungen\b',actor_text,re.I):
                        matched |= bool(re.search(rf'\b{re.escape(country_label)}s?\b',actor_text,re.I))
                if ident=='institution:COUNCIL' and block['rule']=='costs-explicit':
                    matched |= bool(re.search(r'\bdes\s+rates\s+und\s+der\s+kommission',actor_text,re.I))
                if not matched:
                    continue
                found = True
                actor = actors.setdefault(ident,dict(id=ident,label=label,kind=kind,country_code=country,evidence=[]))
                item = dict(text=evidence,start=block['start']+lo,end=block['start']+hi,rule=block['rule'])
                if item not in actor['evidence']:
                    actor['evidence'].append(item)
            if not found and re.search(r'\b(?:regierung|kommission|rat|parlament|agentur|behörde)\b',actor_text,re.I):
                warnings.append('Unbekannter Akteur: '+actor_text.strip()[:300])
    if not blocks:
        warnings.append('Kein sicherer Erklärungsabschnitt erkannt')
    return dict(version=VERSION,cleaned_text=text,actors=sorted(actors.values(),key=lambda a:a['id']),warnings=list(dict.fromkeys(warnings)),blocks=blocks)
