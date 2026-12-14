"""Independent procedural tags. Evidence marks a mention, not the court's conclusion."""
import re

# Keep offsets in the source string. Lowercasing or casefolding the source first
# would break them for historical spellings and names such as "İstanbul".
_COURT = (r"(?:[\w-]*gericht(?:e[sn]?|s|shof(?:es|s)?)?|EuGH|EuG|"
          r"Gerichtshöfe|Gerichtshöfen)")
_ACTION = (r"(?:\w*klagen?|klageschrift|klagegr(?:und(?:es|s)?|ünde[n]?)|antrag(?:es|s)?|"
           r"anträge[n]?|rechtsmittel(?:s|n)?|rechtsbehelf(?:s|e[n]?)?|"
           r"vorabentscheidungsersuchen[s]?|vorlagefragen?|vorabentscheidungsfragen?|"
           r"fragen?|vorbringen[s]?|rügen?|einreden?|beschwerden?)")
# Restrict free intervening words to short grammatical links. In particular a
# competent authority and a permissible administrative measure are not hits.
_JURIS = re.compile(
    rf"\b(?:(?:un)?zuständigkeit\s+(?:(?:des|der|dieses|dieser|eines|von)\s+)?"
    rf"(?:\w+en\s+){{0,2}}{_COURT}|"
    rf"{_COURT}\s+(?:(?:ist|sei|sind|seien|wäre|war)\s+)?"
    rf"(?:für\s+(?:die|eine|das|den)\s+(?:Entscheidung|Beantwortung|Auslegung|Prüfung|Klage)"
    rf"[^.;!?]{{0,70}}?\s+)?"
    rf"(?:(?:nicht|offensichtlich|ausschließlich|örtlich|sachlich|international)\s+){{0,2}}"
    rf"(?:un)?zuständig|"
    rf"zuständige[nrs]?\s+(?:\w+e[nrs]?\s+)?{_COURT}|"
    r"gerichtliche[nrs]?\s+zuständigkeit|unzuständigkeitseinrede|einrede der unzuständigkeit)\b", re.I)
_ADMISS = re.compile(
    rf"\b(?:(?:un)?zulässigkeit\s+(?:(?:der|des|einer|eines|dieser|dieses|von|ihrer|ihres)\s+)?"
    rf"(?:\w+en\s+){{0,2}}{_ACTION}|"
    rf"{_ACTION}\s+(?:(?:ist|sei|sind|seien|war|wäre|als|für|insoweit|nicht|daher|jedoch|"
    rf"somit|offensichtlich|teilweise|deshalb|jedenfalls|unmittelbar|wird|werden)\s+){{0,5}}"
    rf"(?:un)?zulässig|"
    r"als\s+(?:offensichtlich\s+)?unzulässig\s+(?:abzuweisen|abgewiesen|"
    r"zurückzuweisen|zurückgewiesen|verworfen|zu verwerfen)|"
    r"einrede[n]?\s+der\s+unzulässigkeit|unzulässigkeitseinreden?|zulässigkeitsvoraussetzungen?)\b", re.I)
_BURDEN = re.compile(
    r"\b(?:beweislast\w*|darlegungs(?:last|\s*[-–]\s*und\s+beweislast)|"
    r"last\s+des\s+beweises|beweispflichtig\w*)\b", re.I)
_HEARING = re.compile(
    r"\b(?:rechtliche[snm]?\s+gehörs?|recht(?:s)?\s+auf\s+anhörung|"
    r"recht(?:s)?,?\s+gehört\s+zu\s+werden|anhörungsrecht(?:s|e[n]?)?)\b", re.I)

# Cheap lexical gates avoid running every pattern over the full corpus.
_RULES = {
    "Zuständigkeit": (("zuständig",), _JURIS),
    "Zulässigkeit": (("zulässig",), _ADMISS),
    "Beweislast": (("beweis", "darlegungslast"), _BURDEN),
    "Rechtliches Gehör": (("gehör", "anhörung"), _HEARING),
    "Rechtsschutzinteresse": (("rechtsschutzinteresse",), re.compile(r"\brechtsschutzinteresses?\b", re.I)),
    "Klagebefugnis": (("klagebefug",), re.compile(r"\bklagebefug(?:nis|t\w*)\b", re.I)),
    "Verteidigungsrechte": (("verteidigungsrecht",), re.compile(r"\bverteidigungsrecht(?:s|e[n]?)?\b", re.I)),
    "Rechtskraft": (("rechtskraft",), re.compile(r"\b(?:materielle[nr]?\s+)?rechtskraft\b", re.I)),
}

# Bare section titles are valid evidence without a further noun. Avoid matching
# prefixes such as "Zur Zuständigkeit der Kommission".
_BARE = re.compile(r"(?:[ivx]+\s*[.\-–]\s*)?(?:zur\s+)?(?:un)?(zuständigkeit|zulässigkeit)\s*:?", re.I)


def _excerpt(text, match):
    """Return contiguous source text, clipping the context at word boundaries."""
    lo = max(0, match.start() - 65)
    hi = min(len(text), match.end() + 85)
    if lo:
        while lo < match.start() and not text[lo-1].isspace():
            lo += 1
    if hi < len(text):
        while hi > match.end() and not text[hi].isspace():
            hi -= 1
    return text[lo:hi].strip()


def evidence(block: dict) -> dict[str, str]:
    """Return one literal excerpt per issue. Prefer the most specific heading."""
    result = {}
    headings = (block.get("heading") or "").split(" › ")
    for source in [*reversed(headings), block.get("text") or ""]:
        if not source:
            continue
        bare = _BARE.fullmatch(source.strip())
        if bare:
            result.setdefault(bare[1].capitalize(), source.strip())
        lower = source.lower()
        for name, (gates, regex) in _RULES.items():
            if name in result or not any(gate in lower for gate in gates):
                continue
            match = regex.search(source)
            if match:
                result[name] = _excerpt(source, match)
    return result
