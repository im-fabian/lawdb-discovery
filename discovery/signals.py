"""Explorative, retrospektive Signale aus vollständigen, aufeinanderfolgenden Quartalen.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere an Schwellenwerten,
Mindestlängen, der 80-%-Abdeckungsgrenze, der PELT-Strafe, dem Fisher-Test,
Bonferroni-/BH-/BY-Korrekturen, den 500 Bootstrap-Läufen oder dem
Newcombe-Wilson-Konfidenzintervall), MUSS die Methodik-Dokumentation in den
Modalen „Wie werden diese Daten ermittelt" in `public/discovery.js`
(`breaksMethod()` für „Wendepunkte im Zeitverlauf" sowie `signalMethod()` für
„Sprache") entsprechend angepasst werden!

Eingabespalten je Quartal: (Gesamtanzahl Urteile, auswertbare Urteile, Treffer).
- Eine 0 in der letzten Spalte bedeutet echte Abwesenheit des Merkmals.
- Ein Quartal ohne Urteile trägt 0 zur Bezugsgröße (Exposure) bei.
- Ein Quartal mit weniger als 80 % Textabdeckung unterbricht die Zeitreihe,
  damit keine Brüche über Datenlücken hinweg entstehen.
- Alle Ergebnisse beschreiben statistische Nutzungsmuster, keinen juristischen
  Befund oder Kurswechsel.
"""

from __future__ import annotations

import math

import numpy as np
from ruptures import Pelt
from ruptures.base import BaseCost
from scipy.special import xlogy
from scipy.stats import fisher_exact


def _loss(n, h):
    """Negative maximierte binomiale Log-Likelihood (ohne additive Konstanten).

    Je kleiner der Verlust, desto besser beschreibt eine konstante Trefferquote
    h/n den jeweiligen Quartalsblock.
    """
    return xlogy(n, n) - xlogy(h, h) - xlogy(n - h, n - h)


class _Binomial(BaseCost):
    """Kostenfunktion für PELT auf Basis der binomialen Log-Likelihood.

    Vorberechnet alle Intervallverluste einmalig über kumulative Summen,
    sodass `error(start, end)` in O(1) abgefragt werden kann.
    """

    model = "binomial"
    min_size = 4  # Mindestens vier Quartale pro Segment

    def fit(self, signal):
        """Speichert die Zeitreihe ([available, hits]) und baut die Kostenmatrix."""
        self.signal = signal
        # Vorangestellte Nullzeile erleichtert Differenzsummen für [start:end].
        self.sums = np.vstack(([0, 0], signal.cumsum(axis=0)))
        n, h = self.sums.T
        # Alle gültigen Intervallverluste (inkl. Intervalle ohne Treffer) einmal berechnen.
        self.costs = _loss(np.maximum(n - n[:, None], 0),
                           np.maximum(h - h[:, None], 0)).tolist()
        return self

    def error(self, start, end):
        """Gibt die binomialen Segmentkosten für das halboffene Intervall [start, end) zurück."""
        return self.costs[start][end]


def _refit(n, simulated):
    """Batch-PELT für den parametrischen Bootstrap mit derselben BIC-Strafe und Pruning-Logik.

    Statt ganze Partitionen zu kopieren, wird nur die letzte Segmentgrenze jedes
    optimalen Präfixes gespeichert. Zeilen des Ergebnisses sind Zeitindizes,
    Spalten sind die einzelnen Bootstrap-Simulationen.
    """
    length, samples = len(n), len(simulated)
    sizes = np.r_[0, np.cumsum(n)]
    hits = np.vstack((np.zeros(samples, dtype=int), simulated.T.cumsum(axis=0)))
    penalty = math.log(sizes[-1])  # BIC-Strafe log(n) wie im Hauptlauf
    costs = np.full(hits.shape, np.inf)
    costs[0] = 0
    previous = np.zeros_like(hits)
    # Häufig wiederkehrende Ganzzahl-Werte von x*log(x) puffern (Speicherlimit bei großen Korpora).
    if sizes[-1] <= 1_000_000:
        values = np.arange(sizes[-1] + 1)
        lookup = xlogy(values, values)
    else:
        lookup = None
    for end in range(4, length + 1):
        # Startindizes, die in allen Simulationen geprunt wurden, komplett überspringen.
        starts = np.flatnonzero(np.isfinite(costs[:end - 3]).any(axis=1))
        count = sizes[end] - sizes[starts, None]
        success = hits[end] - hits[starts]
        if lookup is None:
            loss = _loss(count, success)
        else:
            loss = lookup[count] - lookup[success] - lookup[count - success]
        options = costs[starts] + (loss + penalty)
        winner = options.argmin(axis=0)
        previous[end] = starts[winner]
        costs[end] = options[winner, np.arange(samples)]
        # PELT-Pruning: Präfixe, die nicht mehr optimal werden können, deaktivieren.
        # Ihre Rückwärtszeiger bleiben für spätere Partitionen intakt.
        costs[starts] = np.where(options <= costs[end] + penalty, costs[starts], np.inf)
    return previous


def _block_stability(data, ends):
    """Bestimmt die zeitliche Stabilität aller Brüche eines Blocks per Bootstrap.

    Simuliert den gesamten zusammenhängenden Abdeckungsblock 500-mal mit den
    geschätzten Segmentraten bei festen Quartalsumfängen und führt PELT jedes
    Mal neu aus. Gemessen wird die Wiederauffindungsrate im Toleranzfenster
    von ±2 Quartalen — keine erneute Signifikanzprüfung.
    """
    n, h = data.T
    p = np.zeros(len(n))
    for left, right in zip(ends, ends[1:]):
        size = n[left:right].sum()
        if size:
            p[left:right] = h[left:right].sum() / size
    # Fester Seed für reproduzierbare Ergebnisse zwischen Läufen.
    rng = np.random.default_rng(202612)
    simulated = rng.binomial(n, p, (500, len(n)))
    previous = _refit(n, simulated)
    sizes = np.r_[0, n.cumsum()]
    active = np.r_[0, (n > 0).cumsum()]

    def supported(a, b):
        """Prüft Mindestumfang (≥ 30 Urteile und ≥ 4 aktive Quartale) für ein Segment."""
        return (sizes[b] - sizes[a] >= 30) & (active[b] - active[a] >= 4)

    # Rückverfolgung jeder Simulation: Läufe ohne Bruch zählen 0; mehrere nahe
    # Schätzpunkte in derselben Simulation zählen höchstens einmal je Zielbruch.
    samples = np.arange(len(simulated))
    right = np.full(len(samples), len(n))
    retained = {split: np.zeros(len(samples), dtype=bool) for split in ends[1:-1]}
    while np.any(right):
        split = previous[right, samples]
        left = previous[split, samples]
        valid = supported(left, split) & supported(split, right)
        for target, matches in retained.items():
            matches |= valid & (np.abs(split - target) <= 2)
        right = split
    return {target: float(matches.mean()) for target, matches in retained.items()}


def _trials(length, single):
    """Zählt die möglichen lokalen Fisher-Vergleiche für die Bonferroni-Korrektur.

    - Ein Bruch: Außengrenzen fest, daher `length - 7` mögliche Trennpunkte.
    - Mehrere Brüche: Tripel `(left, split - 3, right - 6)` aus `0..length-6`,
      da jedes angrenzende Segment mindestens 4 Quartale umfasst → `comb(length - 5, 3)`.
    """
    return length - 7 if single else math.comb(length - 5, 3)


def _difference_interval(x, n, y, m):
    """Newcombe-95-%-Konfidenzintervall (nachher minus vorher) in Prozentpunkten.

    Basiert auf Wilson-Grenzen für die beiden Teilanteile. Rein beschreibend
    für feste Zeiträume, ohne Korrektur für die nachträgliche Bruchpunktwahl.
    """
    def wilson(p, size):
        z = 1.959963984540054  # z_{0.975} für ein zweiseitiges 95-%-Intervall
        center = p + z*z / (2*size)
        half = z * math.sqrt((p*(1-p) + z*z / (4*size)) / size)
        scale = 1 + z*z / size
        return (center - half) / scale, (center + half) / scale

    before, after = x / n, y / m
    a, b = wilson(before, n)
    c, d = wilson(after, m)
    delta = after - before
    return [100 * (delta - math.hypot(after - c, b - before)),
            100 * (delta + math.hypot(d - after, before - a))]


def _compare(block, split, offset, kind, multiplicity):
    """Vergleicht das Segment vor und nach `split` mit dem exakten Fisher-Test.

    Verwirft zu kleine Segmente (< 4 aktive Quartale oder < 30 Urteile),
    identische Quoten, vorab nicht signifikante Tests (p_bonf > 0,10) sowie
    Randartefakte, bei denen PELT wegen `min_size=4` einen jüngeren Sprung
    nach hinten verschoben haben könnte.
    """
    before, after = block[:split], block[split:]
    if min(np.count_nonzero(before[:, 0]), np.count_nonzero(after[:, 0])) < 4:
        return None
    n, x = map(int, before.sum(axis=0))
    m, y = map(int, after.sum(axis=0))
    if min(n, m) < 30 or x * m == y * n:
        return None
    # Zweiseitiger exakter Fisher-Test, Bonferroni-skaliert mit `multiplicity`.
    p = float(fisher_exact([[x, n - x], [y, m - y]]).pvalue) * multiplicity
    if p > 0.10:
        return None
    if kind == "break" and min(split, len(block) - split) == 4:
        # Schutz gegen Randartefakte: Liegt ein besserer Schnitt > BIC vom gewählten
        # 4-Quartals-Randpunkt entfernt, wird der verschobene Bruch verworfen.
        sizes, hits = block.cumsum(axis=0)[:-1].T
        loss = _loss(sizes, hits) + _loss(n + m - sizes, x + y - hits)
        if loss[split - 1] - loss.min() > math.log(n + m):
            return None
    return dict(start=int(offset), end=int(offset+len(block)), index=int(offset + split), before=[x, n], after=[y, m],
                kind=kind, stability=0.0, q=p, ci=_difference_interval(x, n, y, m))


def _candidates(quarters):
    """Sucht frühe Signale und historische Strukturbrüche für eine einzelne Zeitreihe.

    Eingabeformat je Quartal: [total, available, hits] mit total >= available >= hits >= 0.
    """
    if not len(quarters):
        return []
    counts = np.asarray(quarters)
    if (counts.ndim != 2 or counts.shape[1] != 3 or counts.dtype.kind not in "iu"
            or np.any(counts < 0) or np.any(counts[:, 1:] > counts[:, :-1])):
        raise ValueError("Expected integer counts total >= available >= hits >= 0")
    total, available, hits = counts.astype(np.int64).T
    data = np.column_stack((available, hits))
    # 80-%-Abdeckungsschwelle ganzzahlig geprüft: available / total >= 4/5.
    covered = 5 * available >= 4 * total
    candidates = []

    # 1. Frühes Signal: vergleicht die letzten 4 mit den vorherigen 12 abgeschlossenen
    #    Quartalen (nur wenn alle 16 Quartale >= 80 % Abdeckung haben).
    if len(data) >= 16 and covered[-16:].all():
        early = _compare(data[-16:], 12, len(data) - 16, "early", 1)
        if early:
            candidates.append(early)

    # 2. Historische Strukturbrüche: zusammenhängende Blöcke mit >= 80 % Abdeckung.
    #    Lücken trennen die Blöcke strikt; leere Randquartale werden abgeschnitten,
    #    wobei der ursprüngliche Zeitindex (`start`) erhalten bleibt.
    edges = np.flatnonzero(np.diff(np.r_[False, covered, False]))
    runs = []
    for start, stop in edges.reshape(-1, 2):
        active = np.flatnonzero(available[start:stop])
        if len(active) >= 8:
            runs.append((start + active[0], start + active[-1] + 1))

    for start, stop in runs:
        block = data[start:stop]
        n, h = block.sum(axis=0)
        if n < 60 or h in (0, n):
            continue
        penalty = math.log(n)
        # Schneller Vorfilter: Selbst eine perfekte Einzelanpassung je Quartal
        # könnte die BIC-Strafe nicht ausgleichen → kein Bruch möglich.
        if _loss(n, h) - _loss(*block.T).sum() < penalty:
            continue
        ends = [0] + Pelt(custom_cost=_Binomial(), min_size=4, jump=1).fit_predict(
            block, pen=penalty)
        # Fehlerbudget je Block wird halbiert (ein Bruch vs. mehrere Brüche),
        # da die Modellwahl selbst datenabhängig ist.
        trials = _trials(len(block), single=len(ends) == 3)
        stability = None
        for left, split, right in zip(ends, ends[1:], ends[2:]):
            item = _compare(block[left:right], split - left, start + left,
                            "break", 2 * len(runs) * trials)
            if item:
                if stability is None:
                    stability = _block_stability(block, ends)
                item["stability"] = stability[split]
                # Nur zeitlich stabile Brüche (>= 80 % Wiederauffindung im Bootstrap) behalten.
                if item["stability"] >= .8:
                    candidates.append(item)
    return candidates


def detect(series):
    """Erkennt Signale je eindeutigem Reihenschlüssel (`index` = erstes Quartal nach Bruch).

    Führt die Benjamini-Hochberg-Korrektur (`q`) und die strengere
    Benjamini-Yekutieli-Sensitivitätsanalyse (`by_q`) getrennt für historische
    Strukturbrüche und frühe Signale durch. Vorab ausgefilterte Reihen gehen
    konservativ mit p=1 in die Gruppengröße ein; je Reihe zählt der kleinste p-Wert.
    Frühe Signale haben keinen Bootstrap (`stability=0`).
    """
    found = {}
    for entry in series:
        key = entry["key"]
        if key in found:
            raise ValueError(f"Duplicate series key: {key}")
        found[key] = _candidates(entry["quarters"])

    # Getrennte FDR-Korrektur über alle Reihen einer Testfamilie.
    for kind in ("break", "early"):
        groups = [[x for x in row if x["kind"] == kind] for row in found.values()]
        minima = np.sort([min((x["q"] for x in group), default=1.) for group in groups])
        ranks = np.arange(1, len(minima) + 1)
        adjusted = np.minimum.accumulate((minima * len(minima) / ranks)[::-1])[::-1]
        # BY multipliziert zusätzlich mit der harmonischen Summe; entscheidend
        # für die Anzeige bleibt allein der BH-Wert `q`.
        harmonic = (1. / ranks).sum()
        for group in groups:
            for item in group:
                p = item["q"]
                i = minima.searchsorted(p, side="right")
                q = p * len(minima) / i
                if i < len(minima):
                    q = min(q, adjusted[i])
                item["q"] = float(min(q, 1.))
                item["by_q"] = float(min(q * harmonic, 1.))

    # Endgültige Schwellen: Strukturbrüche q <= 0,05; frühe Signale q <= 0,10
    # und nur dann, wenn kein jüngerer Strukturbruch im Fenster liegt.
    for key, row in found.items():
        stable = [x for x in row if x["kind"] == "break" and x["q"] <= .05]
        early = [x for x in row if x["kind"] == "early" and x["q"] <= .10
                 and not any(s["index"] > x["index"] - 12 for s in stable)]
        found[key] = stable + early
    return found
