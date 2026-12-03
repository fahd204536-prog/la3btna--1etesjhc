"""Server-side English for Arabic texts (errors, notifications, emails) — dictionary built by /app/scripts/i18n_build.py.

en(text) -> exact match, else template match ({0},{1}… interpolations, parts translated recursively), else split on
separators, else the original text. Use for recipients/requests whose language is English.
"""
import json
import re
from functools import lru_cache
from pathlib import Path

_D = json.loads((Path(__file__).parent / "i18n_en.json").read_text(encoding="utf-8"))
EXACT: dict = _D["exact"]
_AR = re.compile(r"[\u0600-\u06FF]")


def _compile(ar: str, en: str):
    order = [int(n) for n in re.findall(r"\{(\d+)\}", ar)]
    pat = "^" + re.sub(r"\\\{(\d+)\\\}", lambda _m: "((?:(?! — | • ).)*?)", re.escape(ar)) + "$"  # values never span separators
    return re.compile(pat, re.S), order, en


TEMPLATES = [_compile(a, e) for a, e in sorted(_D["templates"].items(), key=lambda kv: -len(re.sub(r"\{\d+\}", "", kv[0])))]
SEPS = [" • ", " — ", " → ", " ← ", "، ", " - ", ": ", "\n"]


@lru_cache(maxsize=4096)
def en(text: str, depth: int = 0) -> str:
    if not text or not _AR.search(text):
        return text
    core = text.strip()
    lead, trail = text[: len(text) - len(text.lstrip())], text[len(text.rstrip()):]
    if core in EXACT:
        return lead + EXACT[core] + trail
    for rx, order, tpl in TEMPLATES:
        m = rx.match(core)
        if m:
            out = tpl
            for i, n in enumerate(order):
                v = m.group(i + 1).strip()  # names/places: exact dictionary hits only, never machine-split
                out = out.replace("{%d}" % n, m.group(i + 1).replace(v, EXACT[v]) if v in EXACT else m.group(i + 1))
            return lead + out + trail
    for sep in SEPS:
        if sep in core:
            return lead + (", " if sep == "، " else sep).join(en(p, depth + 1) for p in core.split(sep)) + trail
    return text


def by_lang(text: str, lang: str) -> str:
    return en(text) if lang == "en" else text
