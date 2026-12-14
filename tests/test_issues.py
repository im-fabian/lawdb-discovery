import unittest

from discovery.issues import evidence


class IssueTests(unittest.TestCase):
    def test_court_jurisdiction(self):
        for text in ("Der Gerichtshof ist nicht zuständig.",
                     "Zur Unzuständigkeit des Gerichts",
                     "Die Zuständigkeit der spanischen Gerichte ist streitig.",
                     "Der Gerichtshof ist für die Beantwortung der Frage zuständig.",
                     "Der Streit wird beim zuständigen nationalen Gericht geführt."):
            with self.subTest(text=text):
                self.assertEqual(evidence(dict(text=text)), {"Zuständigkeit": text})

    def test_no_general_permission_or_administrative_competence(self):
        for text in ("Zuständigkeit der Kommission", "Zur Zuständigkeit der nationalen Behörden",
                     "Die zuständige Behörde kann die Klage erheben.",
                     "Das Gericht erklärt die Zahlung für unzulässig.",
                     "Die Zulässigkeit der Datenverarbeitung ist streitig.",
                     "Die nationale Regelung ist daher zulässig.", "Das zuständige Ministerium",
                     "Die Geschäftstätigkeit ist zulässig.", "Die Partei hat Beweise vorgelegt."):
            with self.subTest(text=text):
                self.assertEqual(evidence(dict(text=text, heading=text)), {})

    def test_admissibility(self):
        for text in ("Einrede der Unzulässigkeit", "Die Klage ist nicht zulässig.",
                     "Das Rechtsmittel ist daher als unzulässig zurückzuweisen.",
                     "Zur Zulässigkeit der ersten Vorlagefrage", "Zur Unzulässigkeit",
                     "Wegen fehlender Zulässigkeitsvoraussetzungen."):
            with self.subTest(text=text):
                self.assertIn("Zulässigkeit", evidence(dict(text=text)))

    def test_independent_labels_and_literal_evidence(self):
        block = dict(heading="Zur Klage › Zur Zulässigkeit › Vorbringen der Parteien",
                     text="İstanbul. " + "Längerer Absatz. " * 22 + "Die BEWEISLAST trägt die Klägerin. "
                     + "Das rechtliche Gehör und die Verteidigungsrechte sind gewahrt.")
        found = evidence(block)
        self.assertEqual(set(found), {"Zulässigkeit", "Beweislast", "Rechtliches Gehör", "Verteidigungsrechte"})
        self.assertEqual(found["Zulässigkeit"], "Zur Zulässigkeit")
        self.assertIn("BEWEISLAST", found["Beweislast"])
        self.assertIn(found["Beweislast"], block["text"])
        self.assertLess(len(found["Beweislast"]), 200)

    def test_specific_issues(self):
        text = "Beweislastumkehr, Rechtskraft, Klagebefugnis, Rechtsschutzinteresse."
        self.assertEqual(set(evidence(dict(text=text))),
                         {"Beweislast", "Rechtskraft", "Klagebefugnis", "Rechtsschutzinteresse"})
        self.assertEqual(evidence({}), {})
