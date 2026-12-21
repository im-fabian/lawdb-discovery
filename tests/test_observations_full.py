import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from discovery.observations_full import build, quality, choose_holdout, publish, QUARANTINE

class FullObservationsTest(unittest.TestCase):
    def rows(self):
        raw='unter Berücksichtigung der Erklärungen\n– der deutschen Regierung, vertreten durch X,\n– der Europäischen Kommission, vertreten durch Y,\nnach Anhörung\nfolgendes Urteil\n1 Gründe'
        return [dict(id=1,ecli='ECLI:EU:C:2024:1',decision_date='2024-01-01',slug='eugh',content_plain=raw),dict(id=2,ecli='ECLI:EU:T:2024:2',decision_date='2024-01-02',slug='eug',content_plain=None)]
    def test_stream_joined_cases_coverage_and_private_raw(self):
        with tempfile.TemporaryDirectory() as t:
            stage=Path(t)/'stage'
            index=build(iter(self.rows()),{1:[dict(number='C-1/24',country='FR',codes='["X"]',labels='{"X":{"de":"Umwelt"}}'),dict(number='C-2/24',country='FR',codes='["X"]',labels=None)]},stage,'2024-12-31',{1})
            self.assertEqual(len(index['documents']),2)
            d=index['documents'][0]
            self.assertEqual(d['case_number'],'C-1/24, C-2/24')
            self.assertEqual(d['referring_countries'],['FR'])
            self.assertEqual(d['actors'],['government:DE','institution:COM'])
            self.assertEqual(index['coverage']['EuG']['missing'],1)
            self.assertNotIn('raw_text',(stage/'observations.json').read_text())
            detail=json.loads((stage/d['detail']).read_text())
            self.assertNotIn('cleaned_text',detail)
            self.assertEqual(len(json.loads((stage/'heldout.json').read_text())['documents']),1)
    def test_quality_and_hash_scoped_quarantine(self):
        self.assertEqual(quality('x',None)[0],'missing')
        self.assertEqual(quality('x','Tenor')[0],'reference')
        self.assertEqual(quality('x','a'*120)[0],'dense')
        with patch.dict(QUARANTINE,{'x':('f'*64,'issue')}):
            self.assertEqual(quality('x','A changed complete text')[0],'analysed')
    def test_holdout_excludes_calibration_and_is_deterministic(self):
        rows=[dict(id=i,court='EuGH' if i%2 else 'EuG',date=f'{1970+i%5*10}-01-01') for i in range(400)]
        expected=choose_holdout(rows,set(range(100)),120)
        self.assertEqual(len(expected),120)
        self.assertFalse(expected&set(range(100)))
        self.assertEqual(expected,choose_holdout(list(reversed(rows)),set(range(100)),120))
    def test_invalid_stage_preserves_public_index(self):
        with tempfile.TemporaryDirectory() as t:
            stage=Path(t)/'stage';public=Path(t)/'public'
            index=build(iter(self.rows()),{},stage,'2024-12-31')
            publish(stage,public)
            old=(public/'observations.json').read_bytes()
            (stage/index['documents'][0]['detail']).unlink()
            with self.assertRaises(FileNotFoundError):publish(stage,public)
            self.assertEqual((public/'observations.json').read_bytes(),old)
            self.assertFalse((public/'heldout.json').exists())

    def test_metadata_year_conflict_is_quarantined_without_merging(self):
        raw='A complete German judgment text.'
        self.assertEqual(quality('ECLI:EU:C:2007:602',raw,'2010-09-08')[0],'source_conflict')
        self.assertEqual(quality('ECLI:EU:C:2010:504',raw,'2010-09-08')[0],'analysed')
        self.assertEqual(quality('ECLI:EU:C:2007:602',raw)[0],'analysed')
        rows=self.rows()
        rows[0]['ecli']='ECLI:EU:C:2007:602'
        rows.append(dict(self.rows()[0],id=3))
        with tempfile.TemporaryDirectory() as t:
            index=build(iter(rows),{},Path(t)/'stage','2024-12-31')
            conflict=next(d for d in index['documents'] if d['id']==1)
            self.assertEqual(conflict['status'],'source_conflict')
            self.assertEqual(conflict['actors'],[])
            self.assertEqual(len(index['documents']),3)
            self.assertEqual(index['coverage']['EuGH']['analysed'],1)

    def test_observations_failure_does_not_skip_scheduled_passages(self):
        self.check_independent_jobs(personen_status=0, observations_status=23, expected_status=23)

    def test_personen_failure_does_not_skip_observations_or_scheduled_passages(self):
        self.check_independent_jobs(personen_status=17, observations_status=0, expected_status=17)

    def check_independent_jobs(self, personen_status, observations_status, expected_status):
        import os
        import shutil
        import subprocess
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);scripts=root/'scripts';scripts.mkdir()
            script=Path(__file__).resolve().parents[1]/'scripts/monthly.sh'
            # Sandbox disallows /dev/fd process-substitution; replace only the
            # tee logging transport while exercising the actual job orchestration.
            (scripts/'monthly.sh').write_text(script.read_text().replace('exec > >(tee "$D/logs/latest.log") 2>&1','exec > "$D/logs/latest.log" 2>&1'))
            home=root/'private';(home/'venv/bin').mkdir(parents=True)
            fakebin=root/'bin';fakebin.mkdir()
            commands={home/'venv/bin/python': '#!/bin/bash\nif [[ "$*" == "-m discovery.resources" ]]; then echo 1; fi\nexit 0\n',fakebin/'flock':'#!/bin/bash\nexit 0\n',fakebin/'date':'#!/bin/bash\ncase "$*" in +%H) echo 03;; *) echo 2026-12-20;; esac\n',scripts/'personen.sh':'#!/bin/bash\nexit '+str(personen_status)+'\n',scripts/'observations.sh':'#!/bin/bash\necho reached > "'+str(root/'observations-ran')+'"\nexit '+str(observations_status)+'\n',scripts/'passages.sh':'#!/bin/bash\necho reached > "'+str(root/'passages-ran')+'"\nexit 0\n'}
            for path,content in commands.items():
                path.write_text(content.replace('\\n', '\n'));path.chmod(0o755)
            env=dict(os.environ,DISCOVERY_HOME=str(home),DISCOVERY_SEMANTIC='1',PATH=str(fakebin)+os.pathsep+os.environ['PATH'])
            result=subprocess.run(['bash',str(scripts/'monthly.sh'),'--scheduled'],env=env,text=True,capture_output=True)
            self.assertEqual(result.returncode,expected_status,result.stdout+result.stderr+((home/'logs/latest.log').read_text() if (home/'logs/latest.log').exists() else 'NO LOG'))
            self.assertTrue((root/'passages-ran').exists())
            self.assertTrue((root/'observations-ran').exists())
            expected_message = 'Personen-Auswertung fehlgeschlagen' if personen_status else 'Erklärungsanalyse fehlgeschlagen'
            self.assertIn(expected_message,(home/'logs/latest.log').read_text())

    def test_publish_under_private_umask_exposes_only_derived_files(self):
        import os
        import stat
        previous=os.umask(0o077)
        try:
            with tempfile.TemporaryDirectory() as t:
                stage=Path(t)/'private-stage'
                public=Path(t)/'public-data'
                index=build(iter(self.rows()),{},stage,'2024-12-31',{1})
                publish(stage,public)
                version=public/'observations'/index['version']
                for directory in [public,public/'observations',version]:
                    self.assertEqual(stat.S_IMODE(directory.stat().st_mode),0o755)
                for file in [public/'observations.json',public/index['documents'][0]['detail']]:
                    self.assertEqual(stat.S_IMODE(file.stat().st_mode),0o644)
                self.assertEqual(stat.S_IMODE(stage.stat().st_mode),0o700)
                self.assertEqual(stat.S_IMODE((stage/'heldout.json').stat().st_mode),0o600)
                self.assertFalse((public/'heldout.json').exists())
                self.assertFalse((public/'audit_top.json').exists())
        finally:
            os.umask(previous)
