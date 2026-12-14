import unittest

from discovery.segments import segment


class SegmentTests(unittest.TestCase):
    def test_numbered_questions(self):
        text = ("Zu den Vorlagefragen\n Zu den Fragen 1 bis 3 und 7\n"
                "21      Mit seinen Fragen 1 bis 3 und 7, ...\n22 Ein Satz.\n"
                "Zur fünften und zur sechsten Frage\n23  Diese Fragen.\n"
                "Zur vierten Frage\n24\nAntwort.\nZur achten Frage\n25 Davon ...\n"
                "Kosten\n26 Zu zahlen.\nAus diesen Gründen hat der Gerichtshof entschieden:\n1) X.")
        blocks = segment(text)
        self.assertEqual([b["rn_start"] for b in blocks], [21, 23, 24, 25, 26, None])
        self.assertEqual(blocks[0]["rn_end"], 22)
        self.assertEqual(blocks[0]["heading"], "Zu den Vorlagefragen › Zu den Fragen 1 bis 3 und 7")
        self.assertEqual(blocks[2]["heading"], "Zu den Vorlagefragen › Zur vierten Frage")
        self.assertEqual([b["kind"] for b in blocks], ["reasons"] * 4 + ["costs", "operative"])
        for b in blocks:
            self.assertEqual(text[b["start"]:b["end"]], b["text"])

    def test_early_judgment(self):
        text = ("TATBESTAND:\nDie Regierung hat am 9. Februar\n1954 bei der Kanzlei\n"
                "1955 weitere Schriftsätze vorgelegt.\nENTSCHEIDUNGSGRÜNDE:\n"
                "Aus diesen Gründen ist die Klage zulässig.\nAUS DIESEN GRÜNDEN\n"
                "HAT DER GERICHTSHOF\n1. entschieden.")
        blocks = segment(text)
        self.assertEqual([b["kind"] for b in blocks], ["facts", "reasons", "operative"])
        self.assertTrue(all(b["rn_start"] is None for b in blocks))
        self.assertIn("Klage zulässig", blocks[1]["text"])

    def test_nested_headings(self):
        text = ("I – Rechtlicher Rahmen\nA. Unionsrecht\n1 Einleitung.\n"
                "Ausgangsverfahren und Vorlagefragen\n2 Eine Tatsache.\n"
                "Zu den Vorlagefragen\nZur Zuständigkeit des Gerichtshofs\n3 Prüfung.\n"
                "Zur ersten Frage\nZur Zulässigkeit der ersten Frage\nVorbringen der Parteien\n"
                "4 Die Partei.\nWürdigung durch den Gerichtshof\n5 Bewertung.\n"
                "Zur Begründetheit\n6 Antwort.\nTenor\n1 Erstes.\n2 Zweites.")
        blocks = segment(text)
        self.assertEqual([b["kind"] for b in blocks], [
            "law", "facts", "jurisdiction", "submissions", "admissibility", "reasons", "operative"])
        self.assertNotIn("Vorbringen", blocks[4]["heading"])
        self.assertIsNone(blocks[-1]["rn_start"])

    def test_no_spurious_citations(self):
        text = ("Rn. 40 Das Verfahren im Jahr\n2024 war beendet.\n41 Andere Zahl:\n"
                "1. Ein Punkt.\n2. Zweiter Punkt.\n1 Falscher Neustart.\n43 Fortsetzung.")
        row, = segment(text)
        self.assertEqual((row["rn_start"], row["rn_end"]), (40, 43))
        self.assertEqual(segment("26 Ein isolierter Wert.")[0]["rn_start"], None)

    def test_long_paragraph_and_fallback(self):
        self.assertEqual(segment(" \n\r"), [])
        for prefix in ("", "1 "):
            text = prefix + ("Text " * 895) + "\n2 Ende."
            blocks = segment(text)
            self.assertTrue(all(150 <= len(b["text"].split()) <= 400 for b in blocks))
            self.assertEqual(" ".join(b["text"] for b in blocks).split(), text.split())
            self.assertEqual(blocks[1]["rn_start"], 1 if prefix else None)
            self.assertEqual(blocks[-1]["rn_end"], 2 if prefix else None)
