"""Resource budget for the Debian cgroup v2 container. No ML imports."""
from dataclasses import dataclass
import os
from pathlib import Path

GIB = 1 << 30


@dataclass(frozen=True)
class Plan:
    cpus: int
    memory: int
    workers: int
    threads: int


def _read(root, name):
    try:
        return (root / name).read_text().strip()
    except OSError:
        return ''


def detect(root=Path('/sys/fs/cgroup'), affinity=None, memory=None):
    if affinity is None:
        affinity = (len(os.sched_getaffinity(0)) if hasattr(os, 'sched_getaffinity')
                    else os.cpu_count() or 1)
    if memory is None:
        try:
            memory = os.sysconf('SC_PHYS_PAGES') * os.sysconf('SC_PAGE_SIZE')
        except (OSError, ValueError):
            memory = 3 * GIB
    cpus = affinity
    ranges = _read(root, 'cpuset.cpus.effective')
    if ranges:
        size = 0
        for item in ranges.split(','):
            first, _, last = item.partition('-')
            size += int(last or first) - int(first) + 1
        cpus = min(cpus, size)
    quota = _read(root, 'cpu.max').split()
    if len(quota) == 2 and quota[0].isdigit():
        budget, period = map(int, quota)
        cpus = min(cpus, (budget + period - 1) // period)
    limit = _read(root, 'memory.max')
    if limit.isdigit():
        memory = min(memory, int(limit))
    cpus = max(1, cpus)
    # Measured peak was 2.44 GiB per E5 process. Leave room for SQLite and the web server.
    workers = max(1, min(cpus // 4, (memory - GIB // 2) // (3 * GIB)))
    return Plan(cpus, memory, workers, cpus // workers)


if __name__ == '__main__':
    print(detect().cpus)
