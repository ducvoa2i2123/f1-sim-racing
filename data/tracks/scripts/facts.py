"""Read the facts (not the prose) from the Wikipedia list of Formula One circuits."""
import re


def _link(s):
    m = re.search(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", s)
    return (m.group(1), m.group(2) or m.group(1)) if m else (None, s.strip())


def _years(s):
    s = re.sub(r"<ref.*?(?:/>|</ref>)", "", s, flags=re.S)
    s = re.sub(r"\{\{[Ff]1\|(\d{4})\}\}", r"\1", s)
    while re.search(r"\{\{[^{}]*\}\}", s):  # footnotes can contain other templates
        s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    out = []
    for a, b in re.findall(r"(\d{4})(?:\s*[–-]\s*(\d{4}))?", s):
        out += range(int(a), int(b or a) + 1)
    return sorted(set(out))


def parse_list(path):
    """article title -> dict of facts"""
    with open(path, encoding="utf-8") as f:
        t = f.read()
    t = t[t.index("|+ Formula One circuits"):]
    out = {}
    for row in t.split("\n|-")[1:]:
        c = [x.strip() for x in re.split(r"\n\|", row.split("\n|}")[0]) if x.strip()]
        if len(c) != 11:
            continue
        article, name = _link(c[0])
        d = c[3].lower()
        figure8 = "figure of eight" in d
        both = "anti-clockwise" in d and re.search(r"(?<!anti-)clockwise", d)
        out[article] = dict(
            name=name, on_calendar="*" in c[0], returning="agger" in c[0], circuit_type=_link(c[2])[1],
            direction="figure_of_eight" if figure8 else None if both else
            "anticlockwise" if "anti-clockwise" in d else "clockwise",
            location=_link(c[4])[1], country=_link(c[5])[1],
            length_m=round(float(re.search(r"onvert\|([\d.]+)\|km", c[6]).group(1)) * 1000),
            turns=int(re.match(r"\D*(\d+)", c[7]).group(1)), years=_years(c[9]),
            grands_prix=int(re.search(r"(\d+)\s*$", c[10]).group(1)))
    return out
