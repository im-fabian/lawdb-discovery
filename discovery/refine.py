"""Explore recurrent vocabulary within existing E5 topics on the same sample."""
from collections import Counter, defaultdict
from pathlib import Path
import sys
import time

import numpy as np
from sklearn.cluster import KMeans
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize

from .pilot import IGNORE, TOKEN, fold, read_report, vocabulary
from .review import write_review

MIN_CASES = 3
# Common procedural filler is unsuitable for naming narrower material issues.
FILLER = set("""stehenden stehende rede klage klageschrift rechtsstreit vorstehend
angegriffenen angegriffene randnrn juli februar rates fassung geaenderter
erforderlich erklaert mehr keinem entscheidungen urteils vorliegend
europaeischen gerichtshofes kommission parteien buchstabe buchst regel eine einander gegenueberstehenden
januar maerz april juni august september oktober november dezember
vorgelegten grundlage gruende klagegrund selbst folgenden eingegangen kanzlei angefuehrt""".split())


# Gemeinsame Berechnung für den privaten Piloten (refine) und den öffentlichen
# Vollauf (corpus.subdivide). Jede Zeile besteht aus Urteils-ID und Textblock.
# Die Funktion liefert Kandidaten. Beide Aufrufer verlangen mindestens zwei.
def split_topic(rows, common=frozenset()):
    """Fit on shared vocabulary only. Equal total weight per judgment."""
    if len(rows)<50 or len({key for key,_ in rows})<MIN_CASES:
        return
    texts = [b['text'] for _,b in rows]
    spellings = vocabulary(texts)
    counts = Counter(key for key,_ in rows)
    # Jedes Wort pro Urteil nur einmal zählen. Andernfalls könnten wiederholte
    # Eigennamen aus einem einzigen langen Urteil die Auswahl dominieren.
    by_case = defaultdict(set)
    for key,b in rows:
        by_case[key].update(TOKEN.findall(fold(b['text'])))
    df = Counter(word for words in by_case.values() for word in words)
    shared = sorted(w for w,n in df.items() if n>=2 and w in spellings and w not in IGNORE)
    if len(shared)<20:
        return
    tfidf = TfidfVectorizer(preprocessor=fold,token_pattern=TOKEN.pattern,
                            vocabulary=shared,sublinear_tf=True)
    matrix = tfidf.fit_transform(texts)
    # Bei zehn Blöcken desselben Urteils erhält jeder das Gewicht 0,1.
    # Das gilt für K-Means und den Vergleichswert, nicht für die TF-IDF-Berechnung.
    weights = np.array([1/counts[key] for key,_ in rows])
    # Etwa eine Gruppe je 30 Blöcke ansetzen. Die endgültige Zahl kann
    # kleiner sein, weil die folgenden Prüfungen Gruppen verwerfen.
    k = min(18,max(2,round(len(rows)/30)))
    model = KMeans(n_clusters=k,random_state=42,n_init=12)
    model.fit(matrix,sample_weight=weights)
    # TF-IDF normiert die Zeilen bereits. Nach Normierung der Zentren ergibt
    # das Skalarprodukt die Kosinusähnlichkeit. Schwache Treffer behalten
    # ihr Oberthema, bekommen aber kein Unterthema.
    scores = matrix @ normalize(model.cluster_centers_).T
    baseline = np.asarray(matrix.T @ weights).ravel()/weights.sum()
    for i in range(k):
        mask = (model.labels_==i) & (scores[:,i]>=.15)
        members = [rows[j] for j in np.flatnonzero(mask)]
        if len(members)<6 or len({key for key,_ in members})<MIN_CASES:
            continue
        # Der Name soll die Gruppe von ihrem Oberthema unterscheiden. Dafür
        # den gewichteten Durchschnitt des Oberthemas vom Gruppenzentrum abziehen.
        contrast = model.cluster_centers_[i]-baseline
        support = defaultdict(set)
        for key,block in members:
            for word in TOKEN.findall(fold(block['text'])):
                support[word].add(key)
        # Nur überdurchschnittliche Wörter aus mindestens zwei Gruppenurteilen
        # berücksichtigen. Die Wurzel der Urteilszahl belohnt breitere Belege,
        # ohne dass die Häufigkeit allein die Rangfolge bestimmt.
        rank = sorted((j for j,w in enumerate(shared)
                       if w not in FILLER and w not in common and contrast[j]>0 and len(support[w])>=2),
                      key=lambda j: -contrast[j]*np.sqrt(len(support[shared[j]])))
        names = [spellings[shared[j]] for j in rank[:4]]
        if len(names)>=2:
            yield names,members


def refine(report):
    from .issues import evidence
    groups = defaultdict(list)
    issue_counts = Counter()
    for doc in report['documents']:
        for b in doc['blocks']:
            b.update(subtopic=None,issues=[],issue_evidence={})
            if b['topic'] is None:
                continue
            # Auch eine Passage ohne erkennbares Thema (-1) kann z. B. die
            # Zulässigkeit ansprechen. Die Sprachregeln laufen daher vor dem Themenfilter.
            hits = evidence(b)
            b.update(issues=list(hits),issue_evidence=hits)
            issue_counts.update(hits.keys())
            if b['topic']>=0:
                groups[b['topic']].append((doc['id'],b))
    # Suppress terms that occur across more than a quarter of all judgments.
    docfreq = Counter()
    for d in report['documents']:
        docfreq.update({w for b in d['blocks'] if b['topic'] is not None
                        for w in TOKEN.findall(fold(b['text']))})
    common = {w for w,n in docfreq.items() if n>len(report['documents'])/4}
    children = {}
    parents = set()
    eligible = 0
    for topic,rows in sorted(groups.items()):
        if len({key for key,_ in rows})>=MIN_CASES:
            eligible+=1
        parts = list(split_topic(rows, common))
        # Eine einzelne verbleibende Gruppe wäre keine Unterteilung. Erst nach
        # dieser Prüfung die Kennungen vergeben und in die Blöcke schreiben.
        if len(parts)<2:
            continue
        parents.add(topic)
        for i,(names,members) in enumerate(parts,1):
            code = f'{topic}.{i}'
            children[code] = code+' · '+' · '.join(names)
            for _,b in members:
                b['subtopic']=code
    report['subtopics'] = children
    report['stats'].update({'Themen ab 3 Urteilen':eligible,'Oberthemen mit Unterteilung':len(parents),
                            'Unterthemen':len(children),'Prozessuale Fundstellen':sum(
                                bool(b['issues']) for d in report['documents'] for b in d['blocks'])})
    print(report['stats'],issue_counts)
    return report


def main(folder):
    start = time.monotonic()
    report = refine(read_report(folder))
    write_review(report,folder/'pilot2.html')
    print('refine',round(time.monotonic()-start,1),'s')


if __name__ == '__main__':
    main(Path(sys.argv[1]))
