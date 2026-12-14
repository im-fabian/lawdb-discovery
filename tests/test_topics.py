import tempfile
import unittest
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

from discovery.topics import batches, keep_labels, nmf, _windows


class TopicTests(unittest.TestCase):
    def test_shared_input_normalization(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "rows.parquet"
            pq.write_table(pa.table({"id": [1], "text": ["Straße STRAẞE"]}), path)
            self.assertEqual(next(batches(path)), [("1", "Strasse STRAssE")])

    def test_exclude_generic_labels_and_format_noise(self):
        self.assertEqual(keep_labels([
            "habe · fall · keine", "nungnr · derkanzlera · ordnungnr",
            "vertrag · luxemburg · regierung", "juridique · avis · important",
            "rechtssachec · vorlage · wettbewerb", "Regierung · Luxemburg · Vertrages",
            "keine · hatte · könne", "avis · important · gericht",
            "luxemburg · nachanhörungderschlussanträgedesgeneralanwalts · erstekammer",
            "vertrag · vertreten · gerichtshofes", "älteren · relative · identischen",
        ]), [])
        valid = "vertrag · regierung · doppelbesteuerung"
        self.assertEqual(keep_labels(["frage · ersten · dritten", valid]), [valid])

    def test_rejected_topic_keeps_map_point(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "rows.parquet"
            docs = ["habe fall keine", "Warenverkehr Zolltarif Zollunion"]
            pq.write_table(pa.table({"id": [1, 2], "text": docs}), path)
            points = {}
            result = nmf(path, path.parent, points)
            self.assertEqual(result["1"], [])
            self.assertTrue(result["2"])
            self.assertIn("1", points)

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
