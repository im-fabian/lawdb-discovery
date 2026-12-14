import unittest

from discovery.clean import body
from discovery.pilot import passages, select, vocabulary
from discovery.segments import segment


class PilotTests(unittest.TestCase):
    def test_preamble(self):
        for heading in ("S. 14\nURTEIL", "Urteil(1)", "PARLAMENT / RAT\nUrteil",
                        "' Urteil", "Urteil (1) (2)", "Urteü"):
            self.assertEqual(body(f"Kanzler\nfolgendes\n{heading}\n1 Beginn."), "1 Beginn.")
        text = "Zur Zuständigkeit\n1 Beginn.\nWürdigung durch den Gerichtshof\n2 Weiter."
        self.assertEqual(body("folgendes Urteil\n"+text),text)
        self.assertEqual(body("Ein kurzes Urteil."), "Ein kurzes Urteil.")

    def test_legacy(self):
        text = ("61986CJ0161_DE\nAvis juridique important\nEntscheidungsgründe\n"
                "Kostenentscheidung\nTenor\nEntscheidungsgründe\n1.\nText\n2.\nEnde")
        self.assertEqual(body(text),"Entscheidungsgründe\n1.\nText\n2.\nEnde")
        self.assertEqual(segment(body(text))[0]['rn_end'],2)

    def test_vocabulary(self):
        words = vocabulary(["Äußerung Äußerung Aeusserung Gesetz Größen Maßnahme Massnahme"])
        self.assertEqual(words["aeusserung"],"äußerung")
        self.assertIn("groessen",words)
        self.assertEqual(len(words),4)

    def test_selection(self):
        groups = {'a':[(True,b'x',1)],'b':[(True,b'y',2),(False,b'z',3)]}
        self.assertEqual(select(groups,2),{1,3})
        with self.assertRaises(ValueError):
            select(groups,4)

    def test_sections(self):
        blocks = segment("Zur Zuständigkeit\n1 Ja.\nKosten\n2 Nein.\nTenor\nNein.")
        self.assertEqual([b['text'] for b in passages([dict(blocks=blocks)])], ['1 Ja.'])
