import tempfile
import unittest
from pathlib import Path
from discovery.observations_pilot import choose, eligible, report, write


class PilotTest(unittest.TestCase):
    def test_deterministic_exact_decade_sample_and_controls(self):
        rows = [dict(id=i,date=f'{1970+i%6*10}-01-01',ecli=str(i)) for i in range(600)]
        rows[0]['ecli']='ECLI:EU:C:1970:114'
        selected=choose(rows,300)
        self.assertEqual(len(selected),300)
        self.assertEqual([r['id'] for r in selected],[r['id'] for r in choose(list(reversed(rows)),300)])
        self.assertIn(rows[0],selected)
        self.assertEqual(len({r['date'][:3] for r in selected}),6)

    def test_quality_exclusions(self):
        for row, expected in [(dict(length=0,prefix='',spaces=0),'missing'),(dict(length=5,prefix='Tenor',spaces=0),'reference'),(dict(length=100,prefix='X'*100,spaces=0),'dense'),(dict(length=300,prefix='Urteil des Gerichtshofs',spaces=30),None)]:
            self.assertEqual(eligible(row),expected)

    def test_report_escapes_source_and_removes_full_text_from_results(self):
        import json
        data=dict(selection={},summary={},documents=[dict(id=1,date='1970-01-01',case_number='X',ecli='X',subjects=[],referring_countries=[],raw_text='</script><script>alert(1)</script>',result=dict(actors=[],warnings=[],cleaned_text='SECRET'))])
        self.assertNotIn('</script><script>alert',report(data))
        with tempfile.TemporaryDirectory() as tmp:
            write(data,Path(tmp)/'private')
            result=json.loads((Path(tmp)/'private/results.json').read_text())
            self.assertNotIn('raw_text',result['documents'][0])
            self.assertNotIn('cleaned_text',result['documents'][0]['result'])
            self.assertEqual((Path(tmp)/'private/sample.json').stat().st_mode&0o777,0o600)
            with self.assertRaises(ValueError):
                write(data,Path(tmp)/'public/pilot')
