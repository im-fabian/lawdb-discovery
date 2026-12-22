import math
import unittest
from itertools import combinations

import numpy as np

from ruptures import Pelt
from scipy.stats import false_discovery_control

from discovery.signals import (
    _Binomial, _block_stability, _difference_interval, _refit, _trials, detect,
)


def analyze(data):
    return detect([{"key": "test", "quarters": data}])["test"]


class SignalsTest(unittest.TestCase):
    def test_bonferroni_counts_all_local_comparisons(self):
        for length in range(8, 31):
            triples = [(a, b, c) for a, b, c in combinations(range(length + 1), 3)
                       if min(b - a, c - b) >= 4]
            self.assertEqual(_trials(length, single=False), len(triples))
            single = sum(a == 0 and c == length for a, b, c in triples)
            self.assertEqual(_trials(length, single=True), single)

    def test_batch_simulation_matches_reference_pelt(self):
        rng = np.random.default_rng(57)
        n = rng.integers(10, 100, 40)
        n[5:7] = 0
        rates = rng.uniform(.03, .97, (50, 5)).repeat(8, axis=1)
        simulations = rng.binomial(n, rates)
        previous = _refit(n, simulations)
        for i, h in enumerate(simulations):
            reference = Pelt(custom_cost=_Binomial(), min_size=4, jump=1)
            expected = reference.fit_predict(np.column_stack((n, h)), pen=math.log(n.sum()))
            end = len(n)
            observed = []
            while end:
                observed.append(end)
                end = previous[end, i]
            self.assertEqual(observed[::-1], expected)

    def test_simulated_null_and_multiple_changes(self):
        rng = np.random.default_rng(51)
        n = rng.integers(40, 90, 48)
        rates = np.repeat([.1, .7, .2, .8], 12)
        series = [{"key": i, "quarters": np.column_stack((n, n, rng.binomial(n, .2)))}
                  for i in range(50)]
        series.append({"key": "changes",
                       "quarters": np.column_stack((n, n, rng.binomial(n, rates)))})
        result = detect(series)
        self.assertFalse(any(result[i] for i in range(50)))
        self.assertEqual([s["index"] for s in result["changes"]], [12, 24, 36])

    def test_by_sensitivity_with_screened_series(self):
        series = [{"key": k, "quarters": [[50, 50, 1]]*14 + [[50, 50, k]]*2}
                  for k in (13, 16, 20)]
        series.append({"key": 0, "quarters": []})
        result = detect(series)
        # One fixed early comparison per series, no search penalty.
        from scipy.stats import fisher_exact
        p = [fisher_exact([[12, 588], [2 + 2*k, 198 - 2*k]]).pvalue
             for k in (13, 16, 20)] + [1.]
        for field, method in (("q", "bh"), ("by_q", "by")):
            expected = false_discovery_control(p, method=method)
            for i, k in enumerate((13, 16, 20)):
                self.assertEqual(result[k][0]["kind"], "early")
                self.assertAlmostEqual(result[k][0][field] / expected[i], 1.)

    def test_interval_in_percentage_points(self):
        low, high = _difference_interval(0, 100, 100, 100)
        self.assertAlmostEqual(low, 94.768, places=2)
        self.assertAlmostEqual(high, 100.)
        signal = analyze([[50, 50, 20]]*8 + [[50, 50, 1]]*8)[0]
        lo, hi = signal["ci"]
        self.assertLess(lo, -38)
        self.assertGreater(hi, -38)
        self.assertLess(hi, 0)

    def test_short_bootstrap_can_choose_no_break(self):
        # Only one allowable split; its location alone cannot establish stability.
        null = np.array([[50, 10]] * 8)
        strong = np.array([[50, 0]] * 4 + [[50, 50]] * 4)
        self.assertLess(_block_stability(null, [0, 4, 8])[4], .1)
        self.assertEqual(_block_stability(strong, [0, 4, 8])[4], 1.)

    def test_bootstrap_requires_cases_and_active_quarters(self):
        after = [[50, 50]] * 4
        self.assertEqual(_block_stability(np.array([[7, 0]] * 4 + after), [0, 4, 8])[4], 0.)
        self.assertEqual(_block_stability(np.array([[0, 0]] + [[50, 0]] * 3 + after), [0, 4, 8])[4], 0.)

    def test_break_and_recovery(self):
        low, high = [[50, 50, 1]] * 12, [[50, 50, 37]] * 10
        result = analyze([[0, 0, 0]] * 3 + low + high + low)
        self.assertEqual([x["index"] for x in result], [15, 25])
        self.assertEqual(result[0]["before"], [12, 600])
        self.assertEqual(result[0]["after"], [370, 500])
        self.assertTrue(all(x["q"] < .05 and x["stability"] >= .8 for x in result))

    def test_varying_volume_constant_fraction(self):
        self.assertEqual(analyze([[5*i, 5*i, i] for i in range(80)]), [])

    def test_gap_and_sample_limits(self):
        self.assertEqual(analyze([[100, 100, 2]]*12 + [[100, 79, 20]]
                                 + [[100, 100, 70]]*12), [])
        self.assertEqual(analyze([[7, 7, 0]]*4 + [[7, 7, 7]]*4), [])
        self.assertEqual(analyze([[50, 50, 0]]*6 + [[50, 50, 50]]*3), [])

    def test_early_only(self):
        result = analyze([[50, 50, 1]]*14 + [[50, 50, 20]]*2)
        self.assertTrue(result)
        self.assertEqual(result[0]["index"], 12)
        self.assertEqual(result[0]["kind"], "early")

    def test_invalid_counts(self):
        with self.assertRaises(ValueError):
            analyze([[10, 3, 8]])
        self.assertEqual(analyze([]), [])
        self.assertEqual(detect([]), {})
