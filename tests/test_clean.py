import unittest

from discovery.clean import canonical_subjects, clean_text, fold


class CleanTests(unittest.TestCase):
    def test_extract_html(self):
        source = """<html><head><title>EUR-Lex</title></head><body>
          <style>p {color:red}</style><p>Würdigung durch den Gerichtshof</p>
          <p><span>42</span>&nbsp; Die <b>Maßnahme</b> gilt.<br>Artikel 2 &amp; 3</p>
          <script>ignore()</script></body></html>"""
        self.assertEqual(clean_text(source), "Würdigung durch den Gerichtshof\n42 Die Maßnahme gilt.\nArtikel 2 & 3")

    def test_page_artifacts_and_citations(self):
        source = """EUR-Lex - 62016CJ0123 - DE - EUR-Lex
URTEIL VOM 14. 5. 2020 – RECHTSSACHE C‑1/19
Zur ersten Frage
1
Die Entscheidung ECLI:EU:C:2020:12 ist auf EUR-Lex abrufbar.
I - 1293
2 ECLI:EU:C:2020:12
Seite 2 von 3
https://curia.europa.eu/juris/document/document.jsf?lang=de 2/3
––––
2
Keine Änderung bei Art. 2 Abs. 2.
ECLI:EU:C:2020:12 3"""
        expected = ("Zur ersten Frage\n1\nDie Entscheidung ECLI:EU:C:2020:12 ist auf EUR-Lex abrufbar."
                    "\n2\nKeine Änderung bei Art. 2 Abs. 2.")
        self.assertEqual(clean_text(source), expected)
        self.assertEqual(clean_text(expected), expected)

    def test_soft_hyphens_only(self):
        self.assertEqual(clean_text("\ufeff11\u00a0 Ver\xad\r\n  ordnung und Flug-\n und Fahrgäste"),
                         "11 Verordnung und Flug-\nund Fahrgäste")
        self.assertEqual(clean_text(""), "")

    def test_fold_is_not_display_normalization(self):
        self.assertEqual(fold("Äußerung ÖL ÜBER MAẞ A\u0308"), "aeusserung oel ueber mass ae")
        self.assertEqual(clean_text("Äußerung ÖL ÜBER MAẞ"), "Äußerung ÖL ÜBER MAẞ")

    def test_labels_by_code(self):
        old = "Ausgleichs- und Unterstützungsleistungen für Fluggäste"
        current = "Ausgleichs- und Unterstützungsleistungen für Flug- und Fahrgäste"
        names = [old, "Anderes"]
        self.assertEqual(canonical_subjects(["TRAN.IAPA", "X"], names), [current, "Anderes"])
        self.assertEqual(canonical_subjects(["TRAN.IAPA"], [current]), [current])
        self.assertEqual(canonical_subjects(["OTHER"], [old]), [old])
        self.assertEqual(names[0], old)
