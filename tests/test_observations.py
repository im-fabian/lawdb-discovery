import unittest
from discovery.observations import extract


class ObservationsTest(unittest.TestCase):
    def test_repeated_lists_and_bodies(self):
        text = '''unter Berücksichtigung der Erklärungen
– der französischen Regierung, vertreten durch X,
– der norwegischen Regierung, vertreten durch Y,
– der Europäischen Kommission, vertreten durch Z,
nach Anhörung der Schlussanträge
aufgrund des Beschlusses zur Wiedereröffnung
unter Berücksichtigung der Erklärungen
– der französischen Regierung, vertreten durch A,
– Irlands, vertreten durch B,
– des Europäischen Datenschutzbeauftragten, vertreten durch C,
– der Agentur der Europäischen Union für Cybersicherheit, vertreten durch D,
nach Anhörung der Schlussanträge
folgendes Urteil
1. Gründe'''
        result = extract(text)
        self.assertEqual({a['id'] for a in result['actors']},{'government:FR','government:NO','government:IE','institution:COM','body:EDPS','body:ENISA'})
        self.assertEqual(len(next(a for a in result['actors'] if a['id']=='government:FR')['evidence']),2)
        for actor in result['actors']:
            for e in actor['evidence']:
                self.assertEqual(result['cleaned_text'][e['start']:e['end']],e['text'])

    def test_historical_costs(self):
        result = extract('Entscheidungsgründe\n'+('Sachverhalt. '*40)+'''\nKostenentscheidung
26 DIE AUSLAGEN DER REGIERUNG DES KÖNIGREICHS DER NIEDERLANDE, DER REGIERUNG DER BUNDESREPUBLIK DEUTSCHLAND UND DER KOMMISSION DER EUROPÄISCHEN GEMEINSCHAFTEN, DIE ERKLÄRUNGEN BEIM GERICHTSHOF EINGEREICHT HABEN, SIND NICHT ERSTATTUNGSFÄHIG.''')
        self.assertEqual({a['id'] for a in result['actors']},{'government:NL','government:DE','institution:COM'})

    def test_negative_reasoning_and_generic_costs(self):
        self.assertEqual(extract('1. Die französische Regierung hat Erklärungen eingereicht.\nKosten\nDie Auslagen anderer Beteiligter sind nicht erstattungsfähig.')['actors'],[])

    def test_representative_not_actor(self):
        result = extract('unter Berücksichtigung der Erklärungen\n– der französischen Regierung, vertreten durch die deutsche Regierung,\nnach Anhörung\nfolgendes Urteil')
        self.assertEqual([a['id'] for a in result['actors']],['government:FR'])

    def test_unknown(self):
        result = extract('unter Berücksichtigung der Erklärungen\n– der unbekannten Regierung, vertreten durch X,\nnach Anhörung\nfolgendes Urteil')
        self.assertEqual(result['actors'],[])
        self.assertTrue(result['warnings'])

    def test_inline_bullets_and_written_historical_formula(self):
        for bullet in ('–','—','‑','•','-'):
            result = extract('nach Anhörung der schriftlichen Erklärungen '+bullet+' der französischen Regierung, vertreten durch X, '+bullet+' der deutschen Regierung, vertreten durch Y, nach Anhörung der Schlussanträge folgendes Urteil')
            self.assertEqual({a['id'] for a in result['actors']},{'government:FR','government:DE'})

    def test_unbulleted_and_semicolon_lists(self):
        for separator in ('; ', '\n'):
            result = extract('unter Berücksichtigung der schriftlichen Erklärungen\n'+'der französischen Regierung, vertreten durch X'+separator+'der deutschen Regierung, vertreten durch Y\nnach Anhörung der Schlussanträge\nfolgendes Urteil')
            self.assertEqual({a['id'] for a in result['actors']},{'government:FR','government:DE'})

    def test_markdown_cost_heading_preserves_offsets(self):
        text = 'Entscheidungsgründe\n'+('Text. '*80)+'\n## Kostenentscheidung {#sql-dump-fulltext}\n_\n[Rn. 26] DIE AUSLAGEN DER REGIERUNG DES KÖNIGREICHS DER NIEDERLANDE, DER REGIERUNG DER BUNDESREPUBLIK DEUTSCHLAND UND DER KOMMISSION DER EUROPÄISCHEN GEMEINSCHAFTEN, DIE ERKLÄRUNGEN BEIM GERICHTSHOF EINGEREICHT HABEN, SIND NICHT ERSTATTUNGSFÄHIG.'
        result = extract(text)
        self.assertEqual({a['id'] for a in result['actors']},{'government:NL','government:DE','institution:COM'})
        for actor in result['actors']:
            for evidence in actor['evidence']:
                self.assertEqual(result['cleaned_text'][evidence['start']:evidence['end']],evidence['text'])

    def test_dates_and_numbered_contents_do_not_end_preamble(self):
        for prefix in ('1. August 2025(*)\n','1. Oktober 2026\n','Inhaltsverzeichnis\n1. Rechtlicher Rahmen\n'):
            r=extract(prefix+'unter Berücksichtigung der schriftlichen Erklärungen\n— der österreichischen Regierung, vertreten durch X,\n— der Kommission, vertreten durch Y,\nnach Anhörung der Schlussanträge\nfolgendes\nUrteil\n1 Gründe')
            self.assertEqual({a['id'] for a in r['actors']},{'government:AT','institution:COM'})

    def test_legacy_beteiligte_list_and_german_state_alias(self):
        r=extract('Beteiligte, die Erklärungen abgegeben haben:\n— die Bundesrepublik Deutschland, vertreten durch X,\n— die Bundesregierung, vertreten durch Y,\nnach Anhörung der Schlussanträge\nfolgendes Urteil')
        self.assertEqual([a['id'] for a in r['actors']],['government:DE'])

    def test_costs_abgegeben_coordinated_adjectives_and_countries(self):
        for sentence,expected in [
            ('DIE REGIERUNG DES KÖNIGREICHS BELGIEN UND DIE KOMMISSION DER EUROPÄISCHEN GEMEINSCHAFTEN HABEN VOR DEM GERICHTSHOF ERKLÄRUNGEN ABGEGEBEN.',{'government:BE','institution:COM'}),
            ('Die Auslagen der italienischen, der griechischen und der österreichischen Regierung, die Erklärungen abgegeben haben, sind nicht erstattungsfähig.',{'government:IT','government:GR','government:AT'}),
            ('DIE AUSLAGEN DER REGIERUNGEN BELGIENS, DÄNEMARKS, FRANKREICHS UND DER NIEDERLANDE, DIE ERKLÄRUNGEN ABGEGEBEN HABEN, SIND NICHT ERSTATTUNGSFÄHIG.',{'government:BE','government:DK','government:FR','government:NL'})]:
            r=extract('Entscheidungsgründe\n'+('Text. '*100)+'\nKostenentscheidung KOSTEN 14 '+sentence)
            self.assertEqual({a['id'] for a in r['actors']},expected)

    def test_costs_no_nationality_from_party_description(self):
        r=extract('Entscheidungsgründe\n'+('Text. '*100)+'\nKosten\nDie Auslagen der deutschen Gesellschaft, die Erklärungen abgegeben hat, sind nicht erstattungsfähig.')
        self.assertEqual(r['actors'],[])

    def test_costs_reported_other_judgment_is_not_current_observation(self):
        for sentence in ('Die Klägerin beruft sich auf ein anderes Urteil, in dem die französische Regierung Erklärungen abgegeben hat.', 'Die Kosten eines anderen Verfahrens waren nicht erstattungsfähig, obwohl die französische Regierung Erklärungen abgegeben hat.'):
            r=extract('Entscheidungsgründe\n'+('Text. '*100)+'\nKosten\n'+sentence)
            self.assertEqual(r['actors'],[])

    def test_hellenic_government_and_abbreviated_community_commission(self):
        result=extract('unter Berücksichtigung der schriftlichen Erklärungen\n— der hellenischen Regierung, vertreten durch X,\nnach Anhörung der Schlussanträge\nfolgendes Urteil\n'+('Gründe. '*100)+'\nKosten\nDie Auslagen der Kommission der EG, die Erklärungen abgegeben hat, sind nicht erstattungsfähig.')
        self.assertEqual({a['id'] for a in result['actors']},{'government:GR','institution:COM'})
        for actor in result['actors']:
            for evidence in actor['evidence']:
                self.assertEqual(result['cleaned_text'][evidence['start']:evidence['end']],evidence['text'])

    def test_new_aliases_in_reasoning_are_not_beteiligung(self):
        self.assertEqual(extract('folgendes Urteil\n1 Die hellenische Regierung und die Kommission der EG wurden in einem anderen Urteil erwähnt.')['actors'],[])

    def test_additional_national_aliases_and_historical_commissions(self):
        for name,ident in [('Schweizer Regierung','government:CH'),('Regierung des Fürstentums Liechtenstein','government:LI'),('Regierung der Portugiesischen Republik','government:PT'),('Regierung der Griechischen Republik','government:GR'),('zypriotischen Regierung','government:CY'),('französichen Regierung','government:FR'),('EWG-Kommission','institution:COM'),('EG-Kommission','institution:COM'),('Kommission der EWG','institution:COM')]:
            r=extract('unter Berücksichtigung der schriftlichen Erklärungen\n— der '+name+', vertreten durch X,\nnach Anhörung der Schlussanträge\nfolgendes Urteil')
            self.assertEqual({a['id'] for a in r['actors']},{ident})

    def test_regional_governments_are_not_national_governments(self):
        r=extract('unter Berücksichtigung der schriftlichen Erklärungen\n— der flämischen Regierung, vertreten durch X,\n— der Regierung der Französischen Gemeinschaft, vertreten durch Y,\nnach Anhörung der Schlussanträge\nfolgendes Urteil')
        self.assertEqual(r['actors'],[])
        self.assertEqual(len(r['warnings']),2)

    def test_full_state_names_and_additional_eu_bodies(self):
        for name,ident in [('Schweizerischen Eidgenossenschaft','government:CH'),('Slowakischen Republik','government:SK'),('Agentur der Europäischen Union für Grundrechte','body:FRA'),('Europäischen Arzneimittel-Agentur','body:EMA'),('Europäischen Agentur für Flugsicherheit','body:EASA'),('Europäischen Rechnungshof','institution:ECA'),('Gerichtshof der Europäischen Union','institution:CJEU'),('Regierung des Königreich Spaniens','government:ES'),('Regierung des Vereinigten Königsreichs','government:GB')]:
            r=extract('unter Berücksichtigung der Erklärungen\n— der '+name+', vertreten durch X,\nnach Anhörung der Schlussanträge\nfolgendes Urteil')
            self.assertEqual({a['id'] for a in r['actors']},{ident})

    def test_other_courts_and_councils_are_not_union_organs(self):
        r=extract('unter Berücksichtigung der Erklärungen\n— des Europäischen Gerichtshofs für Menschenrechte, vertreten durch X,\n— des Europarats, vertreten durch Y,\nnach Anhörung der Schlussanträge\nfolgendes Urteil')
        self.assertEqual(r['actors'],[])

    def test_known_community_typographical_variants(self):
        for name in ['Kommission der Europäischen Gemeinschaft','Kommission der Europäischen Geminschaften','Kommission der. Europäischen Gemeinschaften','Kommission der Europäischen. Gemeinschaften']:
            r=extract('unter Berücksichtigung der Erklärungen\n— der '+name+', vertreten durch X,\nnach Anhörung der Schlussanträge\nfolgendes Urteil')
            self.assertEqual({a['id'] for a in r['actors']},{'institution:COM'})

    def test_reasoning_heading_bounds_unrecognised_legacy_preamble(self):
        r=extract('Entscheidungsgründe\nUnter Berücksichtigung der Erklärungen der französischen Regierung in einem anderen Urteil.\nKosten\nKeine Kostenentscheidung.')
        self.assertEqual(r['actors'],[])

    def test_cjeu_forum_is_not_submitting_institution(self):
        for forum in ('vor dem','beim','bei dem','dem','an den'):
            text='Entscheidungsgründe\n'+('Text. '*100)+'\nKosten\nDie Auslagen der französischen Regierung, die '+forum+' Gerichtshof der Europäischen Union Erklärungen abgegeben hat, sind nicht erstattungsfähig.'
            r=extract(text)
            self.assertEqual({a['id'] for a in r['actors']},{'government:FR'})
        positive=extract('unter Berücksichtigung der Erklärungen\n— des Gerichtshofs der Europäischen Union, vertreten durch X,\nnach Anhörung der Schlussanträge\nfolgendes Urteil')
        self.assertEqual({a['id'] for a in positive['actors']},{'institution:CJEU'})
