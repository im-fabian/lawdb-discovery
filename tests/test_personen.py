from datetime import date
import json
from pathlib import Path
import tempfile
import unittest
from discovery.personen import compile_report, publish


def row(**extra):
    result = dict(id=1, ecli='ECLI:1', decision_date=date(2026,1,2), slug='eugh',
        subject_matter_codes='["A"]', subject_matter_labels='{"A":{"de":"Gebiet"}}',
        referring_country_code='DE', referring_court='Bundesgerichtshof',
        formation_code='G', formation_labels='{"de":"Große Kammer"}',
        reporting_judge_code='J1', reporting_judge_labels='{"de":"Richter"}',
        advocate_general_code='A1 A2', advocate_general_labels='{"de":"Gemeinsam"}', advocate_generals=None)
    result.update(extra)
    return result


class PersonenTest(unittest.TestCase):
    def test_joined_cases_deduplicate_and_preserve_all_assignments(self):
        report = compile_report([row(), row(), row(referring_country_code='FR',referring_court='Conseil')],
            {'J1':dict(labels='{"de":"Name"}',nationality_codes='["AT"]')},date(2026,1,3))
        self.assertEqual(len(report['documents']),1)
        doc = report['documents'][0]
        self.assertEqual(doc['advocates_general'],['A1','A2'])
        self.assertEqual(doc['referring_countries'],['DE','FR'])
        self.assertEqual(doc['subjects'],['A'])
        self.assertEqual(report['registries']['rapporteurs'][0]['nationalities'],['AT'])
        self.assertEqual([p['label'] for p in report['registries']['advocates_general']],['A1','A2'])

    def test_chambers_include_court_and_keep_labels(self):
        report = compile_report([row(), row(id=2, ecli='ECLI:2', slug='eug')], {}, date(2026,1,3))
        chambers = report['registries']['chambers']
        self.assertEqual({r['court'] for r in chambers}, {'EuGH', 'EuG'})
        self.assertEqual({r['id'] for r in chambers}, {'eugh:G', 'eug:G'})
        self.assertEqual([r['label'] for r in chambers], ['Große Kammer', 'Große Kammer'])

    def test_no_metadata_retains_denominator(self):
        record = {k:None for k in row()}
        record.update(id=2,ecli=None,decision_date=date(2026,1,2),slug='eug')
        report = compile_report([record],{},date(2026,1,3))
        self.assertEqual(report['documents'][0]['rapporteurs'],[])
        self.assertEqual(report['documents'][0]['court'],'EuG')

    def test_multiple_ga_json_and_conflicting_decisions(self):
        report = compile_report([row(advocate_generals='[{"code":"X","labels":{"de":"X Name"}},{"code":"X"}]')],{},date(2026,1,3))
        self.assertEqual(report['documents'][0]['advocates_general'],['X'])
        self.assertEqual(report['registries']['advocates_general'][0]['label'], 'X Name')
        with self.assertRaises(ValueError):
            compile_report([row(),row(id=2)],{},date(2026,1,3))
        with self.assertRaises(ValueError):
            compile_report([],{},date(2026,1,3))
        with self.assertRaises(ValueError):
            compile_report([row()],{},date(2025,1,3))

    def test_published_payload_has_no_text(self):
        report=compile_report([row()],{},date(2026,1,3))
        with tempfile.TemporaryDirectory() as folder:
            publish(report,Path(folder))
            result=json.loads((Path(folder)/'personen.json').read_text())
            self.assertEqual(result,report)
            self.assertNotIn('text',result['documents'][0])
