from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import pyarrow as pa
import pyarrow.parquet as pq

from discovery.phrases import _redundant, candidates, occurrences


def discover(rows, column="text"):
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "input.parquet"
        pq.write_table(pa.Table.from_pylist(rows), path)
        docs = {row["id"]: row for row in rows if row["id"] >= 0}
        return candidates(path, docs, date(2026, 1, 31), column)


class FormulaTests(unittest.TestCase):
    def test_numbers_and_offsets(self):
        text = "Maßstab.\n  12  Gemäß Art. 267 Abs. 3 AEUV. Danach gilt\nanderes."
        phrase = "gemäss art # abs # aeuv"
        index = {"gemäss": {6: {phrase}, 4: {"gemäss art abs aeuv"}},
                 "danach": {3: {"danach gilt anderes"}}}
        self.assertEqual(list(occurrences(text, index)), [(phrase, text.index("Gemäß"))])

    def test_contiguous_token_overlap(self):
        selected = {" dies ist der fall ": 10}
        self.assertTrue(_redundant("dies ist der fall wenn", 9, selected))
        self.assertFalse(_redundant("dies ist der fall wenn", 8, selected))
        self.assertFalse(_redundant("dies ist der fallschirm", 10, selected))

    def test_independent_full_catalogues(self):
        rows = [dict(id=i, court="EuG" if i < 5 else "EuGH", date="2021-12-31",
                     full_text="Dies ist der Fall.", text=(" ".ljust(30001) + "Straße zur Grenze."
                     if i < 5 else "Nach ständiger Rechtsprechung.")) for i in range(10)]
        rows[0]["text"] += " Nur einmal erwähnt." * 10
        rows.append(dict(rows[0], id=-1))
        catalogues = discover(rows)
        self.assertEqual(catalogues["EuG"], {"strasse zur grenze": "general"})
        self.assertEqual(catalogues["EuGH"], {"nach ständiger rechtsprechung": "curated"})
        self.assertEqual(catalogues, discover(rows[::-1]))
        self.assertEqual(discover(rows, "full_text")["EuG"], {"dies ist der fall": "curated"})

    @patch("discovery.phrases.QUOTAS", {"general": 1, "recent": 1, "historic": 1})
    def test_time_windows_and_ties(self):
        rows = [dict(id=i, court="EuG", date="2022-01-01" if i < 5 else "2021-12-31",
                     text="Alte gemeinsame Formel. " + ("Neue eigene Formel." if i < 5 else "Alte eigene Formel."))
                for i in range(10)]
        self.assertEqual(discover(rows)["EuG"], {
            "alte gemeinsame formel": "general", "neue eigene formel": "recent",
            "alte eigene formel": "historic"})

    @patch("discovery.phrases.QUOTAS", {"general": 1})
    @patch("discovery.phrases._PARTITIONS", 1)
    def test_hash_collision_and_tie_order(self):
        rows = [dict(id=i, court="EuGH", date="2024-01-20",
                     text="Weitere mögliche Worte. Alle diese Worte. Weitere mögliche Worte.")
                for i in range(5)]
        self.assertEqual(discover(rows)["EuGH"], {"alle diese worte": "general"})
        # A fifth judgement outside the allowed ID set cannot reach threshold.
        rows[0]["id"] = -1
        self.assertEqual(discover(rows)["EuGH"], {})
