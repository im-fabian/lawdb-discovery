# LawDB Discovery

## Beteiligungen von Regierungen und Institutionen

Der Bereich „Beteiligungen“ zeigt Urteile mit den meisten erklärenden Regierungen, die Zahl der Urteile je Akteur, Beteiligungen nach amtlichem Rechtsgebiet und je Regierung die Herkunft der Vorlageverfahren. Filter, Bezugsgrößen, CSV-Downloads und wörtliche Belege gehören zu jeder Auswertung. Ein gemeinsames Urteil verbundener Rechtssachen zählt einmal; ausgewertet wird die deutsche Textfassung.

`scripts/observations.sh` aktualisiert den gesamten Urteilsbestand ohne Themenmodell. Der bestehende Monatslauf ruft die Auswertung automatisch auf. Quellkonflikte werden sichtbar ausgeschlossen; fehlende Treffer belegen keine Nichtbeteiligung. Betrieb, Zählweise und Qualitätsgrenzen stehen in [docs/observations.md](docs/observations.md).

Eigenständiger Explorer für deutschsprachige Urteile des EuGH und EuG. LawDB liefert über sechs Tabellen ausschließlich lesend die Quelldaten. Die Website besteht aus statischen Dateien. Sie benötigt weder Datenbankzugang noch einen laufenden Python-Dienst.

## Grafiken für Publikationen

Die Quartalsansicht bietet neben CSV Downloads als SVG und PNG. Beide Dateien enthalten Gericht, Art der Zeitreihe, gegebenenfalls Rechtsgebiet, Titel, Trefferzahl, Bezugsgröße, Gesamtanteil, Quartalsgrafik, Legende, Quelle und Datenstand. Die grüne Quartalsnavigation und der Auswahlzeiger werden nicht exportiert. Die Zeitreihe und die Signalmarkierungen entsprechen der geöffneten Ansicht; fehlende Bezugsgrößen bleiben als Lücken sichtbar.

SVG ist eine eigenständige Vektorgrafik mit 180 mm Breite. PNG wird bei gleicher Druckbreite mit 300 dpi erzeugt (2126 Pixel breit, mit Auflösungsmetadaten). Die Höhe passt sich dem Titel an; beide Formate haben einen weißen Hintergrund.

Die Vorschau liegt unter `/export-demo.html`. Sie verwendet veröffentlichte Daten aus `data/latest.json`. Sind diese nicht verfügbar, zeigt sie ausdrücklich als DEMO gekennzeichnete illustrative Werte, keine empirischen Ergebnisse.

Die Exporttests benötigen Node.js und keine zusätzlichen Pakete:

```sh
node --test tests/chart-export.test.cjs
```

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

### Privater Abschnittstest

Auf dem Discovery-Server startet `nohup scripts/pilot.sh </dev/null >/dev/null 2>&1 &` einen einmaligen Lauf mit derselben Sperre wie der Monatslauf. Voraussetzung ist die bestehende semantische venv mit dem E5-Modell. Unter `~/www/.discovery/pilot/` liegen der Status in `run.log`, auffällige Volltexte als ID-Liste in `auffaellig.csv` und nach Abschluss die selbständige Datei `pilot2.html`. Sie enthält Urteilsauszüge und gehört ausschließlich in den privaten Bereich. Rohdaten, Zwischenstände und die vorläufige `preview.html` werden nach erfolgreichem Lauf entfernt. Für einen erneuten Lauf gelten dieselben Dateinamen.

* Der Export liest deutsche Volltexte bis gestern. Die 500 Fälle werden proportional nach Gericht und Jahrzehnt gezogen, deterministisch nach SHA-256 der ID. C-1/54 und C-526/24 haben Vorrang. Fehlende Texte, reine Verweise und Texte ab 100 Zeichen mit weniger als 1 % gewöhnlichen Leerzeichen bleiben außen vor.
* Die Bereinigung entfernt bekannte technische Zeilen, den erkannten Vorspann und alte Navigationsleisten. Die Positionen zählen Unicode-Zeichen im bereinigten Text ab null, das Ende ist exklusiv. Randnummern sind Schätzungen aus Zahlenfolgen. Abschnittsgrenzen haben Vorrang vor der Zielgröße von 150 bis 400 Wörtern. Auch kürzere Abschnitte bleiben erhalten. Kosten und Tenor bleiben nachlesbar und werden nicht geclustert.
* Die optionale Vorschau verwendet BERTopic mit TF-IDF und SVD. Der reguläre Pilot verwendet BERTopic mit multilingual-e5-base, UMAP und HDBSCAN. Lange Abschnitte werden in Tokenfenster geteilt und ihre normierten Vektoren gemittelt. Die statistischen Wörter und die Suche vereinheitlichen ß/ss und Umlaute/ae, oe, ue. Der Encoder liest deutsche Schreibweisen. Die Anzeige der Schlagwörter verwendet die häufigste Schreibweise in Kleinbuchstaben. Amtliche Gebiete sind unabhängige Metadaten. TRAN.IAPA erhält einen gemeinsamen Anzeigenamen, die Quellnamen bleiben in den Berichtsdaten.
* Die Themen-IDs gelten nur im jeweiligen Lauf. -1 bezeichnet Ausreißer. Die Anzahl verschiedener Themen pro Urteil misst keine Trefferqualität. Zur Prüfung Teilbereich und Thema filtern, zufällige Fundstellen mit dem Original abgleichen und Bewertungen vor Schließen des Tabs als JSON herunterladen. Der Pilot verändert weder Monatslauf noch öffentliche Daten.

#### Zweiter Pilot

`python -m discovery.refine "$HOME/www/.discovery/pilot"` verarbeitet die vorhandenen E5-Zuordnungen erneut, ohne den Encoder zu laden. Die Ausgangsdatei ist `review.html` beim ersten Durchlauf und anschließend `pilot2.html`. Für eine neue Stichprobe dient weiterhin `scripts/pilot.sh`. Der Monatslauf ist davon unabhängig.

* Die Themenbreite zählt verschiedene Urteile. Der Filter ab drei Urteilen lässt Ausreißer, Zweiergruppen und Einzelfälle außen vor. Die ungefilterte Ansicht enthält sie weiterhin.
* Ab 50 Blöcken und drei Urteilen sucht K-Means innerhalb eines E5-Themas nach Gruppen mit ähnlichem Wortgebrauch. TF-IDF verwendet Wörter aus mindestens zwei Urteilen. Jedes Urteil erhält dasselbe Gesamtgewicht. Eine Untergruppe benötigt sechs Blöcke mit mindestens 0,15 Kosinusähnlichkeit zum Zentrum und drei Urteile. Mindestens zwei Gruppen müssen bestehen. Die Schlüsselwörter stammen jeweils aus mindestens zwei Urteilen der Gruppe. Zuordnungen gelten als Vorschläge. Ein materielles Thema kann auch durch wiederkehrende Verfahrensformeln geprägt sein.
* Acht unabhängige Regeln markieren Erwähnungen prozessualer Fragen in Überschriften und Text mit wörtlichem Beleg. Das schließt Parteivortrag, Normzitate und fremde Entscheidungen ein. Mehrere Treffer pro Block sind möglich. Ein Treffer belegt weder eine gerichtliche Prüfung noch deren Ergebnis. Die separate Formulierungsanalyse bleibt unberührt.
* `passages.sqlite` speichert E5-Vektoren nach Text- und Modellschlüssel in 64er-Schritten. Bei Änderungen von Modell oder Fensterlogik die Schlüsselversion erhöhen. Nach vollständiger Berechnung werden veraltete Schlüssel gelöscht. Die Datenbank enthält keine Rohtexte. Sie bleibt privat und übersteht einen Abbruch.

## Öffentliche Textstellen

Der bestehende monatliche Aufruf von `scripts/monthly.sh --scheduled` führt anschließend `scripts/passages.sh` aus. Beide verwenden das private persistente Discovery-Verzeichnis und dieselbe Sperre. Erforderlich sind die semantische venv und das lokal verfügbare E5-Modell. Die Zeitreihen ganzer Urteile bleiben unabhängig. Der Browser blendet den Tab erst bei vorhandenem Index ein.

* Für einen manuellen Start dient `nohup scripts/passages.sh </dev/null >/dev/null 2>&1 &`. Status, Laufzeit und Speicherwerte stehen in `~/www/.discovery/logs/passages.log`. Bei vorhandener Datei `passages/work/ready` kann `scripts/passages.sh --resume` den privaten Textbestand und bereits abgeschlossene Vektorpakete wiederverwenden. Ein Neustart ohne diese Option ersetzt das Arbeitsverzeichnis und behält die Vektordatenbank.
* Der Export verwendet deutsche Texte bis zum Vortag. Pro Abschnitt wird ein E5-Vektor berechnet, bei identischem Inhalt wiederverwendet. BERTopic trainiert auf bis zu 16.000 unterschiedlichen Texten nach aufsteigendem SHA-256-Schlüssel. Die übrigen Abschnitte erhalten das Mehrheitsvotum von mindestens drei der fünf kosinusähnlichsten Beispiele, wenn die größte Ähnlichkeit zum gewählten Thema mindestens das untere Dezil der nächsten themeninternen Nachbarn im Training erreicht. Ausreißer behalten den Wert -1. Die Untergruppen und Verfahrenshinweise folgen Pilot 2.
* Vor dem Umschalten werden beide Gerichte und die Konsistenz der Zuordnungen geprüft. Der Browser erhält nur den Index `data/passages.json` und bei Bedarf einzelne Detaildateien der dort angegebenen Version. Die Veröffentlichung ersetzt den Index atomar und räumt alte Detailordner auf. Der private Volltext-Export wird nach der Segmentierung entfernt, das Arbeitsverzeichnis nach erfolgreichem Abschluss. Die SQLite-Datenbank enthält Textschlüssel und Vektoren des aktuellen Durchlaufs.

### Automatische Ressourcenwahl

Die Skripte lesen beim Start die CPU-Affinität des Prozesses, die zugelassenen CPUs sowie CPU-Quote und RAM-Limit aus cgroup v2. Im E5-Vollauf prüfen sie nach je 1.024 Textstellen erneut. Bei veränderten Grenzen startet der Prozesspool mit der neuen Aufteilung. Pro vier CPUs und je 3 GiB RAM nach einer Reserve von 512 MiB ist ein E5-Prozess vorgesehen, mindestens einer. Die Threads verteilen sich auf die Prozesse. Mit acht vCPUs und 8 GiB sind es zweimal vier Threads. Die Reserve ist ein Schätzwert. Ein einzelner Prozess benötigt weiterhin ausreichend Speicher für das Modell.

Die E5-Prozesse rechnen unabhängig. Nur der Hauptprozess schreibt Vektoren und entfernt die passenden Aufträge in einer gemeinsamen SQLite-Transaktion. Nach einem Container-Neustart genügt bei vorhandenem Arbeitsstand `nohup scripts/passages.sh --resume </dev/null >/dev/null 2>&1 &`. Die Fortschrittszahlen im Log beziehen sich auf die beim Start noch offenen Vektoren. Die Ausgabe und die numerischen Modellparameter bleiben unverändert.

## Personen und Gerichte

`scripts/personen.sh` erzeugt unabhängig vom Themenmodell atomar `public/data/personen.json` und wird auch im Monatslauf aufgerufen. Ein erneuter Lauf genügt, um nachgelieferte Verfahrensmetadaten sichtbar zu machen. Er liest ausschließlich Urteilsdatum, Gericht, ECLI zur Duplikatkontrolle und strukturierte Metadaten der verknüpften Verfahren. Texte werden weder gelesen noch veröffentlicht. Das Laufprotokoll liegt unter `$DISCOVERY_HOME/logs/personen.log` (standardmäßig `~/www/.discovery/logs/personen.log`). `DISCOVERY_PUBLIC` bestimmt wie bisher das Ausgabeverzeichnis.

Die bestehenden SELECT-Rechte für `courts`, `court_decisions`, `court_case_decision` und `court_cases` reichen für Namen, Kammern, Vorlagegerichte und Staaten. Zusätzliches SELECT auf `curia_people` ermöglicht die Nationalitäten und die zentral gepflegten Namen. Ist diese Tabelle nicht vorhanden oder nicht lesbar, verwendet der Export die Namen der Verfahrensmetadaten, gibt eine Warnung aus und lässt Nationalitäten leer. Fehlende Kerndatenfelder oder andere Datenbankfehler brechen die Veröffentlichung ab; die bisherige Datei bleibt erhalten. Eine ältere Datenbank ohne die neue Spalte `advocate_generals` verwendet die einzelnen oder durch Leerzeichen getrennten Legacy-Codes. Ein gemeinsamer Anzeigename mehrerer Generalanwälte wird dabei keinem einzelnen zugeschrieben.

Gezählt werden Urteile bis einschließlich gestern (Europe/Berlin), anhand des Entscheidungsjahrs. Verbundene Rechtssachen zählen je Zuordnung einmal. Mehrere Vorlagegerichte, Staaten, Kammern, Berichterstatter oder Generalanwälte können demselben Urteil zugeordnet sein. Die Summe gestapelter Zuordnungen kann deshalb die Urteilszahl übersteigen. Die Vorlagenansichten messen Urteile mit Vorlagemetadaten, nicht die Zahl neu eingegangener Ersuchen. Ein Gericht wird anhand seines Namens und Staats zusammengeführt; Schreibvarianten werden außer Leerzeichen und Groß-/Kleinschreibung nicht automatisch vereinheitlicht.

Die Quelle enthält **Verfahrensmetadaten**: Sie belegen nicht zwingend die Besetzung jedes einzelnen Urteils in diesem Verfahren. Fehlwerte bleiben im Nenner der Abdeckungsangaben. Nationalitäten stammen ausschließlich aus dem Personenregister und werden nicht aus Namen erschlossen. Rechtsgebiete werden je Urteil und Code einmal gezählt; ein Urteil kann mehrere Rechtsgebiete haben. Häufigkeiten und relative Konzentrationen sind beschreibend und belegen weder Zuweisungsregeln noch kausale Spezialisierung.

Die Jahresgrafiken zeigen alle Zuordnungen einzeln. Legende und Werte enthalten nur Personen bzw. Zuordnungen mit Fällen im ausgewählten Entscheidungsjahr; das Jahr lässt sich direkt wählen oder mit den Pfeilen wechseln. Richter und Generalanwälte sind in den Stapeln und Jahrestabellen chronologisch nach ihrem ersten, dann letzten erfassten Falljahr innerhalb des gefilterten Zeitraums geordnet. Diese beobachteten Jahre sind keine geprüften Amtszeiten. Die Farbe jeder Zuordnung bleibt bei Filter- und Jahreswechseln gleich. Die Spalte „Zuordnung“ bleibt beim Scrollen der Jahrestabellen sichtbar.

Die zweite Rechtsgebietstabelle kehrt den Vergleich um: Ein separat gewähltes Rechtsgebiet zeigt Berichterstatter, Generalanwälte oder Kammern nach Urteilszahl. Gericht und Jahresgrenzen gelten weiterhin; die Rechtsgebietauswahl oben schränkt diese Tabelle nicht zusätzlich ein. Die Anteile beziehen sich auf Urteile des gewählten Rechtsgebiets mit bekannter Rolle. Fehlende Rollenangaben werden separat ausgewiesen, Mehrfachzuordnungen können die Summe über 100 % erhöhen.
