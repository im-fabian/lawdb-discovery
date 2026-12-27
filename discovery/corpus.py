"""Disk-backed processing for the public passage explorer, one current snapshot."""
import argparse
from collections import Counter
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import resource
import sqlite3
import time

import numpy as np
import pyarrow.parquet as pq

from .clean import body, canonical_subjects, fold
from .issues import evidence
from .pilot import ENCODER, TOKEN, IGNORE, encode_group, load_encoder, passages, vocabulary
from .resources import detect
from .segments import segment


def snapshot(db, source):
    db.executescript("""
        CREATE TABLE docs(id INTEGER PRIMARY KEY, metadata TEXT);
        CREATE TABLE blocks(id INTEGER PRIMARY KEY, doc INTEGER, k BLOB, text TEXT,
                            detail TEXT, topic INTEGER, child TEXT);
        CREATE TABLE pending(k BLOB PRIMARY KEY, id INTEGER);
    """)
    log = Counter()
    for batch in pq.ParquetFile(source).iter_batches(32):
        for row in batch.to_pylist():
            raw = row['text'].strip()
            if not raw or raw.casefold() in {'urteil','auszug','tenor'} or raw.startswith('Der vollständige Wortlaut eines für die'):
                log['missing/reference']+=1
                continue
            if len(raw)>=100 and raw.count(' ')*100<len(raw):
                log['dense']+=1
                continue
            blocks = passages([dict(blocks=segment(body(raw)))])
            if not blocks:
                log['no passage']+=1
                continue
            doc = {k:row[k] for k in ['id','court','date','case_number','ecli','url']}
            doc['subjects']=canonical_subjects(row['codes'],row['subjects'])
            db.execute('INSERT INTO docs VALUES (?,?)',(doc['id'],json.dumps(doc,ensure_ascii=False)))
            for b in blocks:
                hits=evidence(b)
                b.update(issues=list(hits),issue_evidence=hits)
                text=b.pop('text')
                key=vector_key(text)
                seq=db.execute('INSERT INTO blocks(doc,k,text,detail) VALUES (?,?,?,?)',
                               (doc['id'],key,text,json.dumps(b,ensure_ascii=False))).lastrowid
                db.execute('INSERT OR IGNORE INTO pending VALUES (?,?)',(key,seq))
            log['documents']+=1
            log['blocks']+=len(blocks)
        db.commit()
    print(log)
    if not log['blocks']:
        raise ValueError('Keine Textstellen')
    db.execute('CREATE INDEX doc_idx ON blocks(doc)')


def vector_key(text):
    return sha256((ENCODER+'|passage-480-v1|'+text).encode()).digest()


def attach(db, cache):
    db.execute('ATTACH DATABASE ? AS cache',(str(cache),))
    db.execute('CREATE TABLE IF NOT EXISTS cache.embeddings(k BLOB PRIMARY KEY,vec BLOB)')


def _init_worker(plan, slots):
    global _model
    with slots.get_lock():
        index = slots.value
        slots.value += 1
    threads = plan.threads + int(index < plan.cpus % plan.workers)
    _model = load_encoder(threads)


def _encode_group(texts):
    return encode_group(_model, texts)


def embed(db, encoder=None):
    from concurrent.futures import ProcessPoolExecutor
    from multiprocessing import get_context
    from contextlib import ExitStack
    with ExitStack() as pool:
        previous = executor = None
        ctx = get_context("spawn")

        def parallel_batches(texts):
            nonlocal previous, executor
            plan = detect()
            if plan != previous:
                pool.close()
                print("E5 Ressourcen", plan, flush=True)
                executor = pool.enter_context(ProcessPoolExecutor(
                    max_workers=plan.workers, mp_context=ctx,
                    initializer=_init_worker, initargs=(plan, ctx.Value("i", 0))))
                previous = plan
            # Ordered results keep each vector paired with its source hash.
            yield from executor.map(_encode_group, (texts[i:i+64] for i in range(0,len(texts),64)))

        _embed(db, encoder or parallel_batches)


def _embed(db, encoder):
    db.execute('DELETE FROM pending WHERE k IN (SELECT k FROM cache.embeddings)')
    db.commit()
    total=db.execute('SELECT count(*) FROM pending').fetchone()[0]
    print('Neue Vektoren',total)
    if not total:
        return
    # Re-evaluate the container budget at each 1024-passage boundary.
    done=0
    while True:
        rows=db.execute('SELECT p.k,b.text FROM pending p JOIN blocks b ON b.id=p.id LIMIT 1024').fetchall()
        if not rows:
            break
        keys=iter(k for k,_ in rows)
        for vectors in encoder([t for _,t in rows]):
            data=[(next(keys),v.astype('f').tobytes()) for v in vectors]
            with db:
                db.executemany('INSERT INTO cache.embeddings VALUES (?,?)',data)
                db.executemany('DELETE FROM pending WHERE k=?',[(k,) for k,_ in data])
            done+=len(data)
            if done==64 or done%320==0 or done%4096==0 or done==total:
                print(time.strftime('%F %T'),done,'/',total,flush=True)
        if next(keys,None) is not None:
            raise ValueError('Unvollständige Vektoren')
    if done!=total:
        raise ValueError('Fehlende Vektoren')


def main():
    args=argparse.ArgumentParser()
    args.add_argument('phase',choices=['prepare','embed','fit','assign','refine','publish'])
    args.add_argument('home',type=Path)
    args.add_argument('out',type=Path)
    opts=args.parse_args()
    folder=opts.home/'work'
    start=time.monotonic()
    with closing(sqlite3.connect(folder/'blocks.sqlite')) as db:
        db.execute('PRAGMA temp_store=FILE')
        db.execute('PRAGMA cache_size=-32768')
        if opts.phase=='prepare':
            snapshot(db,folder/'raw.parquet')
        elif opts.phase in ('embed','fit','assign'):
            attach(db,opts.home/'passages.sqlite')
            if opts.phase=='embed':
                embed(db)
            elif opts.phase=='fit':
                train(db,folder)
            else:
                assign(db,folder)
        elif opts.phase=='refine':
            subdivide(db,folder)
        else:
            publish_current(db,folder,opts.out)
    print(opts.phase,round(time.monotonic()-start,1),'s, peak KiB',resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)


def train(db,folder,limit=16000):
    from bertopic import BERTopic
    from sklearn.feature_extraction.text import CountVectorizer
    from umap import UMAP
    # Sample by hash rather than SQL or date order; repeated texts count once.
    db.execute('CREATE INDEX IF NOT EXISTS key_idx ON blocks(k)')
    db.execute('DROP TABLE IF EXISTS training')
    db.execute('CREATE TABLE training AS SELECT k,min(id) AS id FROM blocks GROUP BY k ORDER BY k LIMIT ?', (limit,))
    db.commit()
    rows=db.execute('SELECT t.k,b.text,e.vec FROM training t JOIN blocks b ON b.id=t.id '
                    'JOIN cache.embeddings e ON e.k=t.k ORDER BY t.k').fetchall()
    texts=[t for _,t,_ in rows]
    matrix=np.stack([np.frombuffer(v,dtype='f') for _,_,v in rows])
    keys=np.array([k for k,_,_ in rows],dtype='V32')
    del rows
    print('BERTopic Training',len(texts))
    model=BERTopic(language='multilingual',min_topic_size=12,verbose=True,
                   umap_model=UMAP(metric='cosine',random_state=42,n_jobs=1,init='random',low_memory=True),
                   vectorizer_model=CountVectorizer(preprocessor=fold,token_pattern=TOKEN.pattern,
                                                    stop_words=sorted(IGNORE),max_features=30000))
    clusters,_=model.fit_transform(texts,embeddings=matrix)
    words=vocabulary(texts)
    labels={-1:'Ohne Zuordnung'}
    for k in sorted(set(clusters)-{-1}):
        names=[words[w] for w,_ in model.get_topic(k) if w in words]
        labels[int(k)]=f'{k} · '+' · '.join(names[:4])
    if len(labels)<2:
        raise ValueError('Keine Oberthemen')
    (folder/'topics.json').write_text(json.dumps(labels,ensure_ascii=False))
    np.savez(folder/'training.npz',keys=keys,matrix=matrix,clusters=np.asarray(clusters))
    print('Themen',len(labels)-1)


def thresholds(matrix,clusters):
    """Lower decile of each topic's within-topic nearest-neighbour cosine."""
    result={}
    for k in set(clusters)-{-1}:
        x=matrix[clusters==k]
        nearest=[]
        for i in range(0,len(x),256):
            sims=x[i:i+256] @ x.T
            # Spalten beziehen sich auf das ganze Thema. Ab Spalte i liegt jeder
            # Block sich selbst gegenüber und darf nicht als nächster Nachbar zählen.
            np.fill_diagonal(sims[:,i:],-1)
            nearest.extend(sims.max(axis=1))
        result[k]=np.quantile(nearest,.1)
    return result


def predict(rows,matrix,clusters,cutoffs):
    outputs=[]
    sims=rows @ matrix.T
    for scores in sims:
        ids=np.argpartition(scores,-5)[-5:]
        k,n=Counter(clusters[ids]).most_common(1)[0]
        # Eine Mehrheit allein reicht nicht. Selbst unter fünf weit entfernten
        # Beispielen kann ein Thema gewinnen. Deshalb prüfen wir den besten Treffer dieser Gruppe.
        if n<3 or k<0 or max(scores[j] for j in ids if clusters[j]==k)<cutoffs[k]:
            k=-1
        outputs.append(int(k))
    return outputs


def assign(db,folder):
    with np.load(folder/'training.npz') as values:
        matrix=values['matrix']
        clusters=values['clusters']
        fitted={bytes(k):int(c) for k,c in zip(values['keys'],clusters,strict=True)}
    cutoffs=thresholds(matrix,clusters)
    cur=db.execute('SELECT b.id,b.k,e.vec FROM blocks b JOIN cache.embeddings e ON b.k=e.k ORDER BY b.id')
    counts=Counter()
    while batch:=cur.fetchmany(384):
        new=[np.frombuffer(v,dtype='f') for _,k,v in batch if k not in fitted]
        choices=iter(predict(np.stack(new),matrix,clusters,cutoffs) if new else [])
        labels=[(fitted[k] if k in fitted else next(choices),i) for i,k,_ in batch]
        counts.update(k for k,_ in labels)
        db.executemany('UPDATE blocks SET topic=?,child=NULL WHERE id=?',labels)
    if db.execute('SELECT count(*) FROM blocks WHERE topic IS NULL').fetchone()[0]:
        raise ValueError('Fehlende Vektoren')
    db.execute('CREATE INDEX IF NOT EXISTS topic_idx ON blocks(topic)')
    db.commit()
    print('Zuordnung',sum(counts.values()),'davon ohne Thema',counts[-1])


def subdivide(db,folder):
    from .refine import split_topic
    docfreq=Counter()
    n=db.execute('SELECT count(*) FROM docs').fetchone()[0]
    from itertools import groupby
    for _,group in groupby(db.execute('SELECT doc,text FROM blocks ORDER BY doc'),lambda r:r[0]):
        docfreq.update({w for _,text in group for w in TOKEN.findall(fold(text))})
    common={w for w,count in docfreq.items() if count>n/4}
    del docfreq
    children={}
    candidates=db.execute('SELECT topic FROM blocks WHERE topic>=0 GROUP BY topic '
                          'HAVING count(*)>=50 AND count(DISTINCT doc)>=3 ORDER BY topic').fetchall()
    for topic, in candidates:
        rows=[(doc,dict(id=i,text=t)) for i,doc,t in db.execute(
              'SELECT id,doc,text FROM blocks WHERE topic=? ORDER BY id',(topic,))]
        parts=list(split_topic(rows,common))
        if len(parts)>=2:
            for i,(names,members) in enumerate(parts,1):
                code=f'{topic}.{i}'
                children[code]=code+' · '+' · '.join(names)
                db.executemany('UPDATE blocks SET child=? WHERE id=?',[(code,b['id']) for _,b in members])
        db.commit()
        del rows,parts
    (folder/'children.json').write_text(json.dumps(children,ensure_ascii=False))
    print('Unterthemen',len(children))


def documents(db):
    for key,meta in db.execute('SELECT id,metadata FROM docs ORDER BY id'):
        doc=json.loads(meta)
        doc['blocks']=[dict(json.loads(detail),text=t,topic=k,subtopic=c) for t,k,c,detail in db.execute(
            'SELECT text,topic,child,detail FROM blocks WHERE doc=? ORDER BY id',(key,))]
        yield doc


def publish_current(db,folder,out):
    from .publish_passages import publish
    topics=json.loads((folder/'topics.json').read_text())
    children=json.loads((folder/'children.json').read_text())
    asof=(folder/'asof').read_text().strip()
    if db.execute('SELECT count(DISTINCT json_extract(metadata,"$.court")) FROM docs').fetchone()[0]!=2:
        raise ValueError('Unvollständige Gerichtsabdeckung')
    seen={str(k) for k, in db.execute('SELECT DISTINCT topic FROM blocks')}
    assigned={k for k, in db.execute('SELECT DISTINCT child FROM blocks WHERE child IS NOT NULL')}
    if not seen <= topics.keys() or not seen-{'-1'} or assigned!=children.keys():
        raise ValueError('Fehlende oder inkonsistente Themen')
    if db.execute('SELECT 1 FROM blocks WHERE child IS NOT NULL AND '
                  'child NOT LIKE CAST(topic AS TEXT) || ".%" LIMIT 1').fetchone():
        raise ValueError('Fehlerhafte Zuordnung eines Unterthemas')
    if db.execute('SELECT 1 FROM docs d WHERE NOT EXISTS '
                  '(SELECT 1 FROM blocks WHERE doc=d.id) LIMIT 1').fetchone():
        raise ValueError('Urteil ohne Textstellen')
    version=publish(documents(db),topics,children,out,asof)
    print('Veröffentlicht',version,asof)
    attach(db,folder.parent/'passages.sqlite')
    with db:
        db.execute('DELETE FROM cache.embeddings WHERE NOT EXISTS '
                   '(SELECT 1 FROM blocks WHERE blocks.k=embeddings.k)')


if __name__=='__main__':
    main()
