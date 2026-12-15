from datetime import date
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from discovery.publish_passages import publish


def document(key):
    return dict(id=key, court="EuGH", date="2025-05-01", case_number="C-2/24",
                ecli="ECLI:EU:C:2025:3", url="", subjects=["Grundrechte"],
                notes="PRIVATE", source_subjects=["PRIVATE"], blocks=[
                    dict(topic=None, text="PRIVATE"),
                    dict(topic=-1, text="Äußerung", heading="Zur Sache", kind="reasons",
                         rn_start=1, rn_end=2, issues=["Beweislast"], notes="PRIVATE",
                         issue_evidence={"Beweislast": "Beleg"}),
                    dict(topic=0, subtopic="0.1", text="Zulässig", kind="admissibility",
                         issues=["Zulässigkeit", "Beweislast"]),
                ])


class PublishTests(unittest.TestCase):
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.data = Path(work.name) / "data"

    def publish(self, rows):
        return publish(rows, {0: "0 · Test"}, {"0.1": "0.1 · Details"},
                       self.data, date(2025, 6, 30), sample=True)

    def test_shards_and_whitelist(self):
        version = self.publish(document(i) for i in [1, 99, 100, 3456])
        root = self.data / f"passages-{version}"
        files = {f.name for f in root.iterdir()}
        self.assertEqual(files, {"0.json", "1.json", "34.json"})
        report = json.loads((self.data / "passages.json").read_text())
        self.assertEqual(report["version"], version)
        self.assertEqual(report["asof"], "2025-06-30")
        self.assertTrue(report["sample"])
        self.assertEqual(report["issues"], ["Beweislast", "Zulässigkeit"])
        self.assertEqual(report["kinds"], ["reasons", "admissibility"])
        self.assertEqual(report["topics"]["-1"], "Ohne Zuordnung")
        self.assertEqual(report["documents"][0]["blocks"],
                         [[-1, None, 0, 1, 1, 2], [0, "0.1", 1, 3, None, None]])
        details = json.loads((root / "0.json").read_text())
        self.assertEqual(list(details), ["1", "99"])
        self.assertEqual(details["1"][0], dict(text="Äußerung", heading="Zur Sache",
                                              issue_evidence={"Beweislast": "Beleg"}))
        for file in self.data.rglob("*.json"):
            self.assertNotIn("PRIVATE", file.read_text())

    def test_one_pass_and_cleanup(self):
        old = self.data / ("passages-" + self.publish([document(7)]))
        unrelated = self.data / "passages-archive"
        unrelated.mkdir()

        def source():
            for key in (3, 101, 700):
                self.assertTrue(old.exists())
                yield document(key)

        self.publish(source())
        self.assertFalse(old.exists())
        self.assertTrue(unrelated.exists())

    def test_failed_publish_preserves_old_version(self):
        self.publish([document(1)])
        before = {f: f.read_bytes() for f in self.data.rglob("*.json")}
        for ids in ([], [1, 1], [1, 100, 50]):
            with self.assertRaises(ValueError):
                self.publish(map(document, ids))
        with patch.object(Path, "replace", side_effect=OSError("index")):
            with self.assertRaises(OSError):
                self.publish([document(300)])
        self.assertEqual({f: f.read_bytes() for f in self.data.rglob("*.json")}, before)
        self.assertEqual(len(list(self.data.iterdir())), 2)
