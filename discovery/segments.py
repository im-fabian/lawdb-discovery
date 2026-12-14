"""Section and paragraph aware chunks of cleaned German CURIA judgments.

Offsets are half-open Python string indices in the input, never byte positions.
Only headings and whitespace between blocks are omitted from their text.
"""
from bisect import bisect_right
import re

_LINE = re.compile(r"[^\r\n]+")
_MARGIN = re.compile(r"^(?:(?i:rn)\.?\s*)?([1-9]\d{0,2}|1[0-4]\d{2})(?=\s|$|\.$|[A-ZÄÖÜ„])")
_PREFIX = re.compile(r"^(?:[IVX]+|[A-Z]|\d{1,2}|[a-z])(?:[.)]\s*|\s*[–—-]\s*)")
_TENOR = re.compile(r"aus diesen gründen\s+(?:hat|entscheidet|erkennt|wird)\b", re.I)
# Level 1 denotes a major section. Consecutive headings without intervening
# body text are common, e.g. Vorlagefragen > erste Frage > Zulässigkeit.
_RULES = [
    (1, "operative", r"tenor|entscheidungstenor|ausspruch"),
    (1, "costs", r"(?:zu den |zur )?kosten(?:entscheidung)?"),
    (1, "facts", r"(?:zum )?(?:tatbestand|sachverhalt|ausgangs(?:verfahren|rechtsstreit)|vorgeschichte|"
                 r"vorverfahren|verfahren vor dem gericht(?:shof)?|anträge der parteien)\b.*"),
    (1, "law", r"(?:zum )?(?:rechtliche[rn]? rahmen|rechtliche[rn]? hintergrund|rechtliche[rn]? kontext|"
               r"rechtliche grundlagen|einschlägige vorschriften|anwendbares recht)"),
    (2, "law", r"(?:unionsrecht|gemeinschaftsrecht|völkerrecht|internationales recht|"
               r"[a-zäöüß]+es recht|(?:die )?(?:richtlinie|verordnung) .+)"),
    (1, "reasons", r"(?:entscheidungsgründe|gründe|rechtliche würdigung|zur klage|"
                   r"zum rechtsmittel|zu den (?:vorlage)?fragen|zur sache)"),
    (3, "jurisdiction", r"(?:zur )?(?:un)?zuständigkeit\b.*"),
    (3, "admissibility", r"(?:zur )?(?:un)?zulässigkeit\b.*"),
    (3, "reasons", r"(?:zur )?begründetheit\b.*"),
    (2, "reasons", r"zu(?:r|m)? (?:den )?.*(?:fragen?|klagegrund|rechtsmittelgrund|klagegründe|"
                   r"rechtsmittelgründe|rüge|einwand|teil des)\b.*"),
    (4, "submissions", r"(?:zum )?(?:vorbringen|ausführungen|argumente|standpunkte|"
                       r"stellungnahmen|vortrag) (?:der|des|im|von) .+|parteivorbringen"),
    (4, "reasons", r"würdigung (?:durch |seitens )?(?:den |des )?gericht(?:s|shof(?:s|es)?)"),
]
_RULES = [(depth, kind, re.compile(pattern)) for depth, kind, pattern in _RULES]


def _heading(line):
    if len(line) > 220 or line.endswith((".", "?", "!", ";", ",", "“", "»")):
        return None
    clean = _PREFIX.sub("", line).casefold().rstrip(" :")
    for depth, kind, pattern in _RULES:
        if pattern.fullmatch(clean):
            return depth, kind
    if clean.startswith(("zur ", "zum ", "zu den ", "zu der ", "zu dem ")):
        return 3, None  # Preserve a specific legal issue under its parent.
    return None


def _margins(candidates):
    """Select a monotone sequence, ignoring isolated dates and numbered lists."""
    # Dynamic programming allows isolated missing numbers and ignores restarts
    # within quoted articles. Prefer adjacent numbers over coincidental jumps.
    paths = {}
    for start, number in candidates:
        previous = max((paths[k] for k in range(number-3, number) if k in paths),
                       key=lambda p: p[0] + (p[2] == number-1), default=None)
        score = 1 if previous is None else previous[0] + 1 + (previous[2] == number-1)
        if number not in paths or score > paths[number][0]:
            paths[number] = (score, start, number, previous)
    node = max(paths.values(), key=lambda p: p[0], default=None)
    result = {}
    if node and node[0] >= 3:
        while node:
            result[node[1]] = node[2]
            node = node[3]
    return result


def _chunks(text, start, end, numbers):
    """Balance chunks and prefer margin, line and sentence breaks in this order."""
    words = list(re.finditer(r"\S+", text[start:end]))
    length = len(words)
    pos = 0
    while pos < length:
        stop = length
        if length - pos > 400:
            target = pos + (length - pos) / round((length - pos) / 270)
            def penalty(i):
                absolute = start + words[i].start()
                if absolute in numbers:
                    extra = 0
                elif "\n" in text[start + words[i-1].end():absolute]:
                    extra = 60
                elif words[i-1][0].endswith((".", "?", "!", ";")):
                    extra = 95
                else:
                    extra = 240
                return abs(i - target) + extra
            stop = min(range(pos+150, min(length-150, pos+400)+1), key=penalty)
        yield start + words[pos].start(), start + words[stop-1].end()
        pos = stop


def segment(text: str) -> list[dict]:
    """Return ordered passages with heading paths and evidenced margin ranges."""
    spans, stack, candidates = [], [], []
    left, heading, kind = 0, "", "unknown"
    for match in _LINE.finditer(text):
        line = match[0].strip()
        if not line:
            continue
        start = match.start() + len(match[0]) - len(match[0].lstrip())
        lead = _TENOR.match(text, start)
        if lead:
            spans.append((left, start, heading, kind))
            left, heading, kind = start, "Tenor", "operative"
            break
        marker = _heading(line)
        if marker:
            spans.append((left, start, heading, kind))
            depth, category = marker
            while stack and stack[-1][0] >= depth:
                stack.pop()
            parent = stack[-1][2] if stack else "unknown"
            if not category or (depth == 4 and category == "reasons"
                                and parent in {"admissibility", "jurisdiction"}):
                category = parent
            stack.append((depth, line, category))
            left, heading, kind = match.end(), " › ".join(s[1] for s in stack), category
        elif kind != "operative" and (rn := _MARGIN.match(line)):
            candidates.append((start, int(rn[1])))
    spans.append((left, len(text), heading, kind))
    numbers = _margins(candidates)
    offsets = sorted(numbers)
    blocks = []
    for left, right, heading, kind in spans:
        for start, end in _chunks(text, left, right, numbers):
            first = bisect_right(offsets, start) - 1
            last = bisect_right(offsets, end - 1) - 1
            lower = max(first, 0)
            if lower <= last and offsets[lower] < left:
                lower += 1
            blocks.append(dict(text=text[start:end], heading=heading, kind=kind,
                               start=start, end=end,
                               rn_start=numbers[offsets[lower]] if lower <= last else None,
                               rn_end=numbers[offsets[last]] if lower <= last else None))
    return blocks
