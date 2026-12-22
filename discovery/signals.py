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


def _refit(n, simulated):
    """Batch PELT with the same penalty, minimum length and pruning as ruptures.

    Store the last boundary of each optimal prefix instead of copying entire
    partitions. Rows of the result are time indices, columns are simulations.
    """
    length, samples = len(n), len(simulated)
    sizes = np.r_[0, np.cumsum(n)]
    hits = np.vstack((np.zeros(samples, dtype=int), simulated.T.cumsum(axis=0)))
    penalty = math.log(sizes[-1])
    costs = np.full(hits.shape, np.inf)
    costs[0] = 0
    previous = np.zeros_like(hits)
    # Most interval counts recur often. Bound lookup memory for large corpora.
    if sizes[-1] <= 1_000_000:
        values = np.arange(sizes[-1] + 1)
        lookup = xlogy(values, values)
    else:
        lookup = None
    for end in range(4, length + 1):
        # A start pruned in every simulation can be removed altogether.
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
        # Future candidates may no longer use a pruned prefix. Its backpointer
        # remains intact for partitions already ending at a later boundary.
        costs[starts] = np.where(options <= costs[end] + penalty, costs[starts], np.inf)
    return previous


def _block_stability(data, ends):
    """Refit the whole coverage block 500 times, once for all observed breaks.

    Conditional on the fitted segment rates and observed quarterly exposures,
    estimate recurrence of a supported PELT boundary, not renewed significance.
    """
    n, h = data.T
    p = np.zeros(len(n))
    for left, right in zip(ends, ends[1:]):
        size = n[left:right].sum()
        if size:
            p[left:right] = h[left:right].sum() / size
    rng = np.random.default_rng(202612)
    simulated = rng.binomial(n, p, (500, len(n)))
    previous = _refit(n, simulated)
    sizes = np.r_[0, n.cumsum()]
    active = np.r_[0, (n > 0).cumsum()]

    def supported(a, b):
        return (sizes[b] - sizes[a] >= 30) & (active[b] - active[a] >= 4)

    # Backtrack each simulation. A no-break fit contributes zero, and multiple
    # nearby estimates in a single fit count at most once per observed split.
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
    """Count local Fisher comparisons, not complete segmentations.

    For one break the two outer bounds are fixed. For multiple breaks
    (left, split - 3, right - 6) is an increasing triple from 0..length-6
    because each adjacent segment spans >=4 quarters. This includes every
    possible local test, regardless of the number of other breaks.
    """
    return length - 7 if single else math.comb(length - 5, 3)


def _difference_interval(x, n, y, m):
    """Newcombe 95% interval, after minus before, in percentage points.

    Descriptive for fixed intervals, without selection or multiplicity adjustment.
    """
    def wilson(p, size):
        z = 1.959963984540054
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
    return dict(start=int(offset), end=int(offset+len(block)), index=int(offset + split), before=[x, n], after=[y, m],
                kind=kind, stability=0.0, q=p, ci=_difference_interval(x, n, y, m))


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
        # Allocate half the per-run error budget to each search (one break
        # vs multiple), since the model choice itself is data-dependent.
        trials = _trials(len(block), single=len(ends) == 3)
        stability = None
        for left, split, right in zip(ends, ends[1:], ends[2:]):
            item = _compare(block[left:right], split - left, start + left,
                            "break", 2 * len(runs) * trials)
            if item:
                if stability is None:
                    stability = _block_stability(block, ends)
                item["stability"] = stability[split]
                if item["stability"] >= .8:
                    candidates.append(item)
    return candidates


def detect(series):
    """Return signals per unique key. 'index' is the first quarter after the split.

    BH (q) and BY (by_q) separately for early and historical tests, counting screened-out series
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
        # BY sensitivity analysis uses the same series ranks and multiplies
        # by the harmonic sum. Only BH determines which signals are shown.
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
    for key, row in found.items():
        stable = [x for x in row if x["kind"] == "break" and x["q"] <= .05]
        early = [x for x in row if x["kind"] == "early" and x["q"] <= .10
                 and not any(s["index"] > x["index"] - 12 for s in stable)]
        found[key] = stable + early
    return found
