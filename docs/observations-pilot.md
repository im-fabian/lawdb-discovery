# Privater Erklärungs-Pilot

Einmalig `scripts/observations-pilot.sh` aufrufen. Die bestehende venv benötigt nur PyMySQL; es werden weder Encoder noch Themenmodelle geladen. Konfiguration und gemeinsame Jobsperre folgen dem Monatslauf. Der Pilot veröffentlicht nichts und ist nicht eingeplant.

300 deutsche EuGH-Urteile werden proportional nach Jahrzehnt gezogen, mit mindestens einem je Jahrzehnt. SHA-256 der internen ID bestimmt die Reihenfolge. ECLI:EU:C:2024:370 und ECLI:EU:C:1970:114 haben innerhalb ihrer Jahrzehnte Vorrang. Die Quote ist deshalb eine Prüfquote, keine repräsentative Schätzung. Fehlende Texte, bloße Verweise und Texte ab 100 Zeichen mit weniger als einem Prozent Leerzeichen werden ohne Suche nach Beteiligungsbegriffen ausgeschlossen. Abdeckung und Kontrollfälle werden protokolliert. Ein gemeinsames Urteil verbundener Rechtssachen zählt einmal; nur die deutsche Volltextfassung wird gelesen.

Eine konsistente, ausschließlich lesende Datenbanktransaktion liest zunächst Metadaten und Textqualitätswerte. Nur die ausgewählten Volltexte werden übertragen. Rechtsgebiete und Vorlagestaaten bleiben bei fehlenden Angaben unbekannt; eine fehlende Herkunftsspalte wird ausgewiesen. Kein Treffer belegt keine Nichtbeteiligung.

Unter `$DISCOVERY_HOME/observations-pilot` (Standard `~/www/.discovery/observations-pilot`) liegen:

- `sample.json`: alle Originaltexte, Metadaten und Ergebnisse einschließlich des bereinigten Textes für die unabhängige Prüfung.
- `results.json`: Ergebnisse und Belege ohne Volltexte.
- `review.html`: selbständige private Übersicht mit Filtern, Fundstellen und aufklappbaren Originaltexten.
- `run.log`: Zusammenfassung des Laufs.

Zeichenpositionen beziehen sich auf `result.cleaned_text` in `sample.json`. Der Originaltext bleibt unverändert als `raw_text` erhalten. Dateien sind privat (0600, Verzeichnis 0700). Ein Ausgabeziel unter einem Verzeichnis namens `public` wird abgelehnt.

Erneute Erkennung nach Regeländerungen ohne Datenbankzugriff:

```sh
python -m discovery.observations_pilot --input /private/sample.json --output /private/review-new
```

Originaltexte werden für die ausdrücklich beauftragte unabhängige Prüfung behalten. Nach abgeschlossener Prüfung kann das private Pilotverzeichnis entfernt werden. Öffentliche Monatsdaten bleiben unberührt.
