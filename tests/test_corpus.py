import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from discovery.corpus import (assign, attach, documents, embed, predict, publish_current,
                              snapshot, subdivide, thresholds)
from discovery.export import write_snapshot


class CorpusTests(unittest.TestCase):
    def test_majority_and_rejection(self):
        matrix=np.eye(5,dtype='f')
        self.assertEqual(predict(matrix[:2],matrix,np.array([0,1,0,0,-1]),{0:.5}),[0,-1])
        self.assertEqual(predict(matrix[:1],matrix,np.array([0,1,0,1,-1]),{0:.5}),[-1])
        self.assertAlmostEqual(thresholds(np.array([[1,0],[.8,.6]]),np.array([0,0]))[0],.8)

    def test_full_flow(self):
        with TemporaryDirectory() as p:
            folder=Path(p)/'work'
            folder.mkdir()
            source=folder/'raw.parquet'
            rows=[dict(id=i,court=kind,case_number=f'C-{i}/24',ecli='',url='',date='2025-01-01',
                       codes=[],subjects=[],section='full',text='Zur Zulässigkeit\n1 Die Klage ist zulässig.\nKosten\n2 Ende.')
                  for i,kind in enumerate(['EuGH','EuG'],1)]
            write_snapshot(rows,source)
            db=sqlite3.connect(folder/'blocks.sqlite')
            snapshot(db,source)
            attach(db,folder.parent/'passages.sqlite')
            embed(db,lambda batch:[[np.ones(4) for t in batch]])
            key=db.execute('SELECT k FROM cache.embeddings').fetchone()[0]
            self.assertEqual(db.execute('SELECT count(*) FROM cache.embeddings').fetchone()[0],1)
            np.savez(folder/'training.npz',keys=np.array([key],dtype='V32'),clusters=np.array([0]),matrix=np.ones((1,4)))
            assign(db,folder)
            subdivide(db,folder)
            docs=list(documents(db))
            self.assertEqual(docs[1]['blocks'][0]['issues'],['Zulässigkeit'])
            self.assertEqual(len(docs[1]['blocks']),1)
            (folder/'topics.json').write_text('{"0":"Probe"}')
            (folder/'asof').write_text('2026-12-14')
            db.close()
            db=sqlite3.connect(folder/'blocks.sqlite')
            publish_current(db,folder,Path(p)/'out')
            index=json.loads((Path(p)/'out/passages.json').read_text())
            self.assertEqual(len(index['documents']),2)
            self.assertFalse(index['sample'])
            db.close()
