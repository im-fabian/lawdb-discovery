"""Exercise resource planning without depending on the test runner's cgroup."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from discovery.resources import detect


GIB = 1 << 30
RESERVE = 512 << 20


class ResourceTests(unittest.TestCase):
    def plan(self, *, quota=None, cpuset=None, limit=None, affinity=32, memory=64 * GIB):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name, value in (("cpu.max", quota), ("cpuset.cpus.effective", cpuset),
                                ("memory.max", limit)):
                if value is not None:
                    (root / name).write_text(f"{value}\n", encoding="ascii")
            result = detect(root=root, affinity=affinity, memory=memory)
        for value in (result.cpus, result.memory, result.workers, result.threads):
            self.assertIsInstance(value, int)
            self.assertGreater(value, 0)
        self.assertLessEqual(result.workers * result.threads, result.cpus)
        return result

    def test_container_sizes(self):
        for cores, workers in ((4, 1), (8, 2)):
            with self.subTest(cores=cores):
                p = self.plan(quota=f"{cores * 100000} 100000", limit=cores * GIB)
                self.assertEqual((p.cpus, p.memory), (cores, cores * GIB))
                self.assertEqual((p.workers, p.threads), (workers, 4))

    def test_fractional_quota_rounds_up_with_configured_period(self):
        for quota, cpus in (("25000 50000", 1), ("150001 50000", 4),
                            ("350000 50000", 7)):
            with self.subTest(quota=quota):
                p = self.plan(quota=quota, cpuset="0-15")
                self.assertEqual(p.cpus, cpus)
                self.assertEqual(p.workers, 1)

    def test_cpuset_counts_disjoint_ranges_and_singletons(self):
        p = self.plan(quota="1200000 100000", cpuset="1,3-5,8-10,14")
        self.assertEqual((p.cpus, p.workers, p.threads), (8, 2, 4))

    def test_host_limits_apply_when_stricter(self):
        p = self.plan(quota="1600000 100000", cpuset="0-9", limit=16 * GIB,
                      affinity=8, memory=4 * GIB)
        self.assertEqual((p.cpus, p.memory, p.workers), (8, 4 * GIB, 1))

    def test_memory_threshold_includes_reserve(self):
        boundary = RESERVE + 2 * 3 * GIB
        for available, count in ((RESERVE, 1), (boundary - 1, 1), (boundary, 2),
                                 (boundary + 3 * GIB, 3)):
            with self.subTest(available=available):
                p = self.plan(affinity=12, limit=available)
                self.assertEqual(p.memory, available)
                self.assertEqual(p.workers, count)

    def test_unlimited_or_absent_cgroup_falls_back_to_host(self):
        for config in ({}, {"quota": "max 100000", "limit": "max", "cpuset": ""}):
            with self.subTest(config=config):
                p = self.plan(affinity=8, memory=8 * GIB, **config)
                self.assertEqual((p.cpus, p.memory), (8, 8 * GIB))
                self.assertEqual((p.workers, p.threads), (2, 4))
