"""Exploratory, retrospective signals from complete, consecutive calendar quarters.

Input columns: total judgments, usable judgments, judgments with the feature.
A zero in the last column is a genuine absence. A quarter with no judgments
contributes zero exposure. A quarter with missing texts below 80% coverage
interrupts the series. The results concern usage, never a legal finding.
"""

from __future__ import annotations

import math

import numpy as np
from ruptures import Pelt
from ruptures.base import BaseCost
from scipy.special import xlogy
from scipy.stats import fisher_exact


def _loss(n, h):
    # Negative maximised binomial log likelihood, up to additive constants.
    return xlogy(n, n) - xlogy(h, h) - xlogy(n - h, n - h)


class _Binomial(BaseCost):
    model = "binomial"
    min_size = 4

    def fit(self, signal):
        self.signal = signal
        self.sums = np.vstack(([0, 0], signal.cumsum(axis=0)))
        n, h = self.sums.T
        # Compute all interval losses once, including intervals with no hits.
        self.costs = _loss(np.maximum(n - n[:, None], 0),
                           np.maximum(h - h[:, None], 0)).tolist()
        return self

    def error(self, start, end):
        return self.costs[start][end]


def _stability(data, split):
    """Fraction of 100 parametric refits retaining a valid break within ±2 quarters."""
    n, h = data.T
    p = np.empty(len(n))
    for part in (slice(None, split), slice(split, None)):
        p[part] = h[part].sum() / n[part].sum()
    rng = np.random.default_rng(202612)
    simulated = rng.binomial(n, p, (100, len(n))).cumsum(axis=1)
    eligible = slice(3, len(n) - 4)
    left = simulated[:, eligible]
    right = simulated[:, -1:] - left
    nl = n.cumsum()[eligible]
    total = n.sum()
    losses = _loss(nl, left) + _loss(total - nl, right)
    best = losses.argmin(axis=1)
    # Without the no-change model, every eight-quarter series would score 100%.
    gain = _loss(total, simulated[:, -1]) - losses.min(axis=1)
    active = (n > 0).cumsum()
    observed = active[eligible][best]
    supported = ((gain > math.log(total))
                 & (nl[best] >= 30) & (total - nl[best] >= 30)
                 & (observed >= 4) & (active[-1] - observed >= 4))
    return float(np.mean(supported & (np.abs(best + 4 - split) <= 2)))


def _compare(block, split, offset, kind, multiplicity):
    before, after = block[:split], block[split:]
    if min(np.count_nonzero(before[:, 0]), np.count_nonzero(after[:, 0])) < 4:
        return None
    n, x = map(int, before.sum(axis=0))
    m, y = map(int, after.sum(axis=0))
    if min(n, m) < 30 or x * m == y * n:
        return None
    p = float(fisher_exact([[x, n - x], [y, m - y]]).pvalue) * multiplicity
    if p > 0.10:
        return None
    if kind == "break" and min(split, len(block) - split) == 4:
        # PELT with minimum length 4 can push a more recent jump backwards.
        sizes, hits = block.cumsum(axis=0)[:-1].T
        loss = _loss(sizes, hits) + _loss(n + m - sizes, x + y - hits)
        if loss[split - 1] - loss.min() > math.log(n + m):
            return None
    stability = _stability(block, split) if kind == "break" else 0.0
    if kind == "break" and stability < 0.8:
        return None
    return dict(start=int(offset), end=int(offset+len(block)), index=int(offset + split), before=[x, n], after=[y, m],
                kind=kind, stability=stability, q=p)


def _candidates(quarters):
    if not len(quarters):
        return []
    counts = np.asarray(quarters)
    if (counts.ndim != 2 or counts.shape[1] != 3 or counts.dtype.kind not in "iu"
            or np.any(counts < 0) or np.any(counts[:, 1:] > counts[:, :-1])):
        raise ValueError("Expected integer counts total >= available >= hits >= 0")
    total, available, hits = counts.astype(np.int64).T
    data = np.column_stack((available, hits))
    covered = 5 * available >= 4 * total
    candidates = []
    if len(data) >= 16 and covered[-16:].all():
        early = _compare(data[-16:], 12, len(data) - 16, "early", 1)
        if early:
            candidates.append(early)

    # Never join quarters across a coverage gap. Ignore leading and trailing
    # quarters with no observations while keeping the original time index.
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
        if _loss(n, h) - _loss(*block.T).sum() < penalty:
            continue  # Even fitting each quarter separately cannot improve BIC.
        ends = [0] + Pelt(custom_cost=_Binomial(), min_size=4, jump=1).fit_predict(
            block, pen=penalty)
        for left, split, right in zip(ends, ends[1:], ends[2:]):
            # Bonferroni over possible cut points, including the data-dependent
            # outer boundaries of adjacent segments in multi-break models.
            length = len(block)
            trials = (length - 7 if len(ends) == 3 else math.comb(length - 5, 3))
            item = _compare(block[left:right], split - left, start + left,
                            "break", 2 * len(runs) * trials)
            if item:
                candidates.append(item)
    return candidates


def detect(series):
    """Return signals per unique key. 'index' is the first quarter after the split.

    BH separately for early and historical tests, counting screened-out series
    as p=1. Each series contributes only its minimum p to establish the ranks.
    Early signals have no bootstrap, indicated by stability=0.
    """
    found = {}
    for entry in series:
        key = entry["key"]
        if key in found:
            raise ValueError(f"Duplicate series key: {key}")
        found[key] = _candidates(entry["quarters"])

    for kind in ("break", "early"):
        groups = [[x for x in row if x["kind"] == kind] for row in found.values()]
        minima = np.sort([min((x["q"] for x in group), default=1.) for group in groups])
        ranks = np.arange(1, len(minima) + 1)
        adjusted = np.minimum.accumulate((minima * len(minima) / ranks)[::-1])[::-1]
        for group in groups:
            for item in group:
                p = item["q"]
                i = minima.searchsorted(p, side="right")
                q = p * len(minima) / i
                if i < len(minima):
                    q = min(q, adjusted[i])
                item["q"] = float(min(q, 1.))
    for key, row in found.items():
        stable = [x for x in row if x["kind"] == "break" and x["q"] <= .05]
        early = [x for x in row if x["kind"] == "early" and x["q"] <= .10
                 and not any(s["index"] > x["index"] - 12 for s in stable)]
        found[key] = stable + early
    return found
