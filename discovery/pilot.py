"""Private paragraph pilot. Run phases separately to release encoder memory."""
import argparse
from collections import Counter, defaultdict
import csv
from hashlib import sha256
import json
from pathlib import Path
import re
import resource
import sqlite3
from contextlib import closing
import time

import numpy as np
import pyarrow.parquet as pq

from .clean import body, canonical_subjects, fold
from .review import write_review
from .segments import segment
from .topics import ENCODER, STOP, _GENERIC, _HEADER, _FORMAL, _ARTIFACT

CONTROLS = {"C-1/54", "C-526/24"}
TOKEN = re.compile(r"(?u)\b[^\W\d_]{4,}\b")
IGNORE = {fold(t) for t in set(STOP) | _GENERIC | _HEADER | _FORMAL}


def select(groups, size):
    """Allocate proportionally by court/decade with one minimum per stratum."""
    total = sum(map(len, groups.values()))
    if not len(groups) <= size <= total:
        raise ValueError("Ungültige Stichprobengröße")
    quota = {k: size * len(v) / total for k, v in groups.items()}
    counts = {k: max(1, int(q)) for k, q in quota.items()}
    while sum(counts.values()) != size:
        step = 1 if sum(counts.values()) < size else -1
        choices = [k for k in groups if 1 <= counts[k]+step <= len(groups[k])]
        key = max(choices, key=lambda k: (step*(quota[k]-counts[k]), k))
        counts[key] += step
    return {i for k, rows in groups.items() for _, _, i in sorted(rows)[:counts[k]]}


def prepare(folder, size):
    src = pq.ParquetFile(folder/'raw.parquet')
    groups = defaultdict(list)
    fields = ['id','court','date','case_number','ecli','text_origin','url']
    audit = Counter()
    with (folder/'auffaellig.csv').open('w', encoding='utf-8-sig', newline='') as f:
        out = csv.writer(f, delimiter=';')
        out.writerow(fields + ['Zeichen','Leerzeichen'])
        for batch in src.iter_batches(128, columns=fields+['text']):
            for row in batch.to_pylist():
                s = row['text'].strip()
                if not s:
                    audit['missing'] += 1
                elif s.count(' ')*100 < len(s) and len(s) >= 100:
                    audit['dense'] += 1
                    out.writerow([row[k] for k in fields]+[len(s),s.count(' ')])
                elif s.casefold() in {'urteil','auszug','tenor'} or s.startswith('Der vollständige Wortlaut eines für die'):
                    audit['reference'] += 1
                else:
                    key = row['court'], int(row['date'][:3])*10
                    digest = sha256(str(row['id']).encode()).digest()
                    groups[key].append((row['case_number'] not in CONTROLS,digest,row['id']))
    ids = select(groups, size)
    docs = []
    for batch in src.iter_batches(128):
        for row in batch.to_pylist():
            if row['id'] not in ids:
                continue
            blocks = segment(body(row['text']))
            if not blocks:
                raise ValueError(f"Kein Text nach Bereinigung {row['id']}")
            docs.append(dict({k:row[k] for k in fields}, codes=row['codes'],
                             source_subjects=row['subjects'],
                             subjects=canonical_subjects(row['codes'],row['subjects']), blocks=blocks))
    docs.sort(key=lambda d:(d['date'],d['id']))
    print(audit, Counter((d['court'],d['date'][:3]) for d in docs),len(passages(docs)))
    (folder/'sample.json').write_text(json.dumps(docs,ensure_ascii=False))


def passages(docs):
    return [b for d in docs for b in d['blocks']
            if b['kind'] not in ('costs','operative') and re.search('[a-zäöü]',b['text'],re.I)]


def read_report(folder):
    path = folder/'review.html'
    if not path.exists():
        path = folder/'pilot2.html'

    payload = path.read_text(encoding='utf-8').split('id="report">',1)[1].split('</script>',1)[0]
    return json.loads(payload)


def cached(folder, texts, batches):
    """Commit each batch for resumability, keep only current content hashes."""
    keys = [sha256((ENCODER+'|passage-480-v1|'+s).encode()).digest() for s in texts]
    with closing(sqlite3.connect(folder/'passages.sqlite')) as db:
        db.execute("CREATE TABLE IF NOT EXISTS embeddings (k BLOB PRIMARY KEY, vec BLOB)")
        db.execute("CREATE TEMP TABLE current (k BLOB PRIMARY KEY)")
        db.executemany("INSERT OR IGNORE INTO current VALUES (?)", ((k,) for k in keys))
        known = {k for k, in db.execute("SELECT k FROM embeddings")}
        missing = {k:s for k,s in zip(keys,texts) if k not in known}
        print('E5', len(texts), 'Blöcke, neu zu berechnen', len(missing))
        if missing:
            it = iter(missing)
            for rows in batches(list(missing.values())):
                with db:
                    db.executemany("INSERT INTO embeddings VALUES (?,?)",
                                   [(next(it),v.astype('f').tobytes()) for v in rows])
        with db:
            db.execute("DELETE FROM embeddings WHERE k NOT IN (SELECT k FROM current)")
        data = dict(db.execute("SELECT k,vec FROM embeddings"))
        return np.stack([np.frombuffer(data[k],dtype='f') for k in keys])


def encode(folder, texts):
    vectors = cached(folder, texts, encode_batches)
    np.savez(folder/'vectors.npz', data=vectors, digest=digest(texts))


def load_encoder(threads):
    import os
    os.environ.update(OMP_NUM_THREADS=str(threads), MKL_NUM_THREADS=str(threads))
    import torch
    torch.set_num_threads(threads)
    from sentence_transformers import SentenceTransformer
    return SentenceTransformer(ENCODER, device='cpu')


def encode_group(model, texts):
    # Token offsets split long blocks without dropping their final sentences.
    vectors = []
    windows, owners = [], []
    for i,s in enumerate(texts):
        offsets = model.tokenizer(s,add_special_tokens=False,truncation=False,
                                  verbose=False,return_offsets_mapping=True)['offset_mapping']
        for group in np.array_split(np.asarray(offsets),max(1,(len(offsets)+479)//480)):
            windows.append("passage: "+s[group[0][0]:group[-1][1]])
            owners.append(i)
    matrix = model.encode(windows,batch_size=4,normalize_embeddings=True,show_progress_bar=False)
    for i in range(owners[-1]+1):
        v = matrix[np.asarray(owners)==i].mean(axis=0)
        vectors.append(v/max(np.linalg.norm(v),1e-8))
    return vectors


def encode_batches(texts):
    from .resources import detect
    model = load_encoder(detect().cpus)
    for start in range(0, len(texts), 64):
        vectors = encode_group(model, texts[start:start+64])
        if start % 320 == 0:
            print(start+len(vectors), '/', len(texts), time.strftime('%T'))
        yield vectors


def digest(texts):
    return sha256((ENCODER+'\0'+'\0'.join(texts)).encode()).hexdigest()


def vocabulary(texts):
    spellings = defaultdict(Counter)
    for text in texts:
        for word in TOKEN.findall(text):
            key = fold(word)
            if key not in IGNORE and not _ARTIFACT.fullmatch(key):
                spellings[key][word.lower()] += 1
    return {k:v.most_common(1)[0][0] for k,v in spellings.items()}


def cluster(folder, docs, texts, preview):
    from sklearn.feature_extraction.text import CountVectorizer, TfidfVectorizer
    from umap import UMAP
    from bertopic import BERTopic
    print("Vokabular", time.strftime("%T"))
    words = vocabulary(texts)
    params = dict(preprocessor=fold,token_pattern=TOKEN.pattern,
                  stop_words=sorted(IGNORE),max_features=30000)
    if preview:
        from sklearn.decomposition import TruncatedSVD
        X = TfidfVectorizer(min_df=3,sublinear_tf=True,**params).fit_transform(texts)
        matrix = TruncatedSVD(128,random_state=42).fit_transform(X)
    else:
        with np.load(folder/'vectors.npz') as data:
            if str(data['digest']) != digest(texts):
                raise ValueError("Vektoren passen nicht zur Stichprobe")
            matrix = data['data']
    print("BERTopic", time.strftime("%T"))
    model = BERTopic(language="multilingual",verbose=True,min_topic_size=12,
                     umap_model=UMAP(metric="cosine", random_state=42,n_jobs=1,init="random"),
                     vectorizer_model=CountVectorizer(**params))
    clusters, _ = model.fit_transform(texts,embeddings=matrix)
    labels = {-1:"Ohne Zuordnung"}
    for k in sorted(set(clusters)-{-1}):
        names = [words[w] for w,_ in model.get_topic(k) if w in words]
        labels[int(k)] = f"{k} · " + " · ".join(names[:4])
    blocks = passages(docs)
    for d in docs:
        for b in d['blocks']:
            b['topic'] = None
    for b,k in zip(blocks,clusters,strict=True):
        b['topic'] = int(k)
    multi = sum(len({b['topic'] for b in d['blocks']}-{None,-1})>1 for d in docs)
    stats = {'Urteile':len(docs),'Blöcke (SVD-Vorschau)' if preview else 'Blöcke (E5)':len(blocks),
             'Themen':len(labels)-1,'Ohne Zuordnung':clusters.count(-1),
             'Mit Randnummern':sum(b['rn_start'] is not None for b in blocks),
             'Urteile mit mehreren Themen':multi}
    print(stats, list(labels.values())[:16])
    write_review(dict(stats=stats,documents=docs,topics=labels),
                 folder/('preview.html' if preview else 'review.html'))


def main():
    start = time.monotonic()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('phase', choices=['prepare','preview','encode','cluster','cache'])
    parser.add_argument('folder',type=Path)
    parser.add_argument('--size',type=int,default=500)
    args = parser.parse_args()
    folder = args.folder.resolve()
    if Path('public').resolve() in (folder,*folder.parents):
        parser.error("Nur private Ausgabe")
    if args.phase == 'prepare':
        prepare(folder,args.size)
    elif args.phase == 'cache':
        docs = read_report(folder)['documents']
        cached(folder, [b['text'] for b in passages(docs)], encode_batches)
    else:
        docs = json.loads((folder/'sample.json').read_text())
        texts = [b['text'] for b in passages(docs)]
        if args.phase == 'encode':
            encode(folder,texts)
        else:
            cluster(folder,docs,texts,args.phase=='preview')
    print(args.phase,round(time.monotonic()-start,1),'s, peak RSS (Linux KiB)',
          resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)


if __name__ == '__main__':
    main()
