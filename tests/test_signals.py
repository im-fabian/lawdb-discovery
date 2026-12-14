import unittest

from discovery.signals import detect


def analyze(data):
    return detect([{"key": "test", "quarters": data}])["test"]


class SignalsTest(unittest.TestCase):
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
