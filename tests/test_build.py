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
            publish(dict(result,asof='2014-11-30'),root)
            self.assertEqual(json.loads((root/'archive.json').read_text()),['2014-12','2014-11'])
            self.assertEqual(json.loads((root/'latest.json').read_text()),result)
            self.assertNotIn('"text":',(root/'latest.json').read_text())
