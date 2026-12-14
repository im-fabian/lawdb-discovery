from datetime import date
from pathlib import Path
import tempfile
import unittest

from discovery.export import JUDGMENTS, case_metadata, judgment, sections, write_snapshot


def example():
    links = [
        dict(id=1, number="C-526/24", codes='["PRIN","PRIN.PDON"]',
             labels='{"PRIN":{"de":"Grundsätze des Unionsrechts"},"PRIN.PDON":{"de":"Schutz personenbezogener Daten"}}'),
        dict(id=1, number="C-527/24", codes='["PRIN"]', labels=None),
    ]
    row = dict(id=1, ecli="ECLI:EU:C:2026:216", slug="eugh", decision_type="ARRET",
               decision_date=date(2026, 3, 19), procedure_type=None, text_origin="html",
               content_plain="Rubrum\nWürdigung durch den Gerichtshof\n42  " + "Begründung " * 200
               + "\nKosten\nUnwichtig.\nAus diesen Gründen hat der Gerichtshof ...")
    return judgment(row, case_metadata(links))


class ExportTest(unittest.TestCase):
    def test_joined_cases_and_sections(self):
        doc = example()
        self.assertEqual(doc["case_number"], "C-526/24, C-527/24")
        self.assertEqual(doc["subjects"], ["Grundsätze des Unionsrechts", "Schutz personenbezogener Daten"])
        self.assertEqual(doc["url"], "https://lawdb.eu/de_EU/rechtsprechung/ECLI:EU:C:2026:216")
        self.assertEqual(doc["section"], "reasons")
        self.assertTrue(doc["text"].startswith("42 Begründung"))
        self.assertNotIn("Kosten", doc["text"])
        self.assertIn("Aus diesen Gründen", doc["tenor"])

    def test_document_scope(self):
        self.assertTrue({"ARRET", "ARRET_NP", "JUDG"} <= set(JUDGMENTS))
        self.assertFalse({"ARRET_REF", "DDP", "CONCL", "ORD"} & set(JUDGMENTS))

    def test_missing_and_ambiguous(self):
        self.assertEqual(sections(None), ("", "", "missing"))
        self.assertEqual(sections("Auszug"), ("", "", "reference"))
        self.assertEqual(sections("Text " * 400)[2], "unsegmented")
        self.assertEqual(sections("Zu den Vorlagefragen\n" + "Text " * 400)[2], "partial")

    def test_short_decisions(self):
        text = "Tenor\nDie Klage wird abgewiesen."
        self.assertEqual(sections(text), (text, "", "operative"))
        self.assertEqual(sections("Entscheidungsgründe\nDie Klage ist begründet.")[2], "reasons")
        self.assertEqual(sections("Eine kurze Entscheidung.")[2], "unsegmented")

    def test_atomic_snapshot(self):
        import pyarrow.parquet as pq
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "corpus.parquet"
            write_snapshot([example()], target)
            with self.assertRaises(ValueError):
                write_snapshot([], target)
            self.assertEqual(pq.read_table(target).to_pylist(), [example()])
