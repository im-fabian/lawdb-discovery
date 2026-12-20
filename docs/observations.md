# Erklärende Regierungen und Institutionen

`scripts/observations.sh` verarbeitet den gesamten Bestand deutscher Volltextfassungen von EuGH- und EuG-Urteilen bis zum Vortag (Europe/Berlin). Das Skript verwendet die bestehende private venv, Konfiguration und gemeinsame Jobsperre. Es benötigt keine Themenmodelle. Der Monatslauf ruft es nach Veröffentlichung der allgemeinen Zeitreihen auf; die anschließende Textstellenanalyse bleibt unabhängig.

Die Datenbank wird in einem konsistenten, ausschließlich lesenden Snapshot abgefragt. Verfahrensmetadaten werden zuerst gelesen, anschließend die Urteilstexte einzeln gestreamt. Sprachfassungen werden nicht zusammengeführt. Ein gemeinsames Urteil verbundener Rechtssachen zählt einmal mit allen verfügbaren Rechtsgebieten und Vorlagestaaten. Jede Regierung bzw. Einrichtung zählt pro Urteil höchstens einmal; wiederholte Erklärungslisten liefern mehrere Belege.

Die Erkennung sucht formale Erklärungslisten und ausdrücklich zugeordnete Kostenformeln. Bloße Parteistellung oder Streithelferstatus zählen nicht als Erklärungsnachweis. Deshalb können etwa Vertragsverletzungsurteile ohne Treffer bleiben, obwohl eine Regierung Prozesspartei ist. Fehlende Texte, bloße Verweise, problematische Textextraktionen und Quellkonflikte werden getrennt ausgewiesen und gehören nicht in die Bezugsgröße analysierter Urteile. Auch bei analysierten Texten bedeutet kein Treffer keine nachgewiesene Nichtbeteiligung. Die Quoten messen nachgewiesene Beteiligung, nicht die tatsächliche Gesamtteilnahme.

Amtliche Rechtsgebietscodes dienen als Schlüssel; ein Urteil kann in mehreren Gebieten zählen. Vorlagestaaten werden ausschließlich aus vorhandenen CURIA-Metadaten übernommen. Unbekannte Herkunft bleibt unbekannt. EU-Mitgliedschaft richtet sich nach dem Urteilsdatum, einschließlich Vorgängergemeinschaften ab 23. Juli 1952 und Austritt des Vereinigten Königreichs ab 1. Februar 2020. Aussagen über die Mitgliedschaft im Zeitpunkt der Einreichung einer Erklärung sind damit nicht verbunden.

Zwei im Pilot nachgewiesene Quellprobleme werden anhand von ECLI **und exaktem SHA-256 des Originaltextes** quarantänisiert: ECLI:EU:C:2007:648 (anderes Textdatum) und ECLI:EU:C:1984:331 (angehängte Schlussanträge). Diese Urteile haben den Status `source_conflict` und liefern keine Beteiligungszuordnung oder Quotenbezugsgröße. Eine Änderung des Quelltextes hebt diese gezielte Sperre automatisch auf; eine erneute Quellenprüfung bleibt sinnvoll. Ein ausdrücklich abweichender ECLI in der anfänglichen Dokumentüberschrift löst ebenfalls einen Quellkonflikt aus. Außerdem werden widersprüchliche Metadaten quarantänisiert, wenn das ECLI-Jahr vom Entscheidungsjahr abweicht. Solche Einträge werden weder verschmolzen noch stillschweigend umbenannt. Die Qualitätskontrolle garantiert keine vollständige Identitätsprüfung aller Quellen.

## Erzeugen, prüfen, veröffentlichen

```sh
python -m discovery.observations_full --output /private/stage --exclude-sample /private/original-300/sample.json
python -m discovery.observations_full --from-stage /private/stage --publish /site/public/data
```

Im privaten Stage liegen `observations.json`, abgeleitete Belegdateien unter `observations/VERSION/`, `heldout.json` und `audit_top.json`. Die 120 zusätzlichen Prüftexte werden deterministisch nach Gericht und Jahrzehnt geschichtet und schließen die ursprünglichen 300 Urteile aus, sofern deren Datei angegeben ist. `audit_top.json` enthält die Vereinigung der jeweils 20 Urteile mit den meisten Regierungen insgesamt und mit den meisten damaligen EU-Mitgliedstaaten. Nur diese begrenzten Prüftexte werden vollständig gespeichert. Alle Belegpositionen werden vor Verwerfen des Volltextes gegen den bereinigten Text geprüft.

Die Veröffentlichung validiert Identitäten, Akteurszuordnungen und Versionspfade, kopiert eine neue unveränderliche Belegversion und ersetzt den Index zuletzt atomar. Private Prüftexte gelangen nicht in das öffentliche Verzeichnis. Vorherige unveränderliche Belegversionen bleiben für bereits geöffnete Browser erhalten. Der private Stage bleibt für die Quellenprüfung erhalten.

Das öffentliche Schema 1 enthält Akteursverzeichnis (auch bekannte Akteure ohne Treffer), Rechtsgebiete, kompakte Urteilsmetadaten, Abdeckungszahlen und relative versionierte Detailpfade. Die Detaildateien enthalten ausschließlich formale Belegpassagen, Warnungen und Quellenprobleme, keine vollständigen Urteilstexte.

Referenzen zur zeitlichen Einordnung: [EU-Länder und Beitrittsjahre](https://european-union.europa.eu/principles-countries-history/eu-countries_en), [Gründung der Vorgängergemeinschaften](https://european-union.europa.eu/principles-countries-history/history-eu/1945-59_en) und [Austritt des Vereinigten Königreichs](https://commission.europa.eu/strategy-and-policy/relations-united-kingdom_en).
