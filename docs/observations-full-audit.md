# Quellen- und Auswertungsprüfung für den Gesamtbestand

Die neue geschichtete Stichprobe umfasst 120 außerhalb des ursprünglichen Piloten ausgewählte Urteile beider Gerichte. 112 Quelltexte waren verfügbar, acht fehlten. Geprüft wurden die formalen Erklärungslisten und ausdrücklichen Kostenpassagen sowie bei Nichttreffern die weiteren Erklärungs-Erwähnungen im Kontext. Prozessparteistellung oder ein allgemeiner Verweis auf einen Sitzungsbericht wurden nicht als positiver Nachweis gewertet. Fehlende und kurze Quellen erlauben keine vollständige negative Teilnahmefeststellung.

Version 6 übersah zwei Akteurszuordnungen: Kommission als „Kommission der EG“ (ECLI:EU:C:1978:88) und Griechenland als „hellenische Regierung“ (ECLI:EU:C:2015:826). Falsche positive Zuordnungen wurden in diesen Quellen nicht festgestellt. Nach struktureller Erweiterung der Bezeichnungsregeln stimmen alle verfügbaren Soll-Zuordnungen der Stichprobe mit Version 8 überein. Da diese Fälle anschließend zur Verbesserung dienten, ist dies keine unveränderte externe Genauigkeitsschätzung.

Zusätzlich wurden die Quelltexte von 24 Urteilen aus der Vereinigung der beiden Top-20-Ranglisten (alle Staaten / Mitgliedstaaten zum Urteilsdatum) geprüft. Dabei fehlen in Version 8 noch Schweiz als „Schweizerische Eidgenossenschaft“ (ECLI:EU:C:2011:865), Slowakei als „Slowakische Republik“ im ausdrücklichen Erklärungsabschnitt (ECLI:EU:C:2018:158) sowie die EU-Grundrechteagentur FRA (ECLI:EU:C:2022:491). Die übrigen Akteursmengen sind durch die Quellen gestützt; manche Akteure sind nur in der ergänzenden Kostenpassage nachgewiesen.

Ein konkreter Quelldatenfehler wurde bestätigt: ECLI:EU:C:2007:602 und ECLI:EU:C:2010:504 besitzen denselben vollständigen Quelltext (SHA-256 4d76633624f9ace7fcec1573951571a3b870a1ab47dc27fb7c9ee89fd878394a) und dasselbe Datum 8. September 2010. Der erste Datensatz hat einen widersprüchlichen ECLI-Jahrgang. Im Index bestehen insgesamt 90 Widersprüche zwischen ECLI-Jahr und Entscheidungsjahr. Die vorsichtige Behandlung ist Ausschluss als sichtbarer Quellkonflikt, keine automatische Identitätsumschreibung oder Zusammenführung. Die zwei bereits im Piloten dokumentierten Quellkonflikte bleiben inhaltlich ungeklärt.

Die Auswertungslogik wurde zusätzlich auf Textabdeckung, Ausschluss von Quellkonflikten, historischen Mitgliedschaftszeitraum in Zähler und Nenner, Mehrfachzuordnung von Rechtsgebieten/Vorlagestaaten, unbekannte Herkunft und Nulltrefferstaaten geprüft. Nulltreffer-Mitgliedstaaten wurden zunächst ausgeblendet; dies wurde korrigiert. Geprüfte Quoten beziehen sich auf auswertbare Urteile, nicht auf eine juristisch überprüfte Menge sämtlicher beteiligungsberechtigter Verfahren. Die Verfahrensart ist im vorhandenen Quellfeld nicht zuverlässig befüllt.

Die maschinenlesbare Einzelprüfung steht im privaten Prüfartefakt observations-full-audit.json. Der gesamte Bestand wurde nicht einzeln manuell geprüft.

## Abschlussprüfung

Die finale Version 10 stimmt mit den unabhängig ermittelten Sollmengen der 120er-Stichprobe überein (112 vorhandene Quelltexte, acht fehlende Texte). Die finale Vereinigung beider Top-20-Ranglisten umfasst nach Ausschluss des nachweislichen Quellkonflikts 23 bereits unabhängig geprüfte Quelltexte; es sind keine neuen ungeprüften Top-Einträge hinzugekommen. Auch deren Akteursmengen stimmen überein. Eine zusätzlich geprüfte Rollenverwechslung des Gerichtshofs als Empfänger statt Einreicher von Erklärungen wurde korrigiert.

Der finale Bestand umfasst 25843 Urteile, davon 24121 analysierte Texte und 9527 Urteile mit positivem Nachweis. 91 sichtbare Quellkonflikte liefern keine Beteiligungszahlen. Die Identitäten und Akteursmengen sämtlicher 25843 öffentlichen Belegdateien wurden maschinell geprüft; die Volltextquellen des Gesamtbestands wurden nicht einzeln manuell gelesen.

Validierung: 91 Python-Tests, 13 Node-Tests, Shell-Syntaxprüfung und Browserprüfung aller vier Ansichten mit Filtern und Belegen erfolgreich. Die neue Stichprobe wurde nach den gefundenen Abweichungen zur Verbesserung verwendet; daraus wird keine allgemeine Genauigkeitsquote abgeleitet.
