from datetime import date
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from discovery.build import analyze, publish
from discovery.export import write_snapshot


def corpus():
    for i in range(400):
        label = 'Schutz personenbezogener Daten' if i>=200 else 'Freiheit des Warenverkehrs'
        yield dict(id=i, court=['EuGH','EuG'][i%2], ecli=f'TEST:{i}', case_number=str(i),
                   date=f'{2010+i//80}-{1+3*(i//20%4):02}-10', subjects=['Test'], section='reasons',
                   url='', text=label+'! '+label+'.')


class BuildTests(unittest.TestCase):
    def test_pipeline(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            source = root/'sample.parquet'
            write_snapshot(corpus(), source)
            result = analyze(source, {'model':'Test','topics':{}}, date(2014,12,31))
            series = next(s for s in result['series'] if s['label']=='schutz personenbezogener daten'
                          and not s['subject'] and s['court']=='EuGH')
            self.assertEqual(series['quarters'][-1], [10,10,10])
            self.assertEqual(series['signals'][0]['index'],10)
            self.assertEqual(series['signals'][0]['after'],[100,100])
            publish(result,root)
            self.assertEqual(json.loads((root/'latest.json').read_text()),result)
            self.assertNotIn('"text":',(root/'latest.json').read_text())

    def test_sharp_s_preserves_original_positions(self):
        from discovery.build import occurrences, topic_position
        prefixes = {'strasse': {3: {'strasse zur grenze'}}}
        for spelling in ('Straße', 'STRASSE', 'STRAẞE'):
            text = 'Maßstäbe für die große ' + spelling + ' zur Grenze'
            expected = text.index(spelling)
            self.assertEqual(list(occurrences(text, prefixes)), [('strasse zur grenze', expected)])
            for label in ('Straße', 'Strasse', 'STRAẞE'):
                self.assertEqual(topic_position(text, label), expected)

    def test_annual_includes_missing_text_and_rare_topics(self):
        with TemporaryDirectory() as folder:
            source = Path(folder)/'sample.parquet'
            docs = list(corpus())[:3]
            docs[0].update(section='operative', text='', subjects=['A', 'B', 'A'])
            docs[2].update(date='2012-01-01', subjects=['B'])
            write_snapshot(docs, source)
            topics = {'model':'Test', 'topics':{'1':[], '2':['X', 'Y', 'X']},
                      'points':{'0':[1,2], '1':[1,3], '2':[1,4]}}
            result = analyze(source, topics, date(2012, 12, 31))
            self.assertEqual(result['coverage']['EuGH'][0], [1, 0])
            self.assertEqual(result['annual']['EuGH'], {
                'Gesamt': [1,0,1], 'Rechtsgebiet': {'A':[1,0,0], 'B':[1,0,1]},
                'Thema': {'X':[0,0,1], 'Y':[0,0,1]}})
            self.assertEqual(result['annual']['EuG']['Gesamt'], [1,0,0])
            self.assertEqual([point[-2] for point in result['map']],
                             ['Ohne Themenzuordnung', 'Ohne Themenzuordnung', 'X'])

    def test_only_latest_published_and_legacy_removed(self):
        import gzip
        with TemporaryDirectory() as folder:
            root = Path(folder)
            others = ['2010-00.json', '2010-13.json', '0000-01.json', 'archive.json.gz',
                      '2000-02.json.old', 'abcd-06.json', 'notes.json']
            for name in others:
                (root/name).write_text('other')
            (root/'2020-01.json').symlink_to(root/'notes.json')
            (root/'2020-02.json').mkdir()
            for name in ('archive.json', '2024-01.json', '2024-01.json.gz', '2024-02.json.gz'):
                (root/name).write_text('legacy')
            publish({'asof':'2024-12-31'}, root)
            publish({'asof':'2025-01-31'}, root)
            self.assertEqual({p.name for p in root.iterdir()}, {
                *others, '2020-01.json', '2020-02.json', 'latest.json', 'latest.json.gz'})
            self.assertEqual(gzip.decompress((root/'latest.json.gz').read_bytes()), (root/'latest.json').read_bytes())
            self.assertEqual(json.loads((root/'latest.json').read_text()), {'asof':'2025-01-31'})
            for name in others:
                self.assertEqual((root/name).read_text(), 'other')

    def test_failed_publication_does_not_prune(self):
        from unittest.mock import patch
        with TemporaryDirectory() as folder:
            root = Path(folder)
            publish({'asof':'2024-12-31'}, root)
            for name in ('archive.json', '2024-12.json', '2024-12.json.gz'):
                (root/name).write_text('legacy')
            previous = {p.name:p.read_bytes() for p in root.iterdir()}
            with patch.object(Path, 'replace', side_effect=OSError), self.assertRaises(OSError):
                publish({'asof':'2025-01-31'}, root)
            self.assertEqual(previous, {p.name:p.read_bytes() for p in root.iterdir()})


class IndependentCatalogTests(unittest.TestCase):
    def test_replay_with_separate_scopes_and_courts(self):
        from discovery.phrase_source import with_catalog
        from unittest.mock import patch

        with TemporaryDirectory() as tmp:
            source = Path(tmp) / "analysis.parquet"
            download = Path(tmp) / "download.parquet"
            docs = list(corpus())
            for i, row in enumerate(docs):
                formula = ("Dies ist der Fall." if i % 2 else "Nach ständiger Rechtsprechung.")
                body = formula if i >= 200 else "Eine ältere Formel."
                row.update(text=body, reasons_text=body, full_text="Entgegen dem Vorbringen. " + body)
                if i % 20 in (0, 1):
                    row.update(section="partial", reasons_text="")
            write_snapshot(docs, source)
            topics = {"model": "Test", "topics": {}}
            when = date(2014, 12, 31)
            result = analyze(source, topics, when)
            cat = result["phraseCatalog"]
            self.assertIn("dies ist der fall", cat["EuG"]["reasons"])
            self.assertNotIn("dies ist der fall", cat["EuGH"]["reasons"])
            self.assertNotIn("entgegen dem vorbringen", cat["EuG"]["reasons"])
            self.assertIn("entgegen dem vorbringen", cat["EuG"]["all"])
            selected = {r["scope"]: r for r in result["series"]
                        if r["label"] == "dies ist der fall" and not r["subject"]}
            self.assertEqual(selected["reasons"]["quarters"][-1], [10, 9, 9])
            self.assertEqual(selected["all"]["quarters"][-1], [10, 10, 10])
            self.assertNotIn("Vorbringen", selected["reasons"]["examples"][0]["snippet"])
            self.assertIn("Vorbringen", selected["all"]["examples"][0]["snippet"])
            self.assertNotEqual(selected["reasons"]["key"], selected["all"]["key"])
            with_catalog(source, download, cat, asof=when)
            with self.assertRaisesRegex(ValueError, "Stichtag"):
                analyze(download, topics, date(2015, 1, 1))
            with patch("discovery.build.candidates", side_effect=AssertionError):
                self.assertEqual(analyze(download, topics, when), result)
            # Changing every EuG text must leave the EuGH ranking, q values
            # and examples exactly as before, even in subject subgroups.
            for row in docs:
                if row["court"] == "EuG":
                    row.update(text="Andere neue Texte.", reasons_text="", full_text="Andere neue Texte.")
            write_snapshot(docs, source)
            changed = analyze(source, topics, when)
            self.assertEqual([r for r in result["series"] if r["court"] == "EuGH"],
                             [r for r in changed["series"] if r["court"] == "EuGH"])

    def test_time_selection_is_descriptive(self):
        from discovery.build import test_families
        rows = [dict(key=k, court="EuG", scope="all", selection=k,
                     quarters=[[50,50,0]]*8 + [[50,50,50]]*8)
                for k in ("general", "recent", "historic", "retained")]
        results = test_families(rows, 16)
        self.assertTrue(results.pop("general"))
        self.assertTrue(all(not row for row in results.values()))
