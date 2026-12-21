"""Regression checks for joined-case and legacy metadata edge cases."""
from datetime import date
import unittest
from discovery.personen import compile_report


class PersonenReviewTests(unittest.TestCase):
    def row(self, **changes):
        return dict(id='judgment-1', ecli='ECLI:EU:C:2020:1',
                    decision_date=date(2020, 1, 2), slug='eugh',
                    subject_matter_codes='["A"]',
                    subject_matter_labels='{"A":{"de":"Gebiet"}}',
                    referring_country_code='DE', referring_court='  Oberstes   Gericht ',
                    formation_code='G', formation_labels='{"de":"Große Kammer"}',
                    reporting_judge_code='J', reporting_judge_labels='{"de":"Richterin"}',
                    advocate_general_code='A B', advocate_general_labels='{"de":"Sammelname"}',
                    advocate_generals=None, **changes)

    def test_joined_cases_are_sets_and_legacy_advocates_remain_separate(self):
        report = compile_report([self.row(), self.row()], {}, date(2020, 12, 31))
        self.assertEqual(len(report['documents']), 1)
        doc = report['documents'][0]
        self.assertEqual(doc['advocates_general'], ['A', 'B'])
        self.assertEqual(len(doc['referring_courts']), 1)
        self.assertEqual(doc['subjects'], ['A'])
        self.assertEqual([r['label'] for r in report['registries']['advocates_general']], ['A', 'B'])

    def test_same_chamber_code_in_two_courts_does_not_merge(self):
        row = self.row()
        second = dict(row, id='judgment-2', ecli='ECLI:EU:T:2020:1', slug='eug')
        report = compile_report([row, second], {}, date(2020, 12, 31))
        self.assertEqual(len(report['registries']['chambers']), 2)

    def test_registry_nationalities_stay_with_exact_person_code(self):
        people = {'J': {'labels': '{"de":"Richterin"}', 'nationality_codes': '["FR","DE"]'}}
        report = compile_report([self.row()], people, date(2020, 12, 31))
        self.assertEqual(report['registries']['rapporteurs'][0]['nationalities'], ['FR', 'DE'])
        self.assertEqual(report['registries']['advocates_general'][0]['nationalities'], [])

    def test_duplicate_ecli_with_different_id_is_rejected(self):
        row = self.row()
        with self.assertRaises(ValueError):
            compile_report([row, dict(row, id='another')], {}, date(2020, 12, 31))
