import tempfile
import unittest
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

from discovery.topics import nmf, _windows


class TopicTests(unittest.TestCase):
    def test_model_reused(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "rows.parquet"
            docs = ["Grundrechte Freiheit Schutz", "Warenverkehr Zolltarif Zollunion", ""]
            pq.write_table(pa.table({"id": [1, 2, 3], "text": docs}), path)
            result = nmf(path, path.parent)
            self.assertEqual(set(result), {"1", "2"})
            self.assertNotEqual(result["1"], result["2"])
            pq.write_table(pa.table({"id": [4, 5], "text": [docs[0], "neuartig"]}), path)
            self.assertEqual(nmf(path, path.parent), {"4": result["1"]})

    def test_context(self):
        self.assertEqual(len(_windows("short")), 1)
        self.assertTrue(_windows("a"*20000 + "Ende")[-1].endswith("Ende"))
