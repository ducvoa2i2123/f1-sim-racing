"""Turn the plain OpenStreetMap answers from `fetch_surroundings.py` into the files the game loads.

usage: python build_surroundings.py <folder with the answers> [circuit id ...]
Writes ../surroundings/<id>.json in the same metres as ../circuits/<id>.json: [east, north].
Hanoi has a script of its own, `hanoi_surroundings.py`, and is left alone.
"""
import json
import math
import re
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tracklib import to_xy  # noqa: E402

DATA = Path(__file__).resolve().parent.parent
# Typical widths in metres, for roads that do not state one.
ROAD_WIDTH = {"motorway": 15, "trunk": 14, "primary": 13, "secondary": 10.5, "tertiary": 8.5, "residential": 6, "unclassified": 6}
MARGIN = 500  # metres round the circuit that are kept
CELL = 3  # metres to a square, for working out what is water
ROW = 0.82  # metres from one row of seats to the next


def tidy(p):
    p = [q for i, q in enumerate(p) if i == 0 or q != p[i - 1]]
    return p[:-1] if len(p) > 1 and p[0] == p[-1] else p


def number(text):
    m = re.match(r"\s*(\d+(\.\d+)?)", text or "")
    return float(m.group(1)) if m else None


def area(ring):
    a = np.array(ring, float)
    b = np.roll(a, -1, 0)
    return float((a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]).sum() / 2)


def simplify(points, slack):
    """Drops points that lie within `slack` metres of a straight line between others."""
    if len(points) < 3:
        return points
    a, b, p = np.array(points[0], float), np.array(points[-1], float), np.array(points[1:-1], float)
    d = b - a
    long = math.hypot(*d)
    off = np.abs(d[0] * (a[1] - p[:, 1]) - (a[0] - p[:, 0]) * d[1]) / long if long else np.hypot(*(p - a).T)
    k = int(off.argmax())
    if off[k] <= slack:
        return [points[0], points[-1]]
    return simplify(points[: k + 2], slack)[:-1] + simplify(points[k + 1:], slack)


def simple_ring(ring, slack):
    """The same for a closed outline."""
    if len(ring) < 5:
        return ring
    far = max(range(len(ring)), key=lambda i: math.dist(ring[i], ring[0]))
    return simplify(ring[: far + 1], slack)[:-1] + simplify(ring[far:] + ring[:1], slack)[:-1]


def join(pieces):
    """Joins ways end to end into closed rings. Whatever does not close is closed with a straight line."""
    pieces = [list(p) for p in pieces if len(p) > 1]
    rings = []
    while pieces:
        ring = pieces.pop()
        going = True
        while going and ring[0] != ring[-1]:
            going = False
            for i, p in enumerate(pieces):
                if p[0] == ring[-1]:
                    ring += p[1:]
                elif p[-1] == ring[-1]:
                    ring += p[-2::-1]
                elif p[-1] == ring[0]:
                    ring = p[:-1] + ring
                elif p[0] == ring[0]:
                    ring = p[:0:-1] + ring
                else:
                    continue
                pieces.pop(i)
                going = True
                break
        rings.append(ring)
    return rings


class Road:
    """The middle of the circuit, for measuring from."""

    def __init__(self, circuit):
        self.p = np.array(circuit["centerline_m"], float)
        self.d = np.roll(self.p, -1, 0) - self.p
        self.size = np.hypot(*self.d.T)
        self.at = np.concatenate([[0], np.cumsum(self.size)[:-1]])
        self.length = float(self.size.sum())

    def place(self, x, y):
        """Metres along the lap, and metres left of the middle."""
        t = np.clip(((x - self.p[:, 0]) * self.d[:, 0] + (y - self.p[:, 1]) * self.d[:, 1]) / self.size**2, 0, 1)
        q = self.p + self.d * t[:, None]
        away = np.hypot(x - q[:, 0], y - q[:, 1])
        i = int(away.argmin())
        side = self.d[i, 0] * (y - self.p[i, 1]) - self.d[i, 1] * (x - self.p[i, 0])
        return self.at[i] + t[i] * self.size[i], math.copysign(away[i], side)

    def point(self, s, left):
        s %= self.length
        i = int(np.searchsorted(self.at, s, "right")) - 1
        u = self.d[i] / self.size[i]
        q = self.p[i] + u * (s - self.at[i])
        return [round(float(q[0] - u[1] * left), 1), round(float(q[1] + u[0] * left), 1)]

    def gap(self, ring):
        """Shortest distance from an outline to the middle of the road, or 0 if they cross."""
        a = np.array(ring, float)
        edge = np.roll(a, -1, 0) - a
        size = np.maximum((edge**2).sum(1), 1e-9)
        rough = np.hypot(*(self.p - a.mean(0)).T)
        q = self.p[rough <= rough.min() + 2 * np.hypot(*(a - a.mean(0)).T).max() + 6][:, None]
        t = np.clip(((q - a) * edge).sum(2) / size, 0, 1)
        best = np.sqrt((((q - a) - t[..., None] * edge) ** 2).sum(2)).min()
        x, y = q[..., 0], q[..., 1]
        b = a + edge
        spans = (a[:, 1] > y) != (b[:, 1] > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            left = x < edge[:, 0] * (y - a[:, 1]) / edge[:, 1] + a[:, 0]
        return 0.0 if ((spans & left).sum(1) % 2).any() else float(best)


class Water:
    """Works out on a grid of squares which ground is under water, from lakes with islands and from coastlines."""

    def __init__(self, low, high):
        self.low = np.array(low, float)
        self.shape = tuple(np.ceil((np.array(high) - self.low) / CELL).astype(int))  # across, up
        self.wet = np.zeros(self.shape, bool)

    def fill(self, outers, inners):
        """Marks the squares inside `outers` and not inside `inners`."""
        mask = np.zeros(self.shape, bool)
        for ring in outers + inners:
            a = (np.array(ring, float) - self.low) / CELL
            b = np.roll(a, -1, 0)
            for j in range(max(0, int(a[:, 1].min())), min(self.shape[1] - 1, int(a[:, 1].max()) + 1) + 1):
                y = j + 0.5
                cross = (a[:, 1] > y) != (b[:, 1] > y)
                if not cross.any():
                    continue
                xs = np.sort(a[cross, 0] + (y - a[cross, 1]) * (b[cross, 0] - a[cross, 0]) / (b[cross, 1] - a[cross, 1]))
                for p, q in zip(xs[::2], xs[1::2]):
                    i0, i1 = max(0, math.ceil(p - 0.5)), min(self.shape[0], math.floor(q - 0.5) + 1)
                    if i1 > i0:
                        mask[i0:i1, j] ^= True
        self.wet |= mask

    def sea(self, coasts):
        """Everything on the right of the coastlines, which is how they are always drawn."""
        if not coasts:
            return
        wall = np.zeros(self.shape, bool)
        wet, dry = [], []
        for line in coasts:
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                long = math.hypot(bx - ax, by - ay)
                if not long:
                    continue
                for k in range(int(long / (CELL * 0.4)) + 2):
                    t = min(1, k * CELL * 0.4 / long)
                    x, y = ax + (bx - ax) * t, ay + (by - ay) * t
                    i, j = int((x - self.low[0]) / CELL), int((y - self.low[1]) / CELL)
                    if 0 <= i < self.shape[0] and 0 <= j < self.shape[1]:
                        wall[i, j] = True
                if long > CELL:
                    mx, my, nx, ny = (ax + bx) / 2, (ay + by) / 2, (by - ay) / long, -(bx - ax) / long
                    for seeds, way in ((wet, 1), (dry, -1)):
                        i, j = int((mx + nx * way * CELL * 2 - self.low[0]) / CELL), int((my + ny * way * CELL * 2 - self.low[1]) / CELL)
                        if 0 <= i < self.shape[0] and 0 <= j < self.shape[1]:
                            seeds.append((i, j))
        parts, count = ndimage.label(~wall)
        votes = np.zeros(count + 1, int)
        for seeds, way in ((wet, 1), (dry, -1)):
            for i, j in seeds:
                votes[parts[i, j]] += way
        votes[0] = 0
        sea = votes[parts] > 0
        self.wet |= ndimage.binary_dilation(sea) & (sea | wall)

    def dry(self, road, wide):
        """Keeps the circuit and its verges out of the water, as bridges and quays do."""
        for (x, y), (dx, dy) in zip(road.p, road.d):
            for t in (0, 0.5):
                i, j, r = (x + dx * t - self.low[0]) / CELL, (y + dy * t - self.low[1]) / CELL, wide / CELL
                i0, i1, j0, j1 = int(i - r), int(i + r) + 2, int(j - r), int(j + r) + 2
                if i1 < 1 or j1 < 1:
                    continue
                i0, j0 = max(0, i0), max(0, j0)
                a, b = np.ogrid[i0:min(i1, self.shape[0]), j0:min(j1, self.shape[1])]
                self.wet[i0:i1, j0:j1] &= (a + 0.5 - i) ** 2 + (b + 0.5 - j) ** 2 > r * r

    def outlines(self):
        """The edges of the water as outlines. An island is joined to the shore by a cut of no width."""
        wet = np.zeros((self.shape[0] + 2, self.shape[1] + 2), bool)
        wet[1:-1, 1:-1] = self.wet
        # Walk round with the water on the left: every edge between a wet and a dry square is one step.
        step = {}
        for i, j in zip(*np.nonzero(wet)):
            for (a, b), (di, dj) in ((((i, j), (i + 1, j)), (0, -1)), (((i + 1, j), (i + 1, j + 1)), (1, 0)), (((i + 1, j + 1), (i, j + 1)), (0, 1)), (((i, j + 1), (i, j)), (-1, 0))):
                if not wet[i + di, j + dj]:
                    step.setdefault(a, []).append(b)
        rings = []
        while step:
            start = here = next(iter(step))
            ring, before = [], None
            while True:
                ring.append(here)
                options = step[here]
                # Where two corners touch, turn towards the water that is already being followed.
                k = 0
                if len(options) > 1 and before:
                    d = (here[0] - before[0], here[1] - before[1])
                    k = max(range(len(options)), key=lambda n: d[0] * (options[n][1] - here[1]) - d[1] * (options[n][0] - here[0]))
                before, here = here, options.pop(k)
                if not options:
                    del step[before]
                if here == start:
                    break
            rings.append([[(i - 1) * CELL + self.low[0], (j - 1) * CELL + self.low[1]] for i, j in ring])
        rings = [simple_ring(r, CELL * 0.8) for r in rings]
        lakes = sorted((r for r in rings if len(r) > 2 and area(r) > 90), key=area)
        for island in (r for r in rings if len(r) > 2 and area(r) < -150):
            home = next((k for k, r in enumerate(lakes) if inside(r, *island[0])), None)
            if home is not None:
                lake = lakes[home]
                i, j = min(((i, j) for i in range(len(lake)) for j in range(len(island))), key=lambda n: math.dist(lake[n[0]], island[n[1]]))
                lakes[home] = lake[: i + 1] + island[j:] + island[: j + 1] + lake[i:]
        # Water that reaches the edge of the map goes on to the horizon.
        ends = [(self.low[k] + 2 * CELL, self.low[k] + (self.shape[k] - 2) * CELL) for k in (0, 1)]
        far = lambda v, k: v - 5000 if v < ends[k][0] else v + 5000 if v > ends[k][1] else v
        return [[[round(far(x, 0), 1), round(far(y, 1), 1)] for x, y in r] for r in lakes]


def inside(ring, x, y):
    hit = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            hit = not hit
    return hit


def smallest_box(ring):
    """The smallest rectangle round an outline: its corners in order."""
    a = np.array(ring, float)
    best = None
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        long = math.hypot(bx - ax, by - ay)
        if long < 1:
            continue
        u = np.array([(bx - ax) / long, (by - ay) / long])
        v = np.array([-u[1], u[0]])
        p, q = a @ u, a @ v
        size = np.ptp(p) * np.ptp(q)
        if best is None or size < best[0]:
            best = (size, [(u * s + v * t).tolist() for s, t in ((p.min(), q.min()), (p.max(), q.min()), (p.max(), q.max()), (p.min(), q.max()))])
    return best and best[1]


def stand(ring, road, half):
    """The front and back edges of a grandstand, so that its seats can face the road."""
    dense = []
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        n = max(1, int(math.hypot(bx - ax, by - ay) / 2))
        dense += [(ax + (bx - ax) * k / n, ay + (by - ay) * k / n) for k in range(n)]
    spots = [road.place(x, y) for x, y in dense]
    size = abs(area(ring))
    middle = road.place(*np.array(ring).mean(0))
    side = 1 if middle[1] > 0 else -1
    s = [((p[0] - middle[0] + road.length * 1.5) % road.length) - road.length / 2 for p in spots]
    d = [p[1] * side for p in spots]
    # One that runs along the road takes the road's own curve.
    if abs(middle[1]) < 75 and min(d) > 0 and max(s) - min(s) < 420 and max(s) - min(s) > 14:
        n = max(2, round((max(s) - min(s)) / 11))
        rows = []
        for k in range(n + 1):
            at = min(s) + (max(s) - min(s)) * min(0.985, max(0.015, k / n))
            near = [q for p, q in zip(s, d) if abs(p - at) < 5.5] or [q for p, q in zip(s, d) if abs(p - at) < 14]
            if near:
                rows.append((at, min(near), max(near)))
        deep = float(np.median([b - a for _, a, b in rows])) if rows else 0
        if len(rows) > 1 and deep > 3 and 0.62 < size / (deep * (max(s) - min(s))) < 1.5:
            deep = min(31, max(5, deep))
            front = float(np.median([a for _, a, _ in rows]))
            line = [max(half + 5, a if abs(a - front) < 9 else front) for _, a, _ in rows]
            line = [sum(line[max(0, k - 1): k + 2]) / len(line[max(0, k - 1): k + 2]) for k in range(len(line))]
            edge = lambda more: [road.point(middle[0] + at, side * (a + more)) for (at, _, _), a in zip(rows, line)]
            return {"front": edge(0), "back": edge(deep), "rows": round(deep / ROW), "at": round(middle[0]), "left": round(middle[1])}
    box = smallest_box(ring)
    if not box or size < 60:
        return None
    away = [abs(road.place((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)[1]) + (0 if math.dist(a, b) > math.dist(b, box[(k + 2) % 4]) else 500) for k, (a, b) in enumerate(zip(box, box[1:] + box[:1]))]
    k = away.index(min(away))
    front, back = [box[k], box[(k + 1) % 4]], [box[(k + 3) % 4], box[(k + 2) % 4]]
    deep = math.dist(front[0], back[0])
    if abs(road.place(*np.mean(front, 0))[1]) < half + 4.5 or road.gap(ring) < half + 2:
        return None
    if deep > 31:
        back = [[f[0] + (b[0] - f[0]) * 31 / deep, f[1] + (b[1] - f[1]) * 31 / deep] for f, b in zip(front, back)]
        deep = 31
    r = lambda pts: [[round(x, 1), round(y, 1)] for x, y in pts]
    return {"front": r(front), "back": r(back), "rows": max(5, round(deep / ROW)), "at": round(middle[0]), "left": round(middle[1])}


def build(cid, raw):
    circuit = json.loads((DATA / "circuits" / f"{cid}.json").read_text(encoding="utf8"))
    road = Road(circuit)
    street = circuit["circuit_type"].startswith("Street")
    half = 6
    low, high = road.p.min(0) - MARGIN, road.p.max(0) + MARGIN
    near = lambda x, y: low[0] <= x <= high[0] and low[1] <= y <= high[1]

    def metres(geometry):
        got = [g for g in geometry or [] if g]
        if not got:
            return []
        return np.round(to_xy(np.array([[g["lon"], g["lat"]] for g in got], float), circuit["origin_lonlat"]), 1).tolist()

    def rings(e, role="outer"):
        if e["type"] == "way":
            return [metres(e.get("geometry"))] if role == "outer" else []
        return join([metres(m.get("geometry")) for m in e.get("members", []) if (m.get("role") or "outer") == role])

    out = {"source": "OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright",
           "note": f"Metres, [east, north], same origin as circuits/{cid}.json. As mapped in December 2026.",
           "buildings": [], "stands": [], "water": [], "green": [], "wood": [], "sand": [], "pitch": [], "parking": [], "roads": []}
    water, coasts = Water(low, high), []
    for e in json.loads((raw / f"{cid}.json").read_text(encoding="utf8"))["elements"]:
        t = e.get("tags", {})
        kind = t.get("highway", "").replace("_link", "")
        if t.get("natural") == "coastline":
            coasts.append(metres(e.get("geometry")))
            continue
        if kind in ROAD_WIDTH or kind == "raceway":
            if t.get("tunnel") in ("yes", "building_passage") or t.get("area") == "yes":
                continue
            p = simplify(tidy_line(metres(e.get("geometry"))), 0.4)
            if len(p) < 2:
                continue
            if kind == "raceway":
                # The circuit draws its own road and pit lane. What is left are link roads and the shorter layouts.
                q = [road.place(*v) for v in resample(p, 10)]
                if np.median([abs(v[1]) for v in q]) < 9 or t.get("service") or re.search(r"pit|box|stand", t.get("name", ""), re.I) or t.get("sport") in ("karting", "bmx", "rc_car"):
                    continue
                if np.median([abs((v[0] + road.length / 2) % road.length - road.length / 2) for v in q]) < 420 and np.median([abs(v[1]) for v in q]) < 45:
                    continue
                out["roads"].append({"width": round(number(t.get("width")) or 9, 1), "points": p, "race": True})
                continue
            width = number(t.get("width")) or (number(t.get("lanes")) or 0) * 3.3 or ROAD_WIDTH[kind]
            out["roads"].append({"width": round(min(26, width), 1), "points": p})
            continue
        if t.get("natural") in ("water", "bay") or t.get("waterway") == "riverbank":
            water.fill([r for r in map(tidy, rings(e)) if len(r) > 2], [r for r in map(tidy, rings(e, "inner")) if len(r) > 2])
            continue
        for ring in map(tidy, rings(e)):
            if len(ring) < 3 or not near(*np.array(ring).mean(0)):
                continue
            size = abs(area(ring))
            seats = t.get("building") in ("grandstand", "bleachers") or t.get("leisure") == "bleachers"
            if seats and size < 9000:
                s = stand(ring, road, half)
                if s:
                    s["roof"] = t.get("covered") == "yes" or "roof:shape" in t or (abs((s["at"] + road.length / 2) % road.length - road.length / 2) < 420 and s["rows"] > 14)
                    out["stands"].append(s)
                elif t.get("building") in (None, "bleachers") or road.gap(ring) < half + 4:
                    continue
                else:
                    out["buildings"].append({"height": 12, "points": simple_ring(ring, 0.5), "kind": "grandstand", "gap": round(road.gap(ring))})
            elif "building" in t:
                if size < 22 or t["building"] in ("roof", "bridge", "container", "carport"):
                    continue
                height = number(t.get("height")) or (number(t.get("building:levels")) or 0) * 3.3 or None
                gap = road.gap(ring)
                if gap < half + (2.5 if street else 7):
                    continue
                item = {"height": height and round(height, 1), "points": simple_ring(ring, 0.5), "kind": t["building"] if t["building"] != "yes" else t.get("amenity", "yes"), "gap": round(gap)}
                if "name" in t and (height or 0) > 30:
                    item["name"] = t["name"]
                out["buildings"].append(item)
            elif size < 40:
                continue
            elif t.get("leisure") in ("pitch", "track", "swimming_pool"):
                if t["leisure"] == "swimming_pool":
                    if road.gap(ring) > half + 6:
                        out["pitch"].append({"kind": "pool", "points": simple_ring(ring, 0.4)})
                elif road.gap(ring) > half + 3:
                    out["pitch"].append({"kind": t.get("sport", t["leisure"]), "points": simple_ring(ring, 0.6)})
            elif t.get("amenity") == "parking":
                if road.gap(ring) > half + 6 and t.get("parking") not in ("underground", "multi-storey", "street_side", "lane"):
                    out["parking"].append(simple_ring(ring, 0.8))
            elif t.get("natural") in ("sand", "beach"):
                out["sand"].append(simple_ring(ring, 0.8))
            elif t.get("natural") in ("wood", "scrub") or t.get("landuse") in ("forest", "orchard"):
                out["wood"].append(simple_ring(ring, 2))
            elif t.get("leisure") in ("park", "garden", "golf_course") or t.get("landuse") in ("grass", "meadow", "recreation_ground", "village_green"):
                out["green"].append(simple_ring(ring, 1))
    water.sea([c for c in coasts if len(c) > 1])
    water.dry(road, 13 if street else 26)
    out["water"] = water.outlines()
    out["stands"] = apart(out["stands"])
    target = DATA / "surroundings" / f"{cid}.json"
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(f"{cid:18}", {k: len(v) for k, v in out.items() if isinstance(v, list)}, target.stat().st_size // 1024, "KB", flush=True)


def tidy_line(p):
    return [q for i, q in enumerate(p) if i == 0 or q != p[i - 1]]


def resample(p, spacing):
    out = []
    for (ax, ay), (bx, by) in zip(p, p[1:]):
        n = max(1, int(math.hypot(bx - ax, by - ay) / spacing))
        out += [(ax + (bx - ax) * k / n, ay + (by - ay) * k / n) for k in range(n)]
    return out + [tuple(p[-1])]


def apart(stands):
    """Leaves out stands that are drawn twice, once as a building and once as rows of seats."""
    kept = []
    for s in sorted(stands, key=lambda s: -s["rows"] * math.dist(s["front"][0], s["front"][-1])):
        middle = np.mean(s["front"] + s["back"], 0)
        if not any(inside(k["front"] + k["back"][::-1], *middle) or inside(s["front"] + s["back"][::-1], *np.mean(k["front"] + k["back"], 0)) for k in kept):
            kept.append(s)
    return kept


def main():
    raw = Path(sys.argv[1])
    for cid in sys.argv[2:] or sorted(p.stem for p in raw.glob("*.json")):
        build(cid, raw)


if __name__ == "__main__":
    main()
