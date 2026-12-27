# LawDB Discovery

LawDB Discovery macht deutschsprachige Urteile des **EuGH** und des **EuG** durchsuchbar und zeigt, wie sich Themen, Formulierungen und Verfahrensbeteiligungen im Zeitverlauf entwickeln. Die Analyse liest aus LawDB. Der Explorer lädt vorberechnete Dateien und benötigt weder einen eigenen Datenbankzugang noch einen laufenden Python-Dienst.

**Themen oder Textstellen?** Wenn du wissen möchtest, wie häufig ein Thema in Urteilen vorkommt, öffne **Themen** über `#page=themen`. Wenn du nachlesen möchtest, wo innerhalb eines Urteils eine bestimmte Frage auftaucht, wähle **Textstellen** (`#page=passagen`). Auf beiden Seiten erklärt „Wie werden diese Daten ermittelt?“ die Auswertung mit Beispielen.

## Inhaltsverzeichnis

- [Überblick & Gesamtarchitektur](#überblick--gesamtarchitektur)
- [Projektstruktur](#projektstruktur)
- [Voraussetzungen & Installation](#voraussetzungen--installation)
- [Konfiguration & Umgebungsvariablen](#konfiguration--umgebungsvariablen)
- [Betrieb & Pipelines](#betrieb--pipelines)
  - [Monatlicher Hauptlauf (`scripts/monthly.sh`)](#1-monatlicher-hauptlauf-scriptsmonthlysh)
  - [Öffentliche Textstellen (`scripts/passages.sh`)](#2-öffentliche-textstellen-scriptspassagessh)
  - [Beteiligungen von Regierungen und Institutionen (`scripts/observations.sh`)](#3-beteiligungen-von-regierungen-und-institutionen-scriptsobservationssh)
  - [Personen und Gerichte (`scripts/personen.sh`)](#4-personen-und-gerichte-scriptspersonensh)
  - [Privater Abschnittstest / Pilot (`scripts/pilot.sh`)](#5-privater-abschnittstest--pilot-scriptspilotsh)
- [Grafiken für Publikationen (SVG / PNG)](#grafiken-für-publikationen-svg--png)
- [Automatische Ressourcenwahl](#automatische-ressourcenwahl)
- [Methodik & Grenzen der Auswertung](#methodik--grenzen-der-auswertung)
  - [Korpus, Filter & Normalisierung](#korpus-filter--normalisierung)
  - [Themenmodelle & Formulierungen](#themenmodelle--formulierungen)
  - [Statistische Signalprüfung](#statistische-signalprüfung)
  - [Segmentierung, Unterthemen & prozessuale Hinweise](#segmentierung-unterthemen--prozessuale-hinweise)
  - [Beteiligungen & Personen-Metadaten](#beteiligungen--personen-metadaten)
- [Web-Frontend (`public/`)](#web-frontend-public)
- [Wartung, Tests & Fehlerbehebung](#wartung-tests--fehlerbehebung)

---

## Überblick & Gesamtarchitektur

LawDB Discovery trennt strikt zwischen dem **privaten Verarbeitungsbereich** (`~/www/.discovery`, überschreibbar über `DISCOVERY_HOME`) und dem **öffentlichen Webroot** (`public/`). Modelle, Vektordatenbanken und Protokolle bleiben privat. Der Explorer lädt unter anderem Belegtexte und einzelne Urteilspassagen. Für den gesonderten Download von Korpus und Volltexten liegen die Exportdateien außerhalb des Webroots.

```mermaid
flowchart LR
    subgraph DB["LawDB (nur lesend)"]
        T["6 Kerntabellen:<br/>courts · court_cases<br/>court_case_decision<br/>court_decisions<br/>decision_expressions<br/>document_contents"]
        CP["optional:<br/>curia_people"]
    end

    subgraph PRIV["Privater Bereich (~/www/.discovery)"]
        direction TB
        M["Monatslauf<br/>scripts/monthly.sh"]
        P["Textstellen-Pipeline<br/>scripts/passages.sh"]
        O["Beteiligungen<br/>scripts/observations.sh"]
        PE["Personen & Gerichte<br/>scripts/personen.sh"]
        PI["Privater Pilot<br/>scripts/pilot.sh"]
        CACHE[("SQLite Vektor-Cache<br/>embeddings.sqlite / passages.sqlite")]
        MOD[("Eingefrorene Modelle<br/>nmf-v3 / bertopic-v3")]
    end

    subgraph PUB["Webroot (public/data/)"]
        L["latest.json(.gz)<br/>Zeitreihen, Signale, Themenkarte"]
        PS["passages.json +<br/>passages-&lt;hex&gt;/*.json"]
        OB["observations.json +<br/>observations/&lt;VERSION&gt;/"]
        PN["personen.json"]
    end

    subgraph PRIV_OUT["Nur privat (~/www/.discovery/pilot/)"]
        HTML["pilot2.html<br/>auffaellig.csv"]
    end

    T -- "REPEATABLE READ Snapshot" --> M
    T -- "Volltext (--full)" --> P
    T -- "Volltext (Snapshot)" --> O
    T -- "Nur Metadaten" --> PE
    CP -. "optional" .-> PE
    T -- "Stichprobe (--full)" --> PI
    M <--> MOD
    M <--> CACHE
    P <--> CACHE
    M -- "atomarer Tausch" --> L
    P -- "atomarer Tausch" --> PS
    O -- "atomarer Tausch" --> OB
    PE -- "atomarer Tausch" --> PN
    PI --> HTML
    L --> UI["Statischer Browser-Explorer<br/>(public/index.html)"]
    PS --> UI
    OB --> UI
    PN --> UI
```

---

## Projektstruktur

### Repository

| Pfad | Aufgabe |
| --- | --- |
| `scripts/setup.sh` | Legt die `venv` unter `DISCOVERY_HOME` an und installiert die Abhängigkeiten (`--semantic` für Torch/E5/BERTopic). |
| `scripts/monthly.sh` | Monatlicher Hauptlauf: Export → Themenanalyse → Zeitreihen & Signale → Veröffentlichung; ruft anschließend Beteiligungen, Personen und (bei `--scheduled`) die Textstellen-Pipeline auf. |
| `scripts/passages.sh` | Vollständige Textstellen-Pipeline (Vorbereitung, E5-Vektoren, BERTopic, Unterthemen, atomare Veröffentlichung) mit `--resume`-Unterstützung. |
| `scripts/observations.sh` | Aktualisiert den gesamten Urteilsbestand für erklärende Regierungen und Institutionen ohne Themenmodell. |
| `scripts/personen.sh` | Erzeugt unabhängig vom Themenmodell atomar `public/data/personen.json` aus strukturierten Verfahrensmetadaten (ohne Texte). |
| `scripts/pilot.sh` | Einmaliger, strikt privater Abschnittstest über 500 geschichtet gezogene Urteile. |
| `docs/observations.md` | Detaildokumentation zu Betrieb, Zählweise und Qualitätsgrenzen der Regierungs- und Institutionsbeteiligungen. |
| `discovery/config.py` | Liest `LAWDB_*`-Variablen sicher als reinen Text aus `$DISCOVERY_HOME/.env` (keine Shell-Ausführung). |
| `discovery/export.py` | Konsistenter Read-Only-Snapshot deutscher Urteile (bis Stichtag `--through`) als Zstd-komprimierte Parquet-Datei. |
| `discovery/topics.py` | Eingefrorene Themenmodelle für ganze Urteile: TF-IDF/NMF (Standard) oder E5 + BERTopic (`--semantic`), inklusive PCA-Projektion. |
| `discovery/build.py` | N-Gramm-Suche (3–8 Wörter), Quartals-Zeitreihen, Jahresvergleich, Belegauszüge und Veröffentlichung als `latest.json` / `latest.json.gz`. |
| `discovery/signals.py` | Explorative Strukturbruch- und Früherkennungsanalyse (PELT, binomiale Log-Likelihood, Fisher-Test, Bonferroni, Benjamini-Hochberg, Bootstrap). |
| `discovery/clean.py` | Konservative Textbereinigung (HTML, technische Zeilen, Vorspann, EUR-Lex-Navigation), Zeichen-Normalisierung und kanonische Sachgebietsnamen. |
| `discovery/segments.py` | Überschriften- und absatzbewusste Segmentierung (Zielgröße 150–400 Wörter) mit Randnummern-Erkennung per dynamischer Programmierung. |
| `discovery/issues.py` | Acht unabhängige Regex-Regeln zur Markierung prozessualer Fragen mit wörtlichem Textbeleg. |
| `discovery/pilot.py` | Vorbereitung, Encoding und Clustering (optional SVD-Vorschau oder E5 + BERTopic) für den privaten Piloten. |
| `discovery/refine.py` | K-Means-Unterthemen innerhalb bestehender E5-Themen und prozessuale Marker ohne erneutes Laden des Encoders. |
| `discovery/corpus.py` | Festplattengestützte SQLite-Pipeline für alle öffentlichen Textstellen (`prepare`, `embed`, `fit`, `assign`, `refine`, `publish`). |
| `discovery/publish_passages.py` | Streamt die Textstellen in einen kompakten Index (`passages.json`) und versionierte Detail-Shards (`passages-<32hex>/`). |
| `discovery/resources.py` | Liest CPU-Affinität und cgroup-v2-Limits (`cpuset.cpus.effective`, `cpu.max`, `memory.max`) zur Berechnung von Worker- und Thread-Zahlen. |
| `public/` | Statischer Explorer, generierte Daten in `data/` und PHP-Endpunkte für den Quelldatei-Download. |
| `tests/` | Python-Tests für die Analyse und Node.js-Tests für die Oberfläche und Grafikexporte. |

### Persistentes Arbeitsverzeichnis (`~/www/.discovery`)

| Pfad | Inhalt | Aufbewahrung |
| --- | --- | --- |
| `.env` | Zugangsdaten (`chmod 600`) | Dauerhaft |
| `venv/` | Isolierte Python-Umgebung | Dauerhaft (bei Python-Upgrade neu anlegen) |
| `job.lock` | Globale `flock`-Sperre für alle Jobs | Dauerhaft |
| `cache/` | pip-, Hugging-Face-, Numba- und Matplotlib-Caches | Dauerhaft |
| `models/` | Eingefrorene Themenmodelle (`nmf-v3-*.joblib`, `bertopic-v3.joblib`) und `embeddings.sqlite` | Dauerhaft |
| `data/current-run/` | Temporäres Scratch-Verzeichnis des Monatslaufs | Nach Lauf automatisch gelöscht |
| `passages/passages.sqlite` | E5-Vektoren nach Text-/Modellschlüssel (ohne Rohtexte) | Dauerhaft (veraltete Schlüssel werden bereinigt) |
| `passages/work/` | Temporärer Arbeitsstand inkl. `ready`-Marker für `--resume` | Nach erfolgreichem Abschluss gelöscht |
| `pilot/` | `run.log`, `auffaellig.csv` und fertige `pilot2.html` | Rohdaten werden entfernt; Berichtsdateien bleiben |
| `logs/` | `latest.log`, `passages.log` und `personen.log` | Dauerhaft (jeweils letzter Lauf) |

---

## Voraussetzungen & Installation

Das Zielsystem ist **Debian 12** mit **Python 3.11**, `pip`, `venv` und `flock`. Für die Frontend-Exporttests wird zusätzlich **Node.js** benötigt (ohne zusätzliche Pakete). Der Git-Checkout liegt unter `~/htdocs/git`; **ausschließlich `public/`** darf über den Webserver ausgeliefert werden.

### Schritt-für-Schritt-Einrichtung

```sh
# 1. Umgebung und Abhängigkeiten installieren
#    Ohne Flag: nur Basis-Pakete (TF-IDF + NMF)
#    Mit --semantic: zusätzlich CPU-Build von PyTorch, BERTopic, E5, UMAP, HDBSCAN
scripts/setup.sh --semantic

# 2. Datenbankzugang konfigurieren und schützen
nano ~/www/.discovery/.env
chmod 600 ~/www/.discovery/.env

# 3. Unit-Tests ausführen
~/www/.discovery/venv/bin/python -m unittest discover
node --test tests/*.test.cjs

# 4. Ersten Monatslauf starten
scripts/monthly.sh
```

### Abhängigkeitspakete

- **`requirements.txt`** (Basis): `duckdb`, `pyarrow`, `pymysql`, `numpy`, `scipy`, `ruptures`, `scikit-learn`.
- **`requirements-semantic.txt`** (optional, Debian 12 / CPython 3.11 / `x86_64` CPU-Build ohne CUDA): `torch` (CPU), `bertopic`, `sentence-transformers`, `umap-learn`, `hdbscan`.

---

## Konfiguration & Umgebungsvariablen

### Datei `~/www/.discovery/.env`

Jede Zeile hat das Format `SCHLUESSEL=Wert`. Äußere einfache oder doppelte Anführungszeichen werden entfernt. Die Datei wird ausschließlich als Text geparst und niemals als Shell-Code ausgeführt.

| Schlüssel | Pflicht | Standard | Beschreibung |
| --- | --- | --- | --- |
| `LAWDB_PASSWORD` | **Ja** | – | Passwort für den lesenden Datenbankbenutzer |
| `LAWDB_HOST` | Nein | `mysql_db` | Hostname des MariaDB-/MySQL-Servers |
| `LAWDB_DATABASE` | Nein | `lawdb-eu_db` | Name der LawDB-Datenbank |
| `LAWDB_USER` | Nein | `lawdb_discovery_ro` | Benutzername mit ausschließlich `SELECT`-Rechten |

**Erforderliche `SELECT`-Berechtigungen:**
- Kerntabellen (6): `courts`, `court_cases`, `court_case_decision`, `court_decisions`, `decision_expressions`, `document_contents`.
- Optional für **Personen und Gerichte**: `curia_people` (ermöglicht Nationalitäten und zentral gepflegte Namen; fehlt die Tabelle oder die Berechtigung, nutzt der Export die Namen aus den Verfahrensmetadaten, loggt eine Warnung und lässt Nationalitäten leer).

### Prozessvariablen (zur Laufzeit)

| Variable | Standard | Wirkung |
| --- | --- | --- |
| `DISCOVERY_HOME` | `~/www/.discovery` | Überschreibt das private Arbeitsverzeichnis. |
| `DISCOVERY_PUBLIC` | `<repo>/public/data` | Zielverzeichnis für veröffentlichte Dateien (praktisch für private Vorschau-Läufe). |
| `DISCOVERY_SEMANTIC` | `0` | Bei `1` nutzt `monthly.sh` E5 + BERTopic statt TF-IDF + NMF. |

---

## Betrieb & Pipelines

Alle Produktivskripte nutzen dieselbe Dateisperre (`$DISCOVERY_HOME/job.lock`), sodass pro Umgebung **höchstens ein Job gleichzeitig** läuft (andernfalls Exit-Code `75`).

### 1. Monatlicher Hauptlauf (`scripts/monthly.sh`)

```mermaid
flowchart TD
    A["Start: scripts/monthly.sh [--scheduled]"] --> B{"Bei --scheduled:<br/>Berlin-Stunde == 03?"}
    B -- Nein --> Z["Überspringen (Exit 0)"]
    B -- Ja --> C["Lock job.lock holen &<br/>Scratch-Ordner data/current-run anlegen"]
    C --> D["discovery.export<br/>bis gestern (Europe/Berlin)"]
    D --> E["LAWDB_PASSWORD aus Umgebung entfernen"]
    E --> F{"DISCOVERY_SEMANTIC == 1?"}
    F -- Nein --> G["discovery.topics (TF-IDF + NMF)"]
    F -- Ja --> H["discovery.topics --semantic<br/>(E5-Subprozess + BERTopic)"]
    G --> I["discovery.build<br/>N-Gramme, Zeitreihen, Signale, Belege"]
    H --> I
    I --> J["Atomare Veröffentlichung:<br/>latest.json.gz & latest.json"]
    J --> K["Korpus für Downloads hinterlegen"]
    K --> P["Lock freigeben, personen.sh und observations.sh ausführen"]
    P --> L{"--scheduled gesetzt?"}
    L -- Ja --> M["scripts/passages.sh starten"]
    L -- Nein --> N["Fertig (logs/latest.log)"]
```

**Typische Aufrufe:**

```sh
# Regulärer Lauf (TF-IDF + NMF)
scripts/monthly.sh

# Semantischer Lauf mit E5 + BERTopic (erster Lauf lädt Modell in Hugging-Face-Cache)
DISCOVERY_SEMANTIC=1 scripts/monthly.sh

# Privater Testlauf ohne Überschreiben des Live-Webroots
DISCOVERY_PUBLIC="$HOME/www/.discovery/preview" scripts/monthly.sh
```

**Crontab (UTC-Server → am 5. Kalendertag um 03:00 Uhr `Europe/Berlin`):**

Die Prüfung `$(TZ=Europe/Berlin date +%H) != 03` im Skript berücksichtigt Winter- und Sommerzeit automatisch und überspringt jeweils die andere Stunde.

```cron
0 1,2 5 * * $HOME/htdocs/git/scripts/monthly.sh --scheduled
```

**Garantien:**
- Bei einem Abbruch vor der Veröffentlichung bleibt die bisherige Ausgabe unter `public/data/` unverändert erhalten.
- Das Passwort (`LAWDB_PASSWORD`) wird unmittelbar nach dem Export aus der Prozessumgebung entfernt.
- Es gibt kein Ausgabenarchiv: Nach Veröffentlichung werden ältere Monatsdateien (`YYYY-MM.json(.gz)`, `archive.json`) automatisch entfernt.

---

### 2. Öffentliche Textstellen (`scripts/passages.sh`)

Diese Pipeline läuft bei `--scheduled` automatisch im Anschluss an `monthly.sh` (mit eigenem Lock `passages/lock` sowie globalem `job.lock`). Sie setzt die **semantische venv** und ein **lokal im Cache vorhandenes E5-Modell** (`HF_HUB_OFFLINE=1`) voraus.

```mermaid
flowchart TD
    S["Start: scripts/passages.sh [--resume]"] --> R{"--resume?"}
    R -- Nein --> E1["export.py --full<br/>Volltexte bis gestern"]
    E1 --> P1["corpus.py prepare<br/>Bereinigen, Segmentieren, 8 Marker<br/>→ blocks.sqlite"]
    P1 --> RM["raw.parquet sofort löschen &<br/>ready-Marker setzen"]
    R -- Ja --> CHK["Prüfe passages/work/ready"]
    RM --> EMB
    CHK --> EMB["corpus.py embed<br/>E5-Vektoren (64er-Batches → passages.sqlite)<br/>Dynamische Ressourcenprüfung je 1.024 Blöcke"]
    EMB --> FIT["corpus.py fit<br/>BERTopic auf bis zu 16.000<br/>eindeutigen Texten (SHA-256-Sortierung)"]
    FIT --> ASG["corpus.py assign<br/>Rest per 5-NN-Mehrheitsvotum<br/>(≥ 3/5 & ≥ unteres Dezil)"]
    ASG --> REF["corpus.py refine<br/>K-Means-Unterthemen je Oberthema"]
    REF --> PUB["corpus.py publish<br/>Konsistenzprüfung → atomarer Tausch<br/>passages.json + passages-&lt;hex&gt;/"]
    PUB --> CLN["Veraltete Vektorschlüssel &<br/>passages/work/ löschen"]
```

**Typische Aufrufe:**

```sh
# Manueller Hintergrundlauf
nohup scripts/passages.sh </dev/null >/dev/null 2>&1 &

# Fortschritt beobachten
tail -f ~/www/.discovery/logs/passages.log

# Nach Abbruch oder Container-Neustart fortsetzen (wenn passages/work/ready existiert)
nohup scripts/passages.sh --resume </dev/null >/dev/null 2>&1 &
```

**Wichtige Eigenschaften:**
- **Resumability:** Nur der Hauptprozess schreibt Vektoren und löscht die entsprechenden `pending`-Einträge innerhalb einer gemeinsamen SQLite-Transaktion. Ein Neustart mit `--resume` überspringt bereits berechnete Blöcke.
- **Speicherschutz:** `raw.parquet` wird direkt nach der Segmentierung gelöscht. `passages.sqlite` enthält ausschließlich Textschlüssel und Vektoren, keine Rohtexte.
- **Atomare Veröffentlichung:** Vor dem Umschalten werden beide Gerichte, Themenkonsistenz, Unterthemen-Präfixe und vollständige Blockabdeckung geprüft. Danach werden alte `passages-<hex>`-Ordner entfernt.

---

### 3. Beteiligungen von Regierungen und Institutionen (`scripts/observations.sh`)

`scripts/observations.sh` aktualisiert den gesamten Urteilsbestand **ohne Themenmodell** und wird vom bestehenden Monatslauf automatisch aufgerufen. Der Bereich **„Beteiligungen“** zeigt:

- Urteile mit den meisten erklärenden Regierungen
- die Zahl der Urteile je Akteur
- Beteiligungen nach amtlichem Rechtsgebiet
- je Regierung die Herkunft der Vorlageverfahren

Filter, Bezugsgrößen, CSV-Downloads und wörtliche Belege gehören zu jeder Auswertung. Ein gemeinsames Urteil verbundener Rechtssachen zählt einmal; ausgewertet wird die deutsche Textfassung. Quellkonflikte werden sichtbar ausgeschlossen; fehlende Treffer belegen keine Nichtbeteiligung.

Ausführliche Details zu Betrieb, Zählweise, Quarantäne-Regeln und Qualitätsgrenzen stehen in [docs/observations.md](docs/observations.md).

---

### 4. Personen und Gerichte (`scripts/personen.sh`)

`scripts/personen.sh` erzeugt **unabhängig vom Themenmodell** atomar `public/data/personen.json` und wird ebenfalls im Monatslauf aufgerufen. Ein erneuter Lauf genügt, um nachgelieferte Verfahrensmetadaten sichtbar zu machen.

- **Datenbasis:** Ausschließlich Urteilsdatum, Gericht, ECLI zur Duplikatkontrolle und strukturierte Metadaten der verknüpften Verfahren. **Texte werden weder gelesen noch veröffentlicht.**
- **Log & Ziel:** Das Laufprotokoll liegt unter `$DISCOVERY_HOME/logs/personen.log` (standardmäßig `~/www/.discovery/logs/personen.log`). `DISCOVERY_PUBLIC` bestimmt das Ausgabeverzeichnis.
- **Abwärtskompatibilität:** Eine ältere Datenbank ohne die Spalte `advocate_generals` verwendet die einzelnen oder durch Leerzeichen getrennten Legacy-Codes; ein gemeinsamer Anzeigename mehrerer Generalanwälte wird dabei keinem einzelnen zugeschrieben.
- **Fehlertoleranz:** Fehlende Kerndatenfelder oder andere Datenbankfehler brechen die Veröffentlichung ab; die bisherige `personen.json` bleibt erhalten.

---

### 5. Privater Abschnittstest / Pilot (`scripts/pilot.sh`)

Der Pilot ist ein **einmaliger, strikt privater Prüflauf** und verändert weder den Monatslauf noch öffentliche Daten.

```mermaid
flowchart LR
    A["export.py --full"] --> B["pilot.py prepare<br/>500 Fälle (Gericht × Jahrzehnt)<br/>C-1/54 & C-526/24 vorrangig"]
    B --> C["pilot.py encode<br/>E5 + SQLite-Cache"]
    C --> D["pilot.py cluster<br/>BERTopic (UMAP + HDBSCAN)<br/>→ review.html"]
    D --> E["discovery.refine<br/>K-Means-Unterthemen &<br/>8 prozessuale Marker → pilot2.html"]
    B -. "optional lokal" .-> P["pilot.py preview<br/>TF-IDF + SVD → preview.html"]
```

```sh
# Vollständigen privaten Piloten starten
nohup scripts/pilot.sh </dev/null >/dev/null 2>&1 &

# Vorhandene E5-Zuordnungen ohne erneutes Encoding neu verfeinern
~/www/.discovery/venv/bin/python -m discovery.refine "$HOME/www/.discovery/pilot"
```

Ausgaben unter `~/www/.discovery/pilot/`:
- `run.log` – Status und Laufzeiten
- `auffaellig.csv` – Liste auffälliger Volltexte (z. B. `≥ 100` Zeichen mit `< 1 %` Leerzeichen)
- `pilot2.html` – eigenständige, private Prüfdatei mit Urteilsauszügen und Filterfunktion (Bewertungen vor dem Schließen des Tabs als JSON exportieren)

> **Hinweis:** `pilot.py` verweigert ausdrücklich Ausgabepfade innerhalb von `public/`. Rohdaten (`raw.parquet`, `sample.json`, `vectors.npz`) und Zwischenberichte (`preview.html`, `review.html`) werden nach Abschluss automatisch entfernt.

---

## Grafiken für Publikationen (SVG / PNG)

Die Quartalsansicht bietet neben CSV auch Downloads als **SVG** und **PNG**. Beide Dateien enthalten Gericht, Art der Zeitreihe, gegebenenfalls Rechtsgebiet, Titel, Trefferzahl, Bezugsgröße, Gesamtanteil, Quartalsgrafik, Legende, Quelle und Datenstand. Die grüne Quartalsnavigation und der Auswahlzeiger werden nicht exportiert. Die Zeitreihe und die Signalmarkierungen entsprechen der geöffneten Ansicht; fehlende Bezugsgrößen bleiben als Lücken sichtbar.

| Format | Spezifikation |
| --- | --- |
| **SVG** | Eigenständige Vektorgrafik mit **180 mm** Breite, weißer Hintergrund, Höhe passt sich dem Titel an. |
| **PNG** | Gleiche Druckbreite (**180 mm**) mit **300 dpi** (**2126 Pixel** breit, inkl. Auflösungsmetadaten), weißer Hintergrund. |

Die Vorschau liegt unter `/export-demo.html`. Sie verwendet veröffentlichte Daten aus `data/latest.json`; sind diese nicht verfügbar, zeigt sie ausdrücklich als **DEMO** gekennzeichnete illustrative Werte (keine empirischen Ergebnisse).

```sh
# Exporttests (Node.js, keine zusätzlichen Pakete erforderlich)
node --test tests/*.test.cjs
```

---

## Automatische Ressourcenwahl

`discovery/resources.py` bestimmt beim Start – und im E5-Vollauf erneut **nach jeweils 1.024 Textstellen** – die verfügbaren Ressourcen anhand von:
1. CPU-Affinität des Prozesses (`os.sched_getaffinity(0)`)
2. cgroup-v2-Limits: `cpuset.cpus.effective`, `cpu.max` und `memory.max`

Daraus berechnet der Plan die parallelen E5-Prozesse und Threads (mit **512 MiB Reserve** und **3 GiB pro Worker**, da der gemessene Spitzenbedarf ca. 2,44 GiB je E5-Prozess beträgt):

$$\text{workers} = \max\!\left(1,\; \min\!\left(\left\lfloor\frac{\text{CPUs}}{4}\right\rfloor,\; \left\lfloor\frac{\text{RAM} - 0{,}5\text{ GiB}}{3\text{ GiB}}\right\rfloor\right)\right), \qquad \text{threads} = \left\lfloor\frac{\text{CPUs}}{\text{workers}}\right\rfloor$$

| Verfügbare Ressourcen | Worker-Prozesse | Threads je Worker |
| --- | --- | --- |
| 4 vCPUs, 4 GiB RAM | 1 | 4 |
| 8 vCPUs, 8 GiB RAM | 2 | 4 |
| 12 vCPUs, 12 GiB RAM | 3 | 4 |
| 16 vCPUs, 16 GiB RAM | 4 | 4 |

Ändern sich die Container-Limits während des Laufs, startet `corpus.py embed` den Prozesspool automatisch mit der neuen Aufteilung neu. Das numerische Ergebnis bleibt davon unberührt.

---

## Methodik & Grenzen der Auswertung

### Korpus, Filter & Normalisierung

- **Eindeutigkeit & Umfang:** Urteile werden nach ECLI oder interner ID auf Duplikate geprüft. Nur Urteilstypen `ARRET`, `ARRET_DR`, `ARRET_NP`, `ARRET_EXT`, `JUDG` und `JUDGMENT` fließen ein (`ARRET_REF` ist ausgeschlossen). Verbundene Verfahren zählen einmal mit allen Rechtsgebieten.
- **Fehlende Texte & Verweise:** Für die Textanalyse gilt keine Mindestlänge. Fehlende Texte und reine Verweise zählen in den Gesamt- und Rechtsgebietszahlen mit; Auszüge und Tenor bleiben nutzbar.
- **Rechtschreib-Normalisierung:** In Suche und Statistik werden `ß`/`ẞ` und `ss` (in der Textstellen-Analyse zusätzlich Umlaute `ä/ö/ü` ↔ `ae/oe/ue`) gleich behandelt. Der E5-Encoder liest jedoch deutsche Originalschreibweisen, und angezeigte Belege bleiben unverändert.
- **Kanonische Sachgebiete:** Historische Namensvarianten werden über ihren Code vereinheitlicht (z. B. `TRAN.IAPA` → *Ausgleichs- und Unterstützungsleistungen für Flug- und Fahrgäste*). Die Quellnamen bleiben in den Pilotergebnissen erhalten.
- **Entscheidungsgründe (Monatslauf):** Die Trennung beruht auf Überschriften (`reasons`, `partial`, `operative`, `unsegmented`). Wo sie scheitert, bleibt der verfügbare Text ausdrücklich gekennzeichnet erhalten.

### Themenmodelle & Formulierungen

| Verfahren | Referenzmodell | Zuordnung je Urteil / Block |
| --- | --- | --- |
| **TF-IDF + NMF** (Standard) | Bis zu 5.000 deterministisch gewählte Urteile (SHA-256), bis zu 36 Themen (`VERSION = "v3"`) | Bis zu 2 Themen (Gewicht `≥ 45 %` des stärksten Themas) |
| **E5 + BERTopic** (`--semantic`) | `intfloat/multilingual-e5-base`, 3 Textausschnitte à 1.100 Zeichen gemittelt, UMAP + BERTopic | Nächstes Themenzentrum (Kosinusähnlichkeit) |
| **Textstellen-BERTopic** (`passages.sh`) | Bis zu 16.000 eindeutige Textblöcke (Tokenfenster bis 480 Tokens gemittelt) | Training direkt; Rest per 5-NN-Mehrheit (`≥ 3/5` und `≥` unteres Dezil), sonst `-1` |

- **PCA-Themenkarte:** Die 2D-Projektion für den Browser wird pro Ausgabe neu berechnet und getrennt von den eingefrorenen Themenmodellen gespeichert.
#### Formulierungskatalog ab Version 2

EuGH und EuG erhalten jeweils eigene Kataloge für **erkannte Gründe** und **Volltexte**. Pro Kombination werden alle auswertbaren Dokumente ohne Längenlimit durchsucht. Nur die Spalte `text` dient weiterhin als Grundlage für die Themenanalyse.

- `reasons_text` enthält nur Auszüge mit erkannter Überschrift der Gründe. Die Segmentierung behält Abschnitte zu Gründen, Zulässigkeit und Zuständigkeit. Erkennbares Parteivorbringen, Sachverhalt, Rechtsrahmen, Kosten und Tenor entfallen. Zitate und indirekte Rede bleiben möglich. Leere Ergebnisse zählen nicht zum Nenner.
- `full_text` enthält den gesamten verfügbaren deutschen Text einschließlich Rubrum und Tenor. Fehlende Texte und bloße Verweise bleiben leer. Pro Quartal zählen Trefferurteile je Textgrundlage genau einmal. Die Abdeckung bezieht sich auf alle Urteile derselben Gruppe.
- `discovery/phrases.py` zerlegt den Text in Folgen von 3 bis 8 Tokens. Führende Randnummern entfallen, Ziffernfolgen werden zu `#`, bekannte Abkürzungen wie Art. und Abs. unterbrechen die Folge nicht. Casefolding vereinheitlicht Großschreibung und ß/ss. Die Belege verwenden Originalpositionen. Filter schließen bestimmte offene Endungen und reine Funktionswort- oder Zitierfolgen aus.
- Komprimierte Partitionen im privaten Arbeitsverzeichnis gruppieren nach den ersten drei Tokens. Erst nach vollständiger Dokumentzählung werden sortierte Listen zusammengeführt. Reihenfolge und Hashkollisionen beeinflussen die Zählung nicht.
- Je Gericht und Textgrundlage werden bis zu 8 kuratierte, 150 insgesamt häufige und je 50 zusätzliche jüngere und ältere Wendungen aufgenommen. Das jüngere Fenster umfasst das Stichtagsjahr und vier Vorjahre. Mindestens fünf Urteile im jeweiligen Fenster sind erforderlich. Bei Gleichstand haben längere Folgen Vorrang, danach entscheidet die alphabetische Reihenfolge. Zusammenhängende Teilfolgen werden bei mindestens 90 % Überdeckung der Trefferurteile zusammengefasst.
- Frühere Einträge derselben Version bleiben im Katalog. Nur `general` und `curated` werden auf Signale geprüft. `recent`, `historic` und `retained` bleiben wegen der zeitabhängigen Auswahl deskriptiv.
- **Detailreihen:** Für Rechtsgebiete ab **150 Urteilen** werden bis zu **8 Themen** und **12 Formulierungen je Textgrundlage** mit jeweils mindestens **5 Treffern** erstellt.

#### Formulierungen aus dem Download reproduzieren

Der Monatslauf ergänzt vor der Komprimierung in genau einer Zeile je Gericht die JSON-Spalte `phrase_catalog` mit Stichtag, Version und Auswahlgrund jeder Wendung in `reasons` und `all`. Bei der Wiederholung verwendet der Build diesen Katalog und prüft den Stichtag. Für die Formulierungsreihen sind keine Themenmodelle erforderlich. In einem leeren Arbeitsverzeichnis mit installiertem Projekt lässt sich die Auswertung so wiederholen.

```bash
gzip -dc lawdb-discovery-corpus.parquet.gz > corpus.parquet
printf '%s' '{"topics":{},"model":"Nur Formulierungen"}' > topics.json
through=$(python -c 'import json, pyarrow.parquet as pq; print(next(json.loads(v)["asof"] for v in pq.read_table("corpus.parquet",columns=["phrase_catalog"])["phrase_catalog"].to_pylist() if v))')
python -m discovery.build corpus.parquet topics.json replay "$through"
```

In `replay/latest.json` die Reihen mit `type == "Formulierung"` vergleichen. Für die übrigen Ansichten, insbesondere Themen und Karte, werden die ursprünglichen Modellzuordnungen benötigt. Der separate Volltextexport der Textstellenanalyse bleibt unverändert.

### Statistische Signalprüfung

Die Prüfung (`discovery/signals.py`) betrachtet ausschließlich **abgeschlossene Kalenderquartale**:

```mermaid
flowchart TD
    Q["Quartalsreihe: (gesamt, auswertbar, treffer)"] --> COV{"Abdeckung ≥ 80 %?<br/>(5 × auswertbar ≥ 4 × gesamt)"}
    COV -- Nein --> BRK["Reihe unterbrechen<br/>(nie über Lücken verbinden)"]
    COV -- Ja --> E["Frühes Signal:<br/>≥ 16 Quartale? Letzte 4 vs. 12 davor"]
    COV -- Ja --> H["Historische Brüche:<br/>Zusammenhängende Läufe ≥ 8 aktive Quartale,<br/>n ≥ 60, h ∉ {0, n}"]
    H --> BIC{"BIC-Verbesserung ><br/>log(n)?"}
    BIC -- Nein --> NONE["Kein Kandidat"]
    BIC -- Ja --> PELT["PELT (binomiale Log-Likelihood,<br/>min_size=4, jump=1)"]
    PELT --> FISH["Exakter Fisher-Test<br/>(≥ 4 aktive Quartale & ≥ 30 Fälle/Seite)"]
    E --> FISH
    FISH --> CORR["Bonferroni für Bruchsuche<br/>BH je Testgruppe, BY zum Vergleich"]
    CORR --> BS["Historisch: q ≤ 0,05 &<br/>500 Bootstrap-Läufe, Stabilität ≥ 0,80 (±2 Q.)"]
    CORR --> ES["Früh: q ≤ 0,10<br/>(kein Bootstrap; durch nahen Bruch unterdrückt)"]
```

Für einen Block der Länge L gibt es L − 7 mögliche Einzelbrüche. Bei mehreren Brüchen zählt der Fisher-Test lokale Tripel aus linker Grenze, Schnitt und rechter Grenze. Bei vier Quartalen Mindestabstand sind dies höchstens C(L − 5, 3) Tripel. Der zusätzliche Faktor 2 × Blockzahl berücksichtigt beide Sucharten und alle Blöcke. Der frühe Vergleich hat einen festen Schnitt.

**Zeitliche Stabilität des Strukturbruchs**

Der parametrische Bootstrap simuliert den ganzen zusammenhängenden Block mit den geschätzten Segmentanteilen und festen Quartalsumfängen. PELT segmentiert 500-mal neu. Mindestens 400 Läufe müssen eine Grenze innerhalb von ±2 Quartalen mit jeweils mindestens vier aktiven Quartalen und 30 Beobachtungen pro Seite liefern. Fisher-Test und Mehrfachkorrektur werden im Bootstrap nicht wiederholt. Bei 470 Treffern in 500 Simulationen beträgt die zeitliche Stabilität 94 %. Sie beschreibt die Robustheit der zeitlichen Einordnung unter den Modellannahmen. Daraus lässt sich keine Wahrscheinlichkeit für einen Wandel der Rechtsprechung ableiten.

BH bestimmt die Anzeige, BY dient als strengere Sensitivitätsanalyse. Die Rangbildung verwendet das Minimum je Reihe, getrennt nach Gericht, Signalart und Testgruppe (Gründe, Volltexte, übrige Reihen). Ausgesiebte Reihen gehen mit 1 ein. Für einzelne Brüche folgt daraus keine Garantie über die Fehlerquote. Das deskriptive 95-%-Intervall nach Newcombe mit Wilson-Grenzen beschreibt die Änderung in Prozentpunkten bei festen Intervallen und berücksichtigt die nachträgliche Auswahl der Zeiträume nicht.

- **Interpretation:** Die Auswahl ist explorativ. Unterschiede in der Fallzusammensetzung, Übersetzungspraxis oder Datenabdeckung können statistische Signale erklären. Textbelege sind kurze Ausschnitte und erlauben keine automatische Aussage über dogmatische Änderungen.

### Segmentierung, Unterthemen & prozessuale Hinweise

- **Segmentierung (`segments.py`):** Überschriftengrenzen haben Vorrang vor der Zielgröße von **150 bis 400 Wörtern**; kürzere Abschnitte bleiben erhalten. Trennungen bevorzugen in dieser Reihenfolge Randnummern, Zeilenumbrüche und Satzenden. Kosten und Tenor bleiben nachlesbar, werden aber nicht geclustert.
- **Unterthemen (`refine.py`):** Ab **50 Blöcken** und **3 Urteilen** innerhalb eines E5-Oberthemas sucht K-Means nach Gruppen mit ähnlichem Wortgebrauch (TF-IDF nur aus Wörtern in `≥ 2` Urteilen; jedes Urteil hat dasselbe Gesamtgewicht). Eine Untergruppe wird behalten, wenn sie mindestens **6 Blöcke** mit Kosinusähnlichkeit `≥ 0,15` und **3 Urteile** umfasst und mindestens **2 Gruppen** bestehen bleiben.
- **Prozessuale Marker (`issues.py`):** Acht unabhängige Regeln suchen in Überschriften und Text nach Erwähnungen mit wörtlichem Beleg:
  *Zuständigkeit*, *Zulässigkeit*, *Beweislast*, *Rechtliches Gehör*, *Rechtsschutzinteresse*, *Klagebefugnis*, *Verteidigungsrechte*, *Rechtskraft*.
  > Ein Treffer schließt Parteivortrag, Normzitate und fremde Entscheidungen ein. Er belegt weder eine gerichtliche Prüfung noch deren Ergebnis.

### Beteiligungen & Personen-Metadaten

- **Beteiligungen (`observations.sh`):** Gezählt werden formale Erklärungslisten und ausdrücklich zugeordnete Kostenformeln – bloße Parteistellung oder Streithelferstatus gelten nicht als Erklärungsnachweis. Bekannte Quellkonflikte werden gezielt per ECLI und SHA-256 als `source_conflict` quarantänisiert (Details in [docs/observations.md](docs/observations.md)).
- **Personen und Gerichte (`personen.sh`):**
  - Gezählt werden Urteile bis einschließlich gestern (`Europe/Berlin`) anhand des Entscheidungsjahrs. Verbundene Rechtssachen zählen je Zuordnung einmal; Mehrfachzuordnungen (Vorlagegerichte, Staaten, Kammern, Berichterstatter, Generalanwälte) können Summen über die Urteilszahl bzw. über 100 % heben.
  - Ein Gericht wird anhand von Name und Staat zusammengeführt (ohne automatische Bereinigung von Schreibvarianten außer Leerzeichen und Groß-/Kleinschreibung).
  - Die Quelle enthält **Verfahrensmetadaten**: Sie belegen nicht zwingend die Besetzung jedes einzelnen Urteils. Fehlwerte bleiben im Nenner der Abdeckung. Nationalitäten stammen ausschließlich aus `curia_people` und werden nicht aus Namen erschlossen.
  - In den Jahresgrafiken sind Richter und Generalanwälte chronologisch nach ihrem ersten, dann letzten erfassten Falljahr im gefilterten Zeitraum geordnet (keine geprüften Amtszeiten). Die Farbe jeder Zuordnung bleibt bei Filter- und Jahreswechseln gleich; die Spalte „Zuordnung“ bleibt beim Scrollen sichtbar.
  - Die zweite Rechtsgebietstabelle kehrt den Vergleich um: Ein separat gewähltes Rechtsgebiet zeigt Berichterstatter, Generalanwälte oder Kammern nach Urteilszahl (Gericht und Jahresgrenzen gelten weiter; die obere Rechtsgebietauswahl schränkt diese Tabelle nicht zusätzlich ein). Fehlende Rollenangaben werden separat ausgewiesen.

---

## Web-Frontend (`public/`)

Der Server übernimmt das Repository automatisch nach `~/htdocs/git`. Der Webroot ist `~/htdocs/git/public`. Die generierten Daten unter `public/data/` sind von Git ausgeschlossen. Änderungen an Hilfetexten brauchen keinen neuen Analyselauf.

Die Oberfläche (`public/index.html`) arbeitet mit statischen Dateien. `latest.json.gz` wird im Browser direkt per `DecompressionStream` entpackt (mit Fallback auf `latest.json`).

| Tab | Funktion |
| --- | --- |
| **Überblick** | Neueste frühe Signale und historische Strukturbrüche mit Filter nach Gericht, Rechtsgebiet, Suchbegriff, Art, Richtung und Jahr. |
| **Themen** | Automatische Themen und CURIA-Rechtsgebiete inkl. interaktiver 2D-Themenlandkarte (Canvas, Maus & Tastatur). |
| **Textstellen** | Wird automatisch eingeblendet, sobald `data/passages.json` vorhanden ist. Lädt Detailtexte bei Bedarf aus den versionierten Shards nach. |
| **Beteiligungen** | Erklärende Regierungen und Institutionen, Rechtsgebiete, Herkunft der Vorlageverfahren, CSV-Downloads und Belegpassagen. |
| **Personen und Gerichte** | Berichterstatter, Generalanwälte, Kammern, Vorlagegerichte und Staaten inkl. umgekehrter Rechtsgebietstabelle (`data/personen.json`). |
| **Strukturbrüche** | Fokussierte Ansicht auf statistisch stabile historische Brüche (`q ≤ 0,05`, Bootstrap `≥ 0,80`). |
| **Sprache** | Zeitverlauf charakteristischer Wortfolgen (3–8 Wörter); Mehrfachnennungen je Urteil zählen einmal. |
| **Jahresvergleich** | Entwicklung der Urteilszahlen von EuGH und EuG nach Jahr, Rechtsgebiet oder Thema. |
| **Korpus & Methodik** | Abdeckungsstatistik je Gericht und Jahr, Segmentierungsübersicht sowie Kurzbeschreibung von Modell und Testverfahren. |

---

### Zählweise und Hilfetexte

- **Themen** – Eine Zeitreihe zählt jedes Urteil je Thema einmal. Die Bezugsgröße sind Urteile mit auswertbarem Text. Bei Rechtsgebietsreihen zählen dagegen Urteile mit mindestens einer Rechtsgebietsangabe als Grundlage. Die Karte zeigt je Urteil nur die erste Themenzuordnung. Deshalb kann ein zweites Thema in der Reihe erscheinen und auf der Karte fehlen.
- **Textstellen** – Vier passende Abschnitte in zwei Urteilen ergeben vier Fundstellen und zwei Treffer für die Jahresgrafik. Gericht und Rechtsgebiet begrenzen die Vergleichsgruppe auf untersuchte Urteile mit Textstellen. Die Themenbreite bezieht sich auf die gesamte Ausgabe. Die Suche prüft Metadaten und Bezeichnungen, keine Volltexte.
- **Pflege** – In `public/discovery.js` ordnet `pageMethods` den Seiten ihre Hilfetexte zu. Bei Änderungen an `topics.py` oder `build.py` die Erklärung in `topicsMethod()` prüfen. Bei Änderungen an Segmentierung, Zuordnung, prozessualen Hinweisen oder Filtern `passagesMethod()` mit `segments.py`, `corpus.py`, `issues.py` und `public/passagen.js` abgleichen.

### Quelldateien

Der separate Download über `public/quelldatei.php` und `public/download.php` benötigt PHP und die Mailkonfiguration (Vorlage `.env.mail.example`). Die Analyse legt die Dateien standardmäßig unter `$DISCOVERY_HOME/exports` ab. Bei einem abweichenden Verzeichnis `DISCOVERY_EXPORTS_DIR` für die Skripte und PHP auf denselben privaten Pfad setzen.

## Wartung, Tests & Fehlerbehebung

### Änderungen an JavaScript und CSS

Nach einer Änderung `python3 scripts/version-assets.py` ausführen und die aktualisierte `public/index.html` zusammen mit den geänderten Dateien committen. Die Versionsangaben in den URLs ergeben sich aus dem Dateiinhalt. Mit `python3 scripts/version-assets.py --check` lässt sich der Stand ohne Änderungen prüfen.

### Tests ausführen

```sh
# Python-Unit-Tests (Export, Bereinigung, Segmentierung, Signale, Textstellen, Pilot, Ressourcen)
~/www/.discovery/venv/bin/python -m unittest discover

# Frontend-/Exporttests (Node.js)
node --test tests/*.test.cjs
```

### Häufige Situationen

| Symptom / Aufgabe | Ursache & Lösung |
| --- | --- |
| `Discovery läuft bereits.` (Exit-Code `75`) | Ein anderer Job hält `$DISCOVERY_HOME/job.lock`. Laufenden Prozess prüfen oder warten, bis er beendet ist. |
| `LAWDB_PASSWORD fehlt` | `$DISCOVERY_HOME/.env` fehlt oder enthält keinen gültigen Eintrag. Dateirechte auf `600` prüfen. |
| Abbruch während `scripts/passages.sh` | Prüfen, ob `$DISCOVERY_HOME/passages/work/ready` existiert. Falls ja, mit `scripts/passages.sh --resume` fortsetzen. |
| Tab *Textstellen* fehlt im Browser | `public/data/passages.json` ist noch nicht vorhanden oder wird vom Webserver nicht mit JSON-Header ausgeliefert. `logs/passages.log` prüfen. |
| Nationalitäten in *Personen und Gerichte* leer | `SELECT`-Recht auf `curia_people` fehlt oder Tabelle nicht vorhanden. Details stehen in `logs/personen.log`. |
| Python-Version wurde aktualisiert | `venv` unter `$DISCOVERY_HOME/venv` neu anlegen (`scripts/setup.sh --semantic`) und `unittest discover` erneut ausführen. |
| Modell- oder Fensterlogik geändert | Für Urteilsthemen `VERSION` in `discovery/topics.py` erhöhen; für Textstellen-Vektoren den Schlüssel `passage-480-v1` in `discovery/corpus.py` und `discovery/pilot.py` hochzählen und den Lauf neu starten. |
