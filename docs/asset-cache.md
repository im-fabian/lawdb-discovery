# Statische Dateien und Browsercache

`public/index.html` referenziert jede lokale JavaScript- und CSS-Datei mit `?v=` und den ersten zwölf Zeichen ihres SHA-256-Inhaltshashes. Ändert sich eine Datei, erhält sie beim nächsten Veröffentlichen eine neue URL. Damit können ein neu geladenes HTML-Dokument und ältere, bereits gecachte Skripte nicht versehentlich vermischt werden.

Nach Änderungen an JS oder CSS:

```sh
python3 scripts/version-assets.py
python3 scripts/version-assets.py --check
```

Die aktualisierte `index.html` gemeinsam mit den Dateien veröffentlichen. Die Python-Tests prüfen die Versionen gegen die tatsächlichen Inhalte. `--check` ändert keine Dateien und schlägt bei veralteten Versionen fehl.

Für HTML und veränderliche Datenindizes sollte die HTTP-Konfiguration zusätzlich `Cache-Control: no-cache` setzen, damit Browser und Zwischenserver vor der Wiederverwendung revalidieren. Diese Servereinstellung wird hier nicht vorausgesetzt oder durch HTML-Metadaten ersetzt. Inhaltsversionen lösen keine vom Server ausdrücklich veraltete HTML-Auslieferung; ein vorgeschalteter Cache muss dann invalidiert werden. Bereits geöffnete Tabs erhalten neuen Code beim nächsten Laden.
