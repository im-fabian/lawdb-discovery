# LawDB Discovery

Eigenständiger Explorer für deutschsprachige Urteile des EuGH und EuG. LawDB liefert über sechs Tabellen ausschließlich lesend die Quelldaten. Die Website besteht aus statischen Dateien. Sie benötigt weder Datenbankzugang noch einen laufenden Python-Dienst.

## Betrieb

Das Debian-12-Zielsystem nutzt Python 3.11, pip, venv und flock. Der Git-Checkout liegt in `~/www/htdocs/git`. Ausschließlich `public/` gehört in den Webroot. Das persistente, private Arbeitsverzeichnis ist `~/www/.discovery` (überschreibbar mit `DISCOVERY_HOME`). Es enthält venv, Modellgewichte, Parquet, Konfiguration und Logs. Bei einem Wechsel der Python-Version die venv neu anlegen und die Tests erneut ausführen.

```sh
scripts/setup.sh --semantic
nano ~/www/.discovery/.env
chmod 600 ~/www/.discovery/.env
~/www/.discovery/venv/bin/python -m unittest discover
scripts/monthly.sh
```

Die Konfiguration enthält je eine Zeile für LAWDB_HOST (mysql_db), LAWDB_DATABASE (lawdb-eu_db), LAWDB_USER (lawdb_discovery_ro) und LAWDB_PASSWORD. Nur das Passwort ist zwingend. Einfache oder doppelte äußere Anführungszeichen werden entfernt. Die Datei wird ausschließlich als Text gelesen. Erforderlich ist SELECT für courts, court_cases, court_case_decision, court_decisions, decision_expressions und document_contents.

Für semantische Themen `DISCOVERY_SEMANTIC=1` als Prozessvariable setzen. Die erste Ausführung lädt das Modell, soweit es im Hugging-Face-Cache fehlt. Ohne Schalter nutzt die Anwendung TF-IDF und NMF. Für einen privaten Testlauf `DISCOVERY_PUBLIC="$HOME/www/.discovery/preview" scripts/monthly.sh` nutzen. Die aktuelle Ausgabe latest.json und ihre komprimierte Variante latest.json.gz liegen sonst unter public/data. Änderungen der Modellversion erfordern eine erneute historische Auswertung. Die Projektion der Themenkarte mittels PCA wird pro Ausgabe neu bestimmt.

Auf dem UTC-Server erreicht folgende crontab-Zeile den fünften Kalendertag um 03 Uhr in Berlin. Das Skript überspringt die jeweils andere Stunde. Pro Umgebung läuft höchstens ein Job gleichzeitig.

```cron
0 1,2 5 * * $HOME/www/htdocs/git/scripts/monthly.sh --scheduled
```

Der Export liest bei jedem Lauf einen konsistenten Datenstand bis einschließlich gestern (Europe/Berlin). Er berücksichtigt dadurch Nachlieferungen. Lokal gespeicherte Themenmodelle und semantische Vektoren werden wiederverwendet. Bei einem Abbruch vor der Veröffentlichung bleibt die bisherige Ausgabe verfügbar. Das letzte Laufprotokoll steht unter logs/latest.log. Der gesperrte Job entfernt sein privates Arbeitsverzeichnis mit Rohdaten und Zuordnungen nach dem Lauf. Es gibt kein Ausgabenarchiv.

## Grenzen der Auswertung

- Urteile werden nach ECLI oder interner ID geprüft. Verbundene Verfahren zählen einmal mit allen Rechtsgebieten. Für die Textanalyse gilt keine Mindestlänge. Fehlende Texte und bloße Verweise zählen bei den Jahreszahlen und Rechtsgebieten mit. Auszüge und Tenor bleiben nutzbar. ß und ss werden in der Analyse gleich behandelt, die Belege bleiben unverändert. Die Trennung der Gründe beruht auf Überschriften. Wo sie scheitert, bleibt der verfügbare Text als unsegmentiert gekennzeichnet.
- Ein Referenzmodell wird anhand von bis zu 5.000 deterministisch ausgewählten Urteilen kalibriert. Für BERTopic werden E5-Vektoren aus bis zu drei Ausschnitten gemittelt und dem nächsten Themenzentrum zugeordnet. Das Standardmodell vergibt bis zu zwei NMF-Themen. Für jede Analyseart bleibt das Modell bis zum Versionswechsel eingefroren.
- Die Suche nach Wortfolgen von drei bis acht Wörtern verwendet bis zu 1.200 Urteile als Stichprobe, höchstens 30.000 Zeichen je Text und eine begrenzte Kandidatenliste. Treffer werden anschließend pro Urteil im gesamten Textkorpus gezählt. Die Detailreihen zeigen für Rechtsgebiete ab 150 Urteilen bis zu acht Themen und zwölf Formulierungen mit jeweils mindestens fünf Treffern.
- Statistische Hinweise beziehen sich auf abgeschlossene Quartale. Details zu PELT, Abdeckung und Testkorrektur stehen im Explorer. Die Auswahl der Merkmale ist explorativ. Unterschiede in der Fallzusammensetzung, Übersetzung und Datenabdeckung können Signale erklären. Belege sind Ausschnitte und erlauben keine automatische Aussage über dogmatische Änderungen.
