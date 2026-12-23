"""Discover German formulae independently per court, using all eligible texts.

==============================================================================
WICHTIGER HINWEIS ZUR DOKUMENTATION
==============================================================================
Wenn an diesem Skript etwas geändert wird (insbesondere an `CURATED`, `QUOTAS`,
`_TOKEN`, `_MARGIN`, `_ABBREVIATIONS`, `_OPEN_END`, `_FUNCTION` oder der
Redundanzfilterung), MUSS die Methodik-Dokumentation in den Modalen
„Wie werden diese Daten ermittelt" in `public/discovery.js` (`phraseMethod()`
und `breaksMethod()`) entsprechend angepasst werden!

The private scratch files are compressed and contain original vocabulary.
Keep TMPDIR outside the web root. Selection never depends on document IDs,
input order, hash randomisation or how documents are batched.
"""
from collections import defaultdict
from contextlib import ExitStack
import gzip
from heapq import merge
from pathlib import Path
import re
from tempfile import TemporaryDirectory

import pyarrow.parquet as pq


# A small, explicit baseline survives changes to the frequency ranking. Even
# these expressions need five different decisions in the court in question.
CURATED = (
    "nach ständiger rechtsprechung", "dies ist der fall",
    "insoweit ist darauf hinzuweisen", "aus dem vorstehenden ergibt sich",
    "unter diesen umständen", "es ist zu prüfen",
    "dem kann nicht gefolgt werden", "entgegen dem vorbringen",
)
QUOTAS = {"general": 150, "recent": 50, "historic": 50}
_PARTITIONS = 128
_TOKEN = re.compile(r"[^\W\d_]+|\d+|[.!?;:\r\n]")
_MARGIN = re.compile(r"(?m)^[ \t]*(?:\(\d+\)|\d+[.)]?)[ \t]+")
_ABBREVIATIONS = frozenset("art abs rn randnr randnrn nr nrn s vgl bzw buchst lit dr prof".split())
# Avoid incomplete endings and sequences consisting only of function words
# or citations. Short words remain eligible, notably 'dies ist der fall'.
_OPEN_END = frozenset("der die das den dem des ein eine eines einem einer einen zu zur zum von vom im am auf für und oder als dass".split())
_FUNCTION = _OPEN_END | _ABBREVIATIONS | frozenset("# es ist in an aus bei mit so wie nicht auch sich da nach vor durch".split())


def _sentences(text):
    """Yield canonical tokens alongside offsets into the unmodified string."""
    # Replace margins with equal-length blanks so Unicode case folding and
    # skipped numbers never shift evidence positions.
    source = _MARGIN.sub(lambda match: " " * len(match[0]), text)
    tokens, offsets = [], []
    for match in _TOKEN.finditer(source):
        value = match[0]
        if value in ".!?;:\r\n":
            if value == "." and tokens and tokens[-1] in _ABBREVIATIONS:
                continue
            if len(tokens) >= 3:
                yield tokens, offsets
            tokens, offsets = [], []
        else:
            tokens.append("#" if value.isdecimal() else value.casefold())
            offsets.append(match.start())
    if len(tokens) >= 3:
        yield tokens, offsets


def occurrences(text, prefixes):
    """Use exactly the same token boundaries for discovery and evidence."""
    for tokens, offsets in _sentences(text):
        for j, token in enumerate(tokens):
            for n, phrases in prefixes.get(token, {}).items():
                if j + n <= len(tokens):
                    phrase = " ".join(tokens[j:j+n])
                    if phrase in phrases:
                        yield phrase, offsets[j]


def _partition(source, documents, court, cutoff, column, root):
    """Store one window per start, rather than six overlapping n-grams.

    Each possible phrase has a unique partition determined by its first
    three tokens. Hash collisions only share storage, never counts. A line
    holds one decision's windows in a partition, tagged by period.
    """
    with ExitStack() as stack:
        streams = {}
        for batch in source.iter_batches(batch_size=32, columns=["id", column]):
            for row in batch.to_pylist():
                doc = documents.get(row["id"])
                if not doc or doc["court"] != court or not row[column]:
                    continue
                period = "1" if int(doc["date"][:4]) >= cutoff else "0"
                groups = defaultdict(list)
                for tokens, _ in _sentences(row[column]):
                    for j in range(len(tokens) - 2):
                        bucket = hash(tuple(tokens[j:j+3])) % _PARTITIONS
                        groups[bucket].append(" ".join(tokens[j:j+8]))
                for bucket, windows in groups.items():
                    if bucket not in streams:
                        streams[bucket] = stack.enter_context(
                            gzip.open(root / str(bucket), "wt", compresslevel=1, encoding="utf8"))
                    streams[bucket].write(period + "\t".join(windows) + "\n")
    return [root / str(bucket) for bucket in streams]


def _counts(path):
    """Aggregate a whole partition before filtering by document frequency."""
    counts = {}
    with gzip.open(path, "rt", encoding="utf8") as stream:
        for line in stream:
            recent = int(line[0])
            seen = set()
            for window in line[1:-1].split("\t"):
                words = window.split()
                content = words[0] not in _FUNCTION or words[1] not in _FUNCTION
                for n in range(3, len(words) + 1):
                    end = words[n-1]
                    content = content or end not in _FUNCTION
                    if content and end not in _OPEN_END:
                        seen.add(" ".join(words[:n]))
            for phrase in seen:
                pair = counts.setdefault(phrase, [0, 0])
                pair[0] += 1
                pair[1] += recent
    return counts


def _rank(path, curated):
    """Write sorted runs for an exact external merge, with no top-K pruning."""
    counts = _counts(path)
    path.unlink()
    runs = {}
    for phrase in CURATED:
        if phrase in counts and counts[phrase][0] >= 5:
            curated[phrase] = counts[phrase][0]
    eligible = [(phrase, total, recent) for phrase, (total, recent) in counts.items()
                if total >= 5 and phrase not in curated]
    del counts
    for kind in QUOTAS:
        ranking = []
        for phrase, total, recent in eligible:
            hits = total if kind == "general" else recent if kind == "recent" else total - recent
            if hits >= 5:
                ranking.append((-hits, -phrase.count(" "), phrase, total))
        if ranking:
            runs[kind] = path.with_suffix("." + kind)
            with gzip.open(runs[kind], "wt", compresslevel=1, encoding="utf8") as stream:
                for hits, length, phrase, total in sorted(ranking):
                    stream.write(f"{hits}\t{length}\t{phrase}\t{total}\n")
    return runs


def _read(stream):
    for line in stream:
        hits, length, phrase, total = line.split("\t")
        yield int(hits), int(length), phrase, int(total)


def _redundant(phrase, total, selected):
    # If A is a token subsequence (contiguous) of B, every document with B
    # also contains A. Thus min/max frequency is the exact Jaccard overlap.
    padded = f" {phrase} "
    for other, count in selected.items():
        if (padded in other or other in padded) and 10 * min(total, count) >= 9 * max(total, count):
            return True
    return False


def _select(partitions):
    runs = defaultdict(list)
    curated = {}
    for path in partitions:
        for kind, run in _rank(path, curated).items():
            runs[kind].append(run)
    chosen = {p: "curated" for p in CURATED if p in curated}
    selected = {f" {p} ": count for p, count in curated.items()}
    for kind, quota in QUOTAS.items():
        with ExitStack() as stack:
            streams = [stack.enter_context(gzip.open(path, "rt", encoding="utf8"))
                       for path in runs[kind]]
            for _, _, phrase, total in merge(*map(_read, streams)):
                if not _redundant(phrase, total, selected):
                    chosen[phrase] = kind
                    selected[f" {phrase} "] = total
                    quota -= 1
                    if not quota:
                        break
    return chosen


def candidates(path, documents, asof, column="text"):
    """Return independent catalogues. Period-specific additions are exploratory."""
    result = {}
    with pq.ParquetFile(path) as source:
        for court in ("EuGH", "EuG"):
            with TemporaryDirectory(prefix="lawdb-phrases-") as tmp:
                partitions = _partition(source, documents, court, asof.year - 4, column, Path(tmp))
                result[court] = _select(partitions)
    return result
