"""Buildings, water, green areas and roads around the Hanoi circuit, from OpenStreetMap (ODbL).

Usage: python hanoi_surroundings.py raw.json   (raw.json is the Overpass answer to QUERY)
Writes ../surroundings/hanoi.json, in the same metres as ../circuits/hanoi.json: [east, north].
"""
import json
import math
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tracklib import to_xy  # noqa: E402

BOX = "21.0058,105.7535,21.0290,105.7785"
QUERY = f"""[out:json][timeout:120];
(
 way({BOX})[building]; relation({BOX})[building];
 way({BOX})[natural=water]; relation({BOX})[natural=water];
 way({BOX})[leisure~"stadium|park|pitch|track|garden|sports_centre"];
 way({BOX})[landuse~"grass|recreation_ground"];
 way({BOX})[highway~"^(trunk|primary|secondary|tertiary|residential|primary_link|secondary_link|trunk_link)$"];
);
out body geom;"""

HERE = Path(__file__).resolve().parent
TRACK = json.loads((HERE.parent / "circuits" / "hanoi.json").read_text(encoding="utf8"))
LINE = np.array(TRACK["centerline_m"], float)
# Typical widths in metres, for roads that do not state one.
ROAD_WIDTH = {"trunk": 16, "primary": 14, "secondary": 11, "tertiary": 9, "residential": 6}
KEEP_CLEAR = 13  # metres from the middle of the track. Anything closer was built after the circuit.


def metres(geometry):
    xy = to_xy(np.array([[g["lon"], g["lat"]] for g in geometry], float), TRACK["origin_lonlat"])
    return np.round(xy, 1).tolist()


def rings(e):
    """Outer edges only. Courtyards are left filled in."""
    if e["type"] == "way":
        yield metres(e["geometry"])
        return
    for m in e.get("members", []):
        if m.get("role") == "outer" and m.get("geometry"):
            yield metres(m["geometry"])


def tidy(p):
    p = [q for i, q in enumerate(p) if i == 0 or q != p[i - 1]]
    return p[:-1] if len(p) > 1 and p[0] == p[-1] else p


def number(text):
    m = re.match(r"\s*(\d+(\.\d+)?)", text or "")
    return float(m.group(1)) if m else None


def gap(ring):
    """Shortest distance from a ring to the middle of the track, or 0 if they cross."""
    a = np.array(ring, float)
    edge = np.roll(a, -1, 0) - a
    size = np.maximum((edge**2).sum(1), 1e-9)
    # Only the part of the track that could be the nearest matters.
    rough = np.hypot(*(LINE - a.mean(0)).T)
    q = LINE[rough <= rough.min() + 2 * np.hypot(*(a - a.mean(0)).T).max() + 1][:, None]
    t = np.clip(((q - a) * edge).sum(2) / size, 0, 1)
    best = np.sqrt((((q - a) - t[..., None] * edge) ** 2).sum(2)).min()
    x, y = q[..., 0], q[..., 1]
    b = a + edge
    spans = (a[:, 1] > y) != (b[:, 1] > y)
    with np.errstate(divide="ignore", invalid="ignore"):
        left = x < edge[:, 0] * (y - a[:, 1]) / edge[:, 1] + a[:, 0]
    return 0.0 if ((spans & left).sum(1) % 2).any() else float(best)


def main(raw):
    out = {"source": "OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright",
           "note": "Metres, [east, north], same origin as circuits/hanoi.json. The city as mapped today, not in 2020.",
           "buildings": [], "water": [], "green": [], "pitch": [], "roads": [], "on_track": []}
    for e in json.loads(Path(raw).read_text(encoding="utf8"))["elements"]:
        t = e["tags"]
        kind = t.get("highway", "").replace("_link", "")
        if kind in ROAD_WIDTH:
            width = number(t.get("width")) or (number(t.get("lanes")) or 0) * 3.4 or ROAD_WIDTH[kind]
            out["roads"].append({"width": round(width, 1), "points": metres(e["geometry"])})
            continue
        for ring in map(tidy, rings(e)):
            if len(ring) < 3:
                continue
            if "building" in t:
                height = number(t.get("height")) or (number(t.get("building:levels")) or 0) * 3.3 or None
                item = {"height": height and round(height, 1), "points": ring}
                if "name" in t:
                    item["name"] = t["name"]
                item["kind"] = t["building"]
                near = gap(ring)
                item["gap"] = round(near)
                out["on_track" if near < KEEP_CLEAR else "buildings"].append(item)
            elif t.get("natural") == "water":
                out["water"].append(ring)
            elif t.get("leisure") in ("pitch", "track"):
                out["pitch"].append({"kind": t.get("sport", t["leisure"]), "points": ring})
            elif t.get("leisure") in ("park", "garden") or "landuse" in t:
                out["green"].append(ring)
    target = HERE.parent / "surroundings" / "hanoi.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print({k: len(v) for k, v in out.items() if isinstance(v, list)}, target.stat().st_size)


main(sys.argv[1])
