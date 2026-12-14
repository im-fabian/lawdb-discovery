"""Conservative cleanup of judgment text. Statistical folding is never for display."""
from html.parser import HTMLParser
import re
import unicodedata


class _HTMLText(HTMLParser):
    blocks = {"br", "div", "p", "li", "tr", "td", "th", "hr", "h1", "h2", "h3", "h4", "h5", "h6"}
    skip = {"head", "style", "script"}

    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.skip:
            self.hidden += 1
        elif not self.hidden and tag in self.blocks:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self.skip:
            self.hidden = max(0, self.hidden - 1)
        elif not self.hidden and tag in self.blocks:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


_HTML = re.compile(r"<(?:html|body|div|p|br|table|span|h[1-6])(?:\s|/?>)", re.I)
_SPACE = re.compile(r"\s+")
# Full lines only. Bare integers are often margin numbers, and case citations
# within the reasoning are part of the judgment even where they contain ECLI.
_ARTIFACT = re.compile(
    r"(?:"
    r"_|[-–—_=*·•.]{3,}"
    r"|[-–—] [0-9]{1,4} [-–—]"
    r"|S\. ?[0-9]{1,5}|Avis juridique important|6[0-9]{4}[A-Z]{2}[0-9]{4}(?:\([0-9]+\))?_DE"
    r"|(?:Seite|Page) [0-9]+(?: (?:von|of|/) [0-9]+)?"
    r"|(?:I|II) ?[-–—] ?[0-9]{1,6}"
    r"|(?:[0-9]+ )?ECLI:EU:[CTF]:[0-9]{4}:[0-9]+(?: [0-9]+)?"
    r"|EUR[-‑–]Lex(?: [-–—] (?:[0-9A-Z()_]+|DE|EN|FR|EUR[-‑–]Lex))*"
    r"|(?:https?://)?(?:eur-lex|curia)\.europa\.eu/\S*(?: [0-9]+/[0-9]+)?"
    r"|CURIA [-–—] Dokumente"
    r"|(?:URTEIL|BESCHLUSS) VOM [0-9]{1,2}\. ?[0-9]{1,2}\. ?[0-9]{4} [-–—] "
    r"(?:RECHTSSACHE|VERBUNDENE RECHTSSACHEN) [CTF][-‑–][0-9]+/[0-9]{2,4}(?: P)?"
    r")", re.I,
)
_INVISIBLE = str.maketrans("", "", "\u200b\u2060\ufeff\x00")
_UMLAUTS = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue"})
_SUBJECT_LABELS = {"TRAN.IAPA": "Ausgleichs- und Unterstützungsleistungen für Flug- und Fahrgäste"}


def clean_text(raw: str) -> str:
    """Preserve source spelling and line structure, including stand-alone margin numbers."""
    if _HTML.search(raw):
        parser = _HTMLText()
        parser.feed(raw)
        parser.close()
        raw = "".join(parser.parts)
    raw = unicodedata.normalize("NFC", raw.translate(_INVISIBLE))
    if "\xad" in raw:
        raw = re.sub(r"(?<=\w)\xad[ \t]*\r?\n[ \t]*(?=\w)", "", raw).replace("\xad", "")
    lines = []
    for line in raw.splitlines():
        line = _SPACE.sub(" ", line).strip()
        if line and not _ARTIFACT.fullmatch(line):
            lines.append(line)
    return "\n".join(lines)


def fold(text: str) -> str:
    """Normalize equivalent German spellings for analysis, never for source offsets."""
    return unicodedata.normalize("NFC", text).casefold().translate(_UMLAUTS)


def canonical_subjects(codes: list[str], labels: list[str]) -> list[str]:
    """Resolve historical variants by stable code without mutating the supplied labels."""
    return list(dict.fromkeys(_SUBJECT_LABELS.get(code, label) for code, label in zip(codes, labels, strict=True)))


def body(raw: str) -> str:
    """Strip a verified preamble or EUR-Lex table of contents, retaining early questions."""
    text = clean_text(raw)
    start = re.search(r"(?im)\bfolgendes\s+(?:[^\n]{1,100}\n)?'? *(?:urteil|urteü)(?: *\(\d+\))*[ :*]*(?:\n|(?=\[|\d))", text)
    if start:
        return text[start.end():].strip()
    abstract = re.match(
        r"(?i)^urteil des gerichts[^\n]{0,160} vom [\s\S]{1,500}?"
        r"\((?:verbundene )?rechtssachen? [^)]*\)\n", text)
    if abstract and text[abstract.end():].strip():
        return text[abstract.end():].strip()
    if text.startswith("EUR-Lex - "):
        legacy = re.search(r"(?i)\bEntscheidungsgründe\s+1\s*[A-ZÄÖÜ]",text)
        if legacy:
            return text[legacy.start():]
    reasons = list(re.finditer(r"(?im)^entscheidungsgründe[ :]*$", text))
    if reasons:
        # Legacy EUR-Lex has the same heading in the navigation and body.
        return text[reasons[1 if len(reasons)>1 else 0].start():]
    return text
