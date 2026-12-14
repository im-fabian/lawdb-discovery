from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import sqlite3

import numpy as np

from discovery.pilot import cached
from discovery.refine import refine, split_topic


class RefineTests(unittest.TestCase):
    def test_cache_reorders_reuses_and_expires(self):
        calls = []

        def batches(texts):
            calls.append(texts)
            yield [np.array([ord(t)]) for t in texts]

        with TemporaryDirectory() as folder:
            p = Path(folder)
            for texts in ['abb','ba','bc']:
                result = cached(p,list(texts),batches)
                self.assertEqual(result[:,0].tolist(),list(map(ord,texts)))
            self.assertEqual(calls,[['a','b'],['c']])
            db = sqlite3.connect(p/'passages.sqlite')
            self.assertEqual(db.execute('SELECT count(*) FROM embeddings').fetchone()[0],2)
            db.close()

    def test_cross_case_split(self):
        texts = ['Marken Firma Buchstaben Zeichen Verwechslung Marke Form Gegenstand Anmeldung Schrift Farben',
                 'Flug Reise Fahrgast Hotel Erstattung Ausgleich Flugzeug Fahrpreis Reiseweg Urlaub Landung']
        rows = [(i%3,dict(text=texts[i%2])) for i in range(60)]
        self.assertEqual(len(list(split_topic(rows))),2)
        self.assertFalse(list(split_topic([(0,b) for _,b in rows])))

    def test_procedure_independent_of_topic(self):
        blocks = [dict(text='Die Klage ist zulässig.',topic=k) for k in (0,-1,None)]
        data = dict(documents=[dict(id=1,blocks=blocks)],stats={})
        refine(data)
        self.assertEqual([b['issues'] for b in blocks],[['Zulässigkeit'],['Zulässigkeit'],[]])
        self.assertEqual([b['topic'] for b in blocks],[0,-1,None])
