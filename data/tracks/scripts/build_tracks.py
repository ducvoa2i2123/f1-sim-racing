"""Build data/tracks/circuits/*.json and index.json.

usage: python -I build_tracks.py <download dir> [--only id,id] [--no-widths] [--jobs 8]

The download dir holds what the fetch_*.py scripts and three git clones produced (see SOURCES.md).
"""
import argparse
import json
import math
import os
import sys
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402
from scipy.ndimage import gaussian_filter1d  # noqa: E402
from scipy.spatial import cKDTree  # noqa: E402

import digitised as dg  # noqa: E402
from config import CIRCUITS, COUNTRY, DIRECTION, OUTLINE_SPECS, TUMFTM, TURNS_ALT  # noqa: E402
from facts import parse_list  # noqa: E402
from osm_match import Network, chain_ways, snap, trace  # noqa: E402
from register_outlines import KEEP, network, outline  # noqa: E402
from tracklib import (apply_sim, fit_loop, limit_radius, load_json, loop_length, open_loop, resample, roll_to,  # noqa: E402
                      signed_area, similarity, smooth_through, soften, svg_loop, svg_path_points, svg_paths,
                      to_lonlat, to_xy, trim_small_loops)

OUT = os.path.dirname(HERE)
SRC = {
    "bacinger": dict(name="bacinger/f1-circuits (GeoJSON)", url="https://github.com/bacinger/f1-circuits",
                     licence="MIT", version="fda4a2f74728fa033c81ba8d3b628966a4a095d2"),
    "julesr0y": dict(name="julesr0y/f1-circuits-svg", url="https://github.com/julesr0y/f1-circuits-svg",
                     licence="CC BY 4.0", version="0996346652a4b0aab8debefc1e06b2adfb0f670f"),
    "tumftm": dict(name="TUMFTM/racetrack-database", url="https://github.com/TUMFTM/racetrack-database",
                   licence="LGPL-3.0", version="e59595d1f3573b30d1ded6a08984935b957688e0"),
    "osm": dict(name="OpenStreetMap", url="https://www.openstreetmap.org/copyright", licence="ODbL 1.0"),
    "usgs_topo": dict(name="USGS 1:24,000 topographic map, Riverside East, California (1967, photorevised)",
                      url="https://ngmdb.usgs.gov/topoview/", licence="Public domain (US Government work)"),
    "usgs_aerial": dict(name="USGS National High Altitude Photography, 19 June 1983 (via Wikimedia Commons)",
                        url="https://commons.wikimedia.org/wiki/File:Caesars_Palace_Grand_Prix_circuit_aerial_photo_1983-06-19.jpg",
                        licence="Public domain (US Government work)"),
    "phoenix_map": dict(name="Phoenix Grand Prix Route - 1991.svg, Will Pittenger (Wikimedia Commons)",
                        url="https://commons.wikimedia.org/wiki/File:Phoenix_Grand_Prix_Route_-_1991.svg",
                        licence="Public domain"),
    "monsanto_map": dict(name="Circuit Monsanto.png (Wikimedia Commons)",
                         url="https://commons.wikimedia.org/wiki/File:Circuit_Monsanto.png", licence="Public domain"),
    "zeltweg_map": dict(name="Circuit Zeltweg.png (Wikimedia Commons)",
                        url="https://commons.wikimedia.org/wiki/File:Circuit_Zeltweg.png", licence="Public domain"),
}
LIST_URL = "https://en.wikipedia.org/w/index.php?title=List_of_Formula_One_circuits&oldid=1390260464"


def placement(dl, layout, scale=None):
    """The registered outline in metres around its OSM origin."""
    p = load_json(os.path.join(HERE, "placements.json"))[layout]
    length, mode, _, near = OUTLINE_SPECS[layout]
    tpl = outline(dl, layout)
    base = resample(tpl - tpl.mean(0), 900) * (length / loop_length(tpl))
    z, w = complex(*p["z"]), complex(*p["w"])
    if scale:
        z = z / abs(z) * scale
    return apply_sim(base, z, w), p, tpl, length, mode, near


# ------------------------------------------------------------ geometry methods
# Each returns dict(loop, origin, on_road, sources, method, north_up, extra...)
def m_bacinger(dl, cid, cfg):
    f = load_json(f"{dl}/bacinger/repo/circuits/{cfg['ref']}.geojson")["features"][0]
    ll = np.array(f["geometry"]["coordinates"], float)[:, :2]
    o = tuple(ll.mean(0))
    return dict(loop=open_loop(to_xy(ll, o)), origin=o, on_road=None, sources=[dict(SRC["bacinger"], object=cfg["ref"])],
                method="Published geographic centreline, rounded between its vertices.", north_up=True)


def m_chain(dl, cid, cfg):
    osm = load_json(f"{dl}/osm/area/{cid}.json")
    o = network_origin(dl, cid)
    p = open_loop(chain_ways(osm, cfg["ways"], o))
    return dict(loop=p, origin=o, on_road=1.0, sources=[dict(SRC["osm"], object="ways " + ", ".join(map(str, cfg["ways"])))],
                method="OpenStreetMap raceway ways joined end to end.", north_up=True)


def network_origin(dl, cid):
    c = {c["id"]: c for c in load_json(dl + "/julesr0y/repo/circuits.json")}[cid]
    return c["longitude"], c["latitude"]


def m_trace(dl, cid, cfg):
    q, p, tpl, length, mode, near = placement(dl, cfg["layout"])
    net, o = network(dl, cfg["layout"], tpl, length, mode, near)
    pts, share, ways = trace(q, net)
    return dict(loop=open_loop(pts), origin=o, on_road=share, north_up=True,
                sources=[dict(SRC["osm"], object="ways " + ", ".join(map(str, dict.fromkeys(ways)))),
                         dict(SRC["julesr0y"], object=cfg["layout"], used_for="which roads; fills gaps")],
                method="OpenStreetMap vertices followed along the known layout.")


def m_snap(dl, cid, cfg):
    q, p, tpl, length, mode, near = placement(dl, cfg["layout"])
    net, o = network(dl, cfg["layout"], tpl, length, mode, near)
    loop, share, res = snap(q, net)
    shape = dict(SRC["monsanto_map"]) if cid == "monsanto" else dict(SRC["julesr0y"], object=cfg["layout"])
    loop = trim_small_loops(loop)
    return dict(loop=loop, origin=o, on_road=share, north_up=True, smooth=False,
                sources=[dict(SRC["osm"], object="road centrelines in the area"), dict(shape, used_for="layout and corner shape")],
                method="Known layout moved onto the OpenStreetMap road centrelines.")


def refine_score(q, net, limit=15.0):
    """Share of the outline that has a road with the same heading within `limit` metres."""
    d = q[(np.arange(len(q)) + 1) % len(q)] - q
    h = np.arctan2(d[:, 1], d[:, 0])
    tree = cKDTree(np.column_stack([net.mid, 40 * np.cos(2 * net.ang), 40 * np.sin(2 * net.ang)]))
    e = tree.query(np.column_stack([q, 40 * np.cos(2 * h), 40 * np.sin(2 * h)]))[0]
    return float((e < limit).mean())


def m_registered(dl, cid, cfg):
    fit = cfg.get("keep_scale")
    q, p, tpl, length, mode, near = placement(dl, cfg["layout"], scale=None if fit else 1.0)
    net, _ = network(dl, cfg["layout"], tpl, length, mode, near)
    share = refine_score(q, net)
    return dict(loop=q, origin=tuple(p["origin"]), on_road=share, north_up=True, smooth=False, quality="scaled_outline",
                sources=[dict(SRC["julesr0y"], object=cfg["layout"]), dict(SRC["osm"], used_for="position and rotation")],
                method=("Published outline; scale, position and rotation fitted to OpenStreetMap." if fit else
                        "Published outline scaled to the official length; position and rotation found on OpenStreetMap."))


def m_hanoi(dl, cid, cfg):
    osm = load_json(dl + "/osm/hist/attic_2020-03-20.json")
    w = [e for e in osm["elements"] if e["type"] == "way" and e["id"] == 761985295][0]
    o = (105.7625, 21.014)
    p = to_xy([(g["lon"], g["lat"]) for g in w["geometry"]], o)
    return dict(loop=open_loop(p), origin=o, on_road=1.0, north_up=True,
                sources=[dict(SRC["osm"], object="way 761985295, version 2 (16 March 2020)")],
                method="The circuit as mapped in OpenStreetMap in March 2020, when construction had just finished.",
                start=np.array([-133.0, -81.0]) + 0.53 * np.array([462.0, 349.0]), start_acc=60,
                start_src="Read off Formula 1's published circuit map: about half way along the pit straight. Not surveyed.")


def m_phoenix(dl, cid, cfg):
    """The outline is drawn on the street grid, so x and y are stretched to the real street positions."""
    o = network_origin(dl, cid)
    osm = load_json(f"{dl}/osm/area/phoenix.json")
    st = {}
    for e in osm["elements"]:
        if e["type"] == "way" and e.get("geometry"):
            st.setdefault(e.get("tags", {}).get("name"), []).append(to_xy([(g["lon"], g["lat"]) for g in e["geometry"]], o))

    def pos(name, axis, lo, hi):  # median position of a straight street between two cross streets
        p = np.vstack(st[name])
        k = p[(p[:, 1 - axis] > lo) & (p[:, 1 - axis] < hi)]
        return float(np.median(k[:, axis]))
    ns = [pos(n, 0, -400, 200) for n in ("North 5th Avenue", "North 3rd Avenue", "South 1st Street", "South 3rd Street")]
    ew = [pos("East Jackson Street", 1, 150, 460), pos("West Jefferson Street", 1, -550, 0),
          pos("West Washington Street", 1, -550, 0), pos("West Adams Street", 1, -550, -250)]
    s = svg_loop(f"{dl}/julesr0y/repo/circuits/minimal/black/phoenix-2.svg")
    knot = lambda v, near: float(np.median(v[np.abs(v - near) < 1.2]))  # noqa: E731
    d = resample(s, 4000)
    kx = [knot(d[:, 0], v) for v in (71.5, 145.8, 300.5, 378.5)]
    ky = [knot(d[:, 1], v) for v in (-331.5, -251.5, -209.5, -168.5)]

    def warp(v, k, t):
        a, b = (t[1] - t[0]) / (k[1] - k[0]), (t[-1] - t[-2]) / (k[-1] - k[-2])
        return np.where(v < k[0], t[0] + a * (v - k[0]), np.where(v > k[-1], t[-1] + b * (v - k[-1]), np.interp(v, k, t)))
    loop = np.column_stack([warp(d[:, 0], kx, ns), warp(d[:, 1], ky, ew)])
    return dict(loop=open_loop(loop), origin=o, on_road=None, north_up=True, smooth=False, quality="geographic",
                sources=[dict(SRC["osm"], object="downtown Phoenix street positions"),
                         dict(SRC["julesr0y"], object="phoenix-2", used_for="corner shapes"),
                         dict(SRC["phoenix_map"], used_for="street names, start line, turn numbers")],
                method="Layout pinned to eight OpenStreetMap street lines. The loop east of 3rd Street (turns 5 to 8) no "
                       "longer exists and follows the outline.",
                start=np.array([ns[0] - 18, ew[1]]), start_acc=40, start_src="Read off the public-domain route map.")


def m_riverside(dl, cid, cfg):
    m = np.array(dg.RIVERSIDE_USGS, float) * [dg.RIVERSIDE_PX_M, -dg.RIVERSIDE_PX_M]
    c = m.mean(0)
    m = m - c
    s = svg_loop(f"{dl}/julesr0y/repo/circuits/minimal/black/riverside-1.svg")
    base = resample(s - s.mean(0), 3000) * (5271 / loop_length(s))
    d = np.vstack([a + (b - a) * np.linspace(0, 1, max(2, int(np.hypot(*(b - a)) / 10)), endpoint=False)[:, None]
                   for a, b in zip(m, m[1:])])
    best = None
    for rot in range(0, 360, 10):
        z, w = np.exp(1j * math.radians(rot)), 0
        for _ in range(60):
            e, j = cKDTree(base).query(apply_sim(d, z, w))
            ok = e <= np.percentile(e, 92)
            z, w = similarity(d[ok], base[j[ok]])
        if best is None or np.minimum(e, 80).mean() < best[0]:
            best = (np.minimum(e, 80).mean(), z, w)
    z, w = 1 / best[1], -best[2] / best[1]
    q = apply_sim(base, z, w)  # outline on the map
    i, j = (int(np.argmin(np.hypot(*(q - p).T))) for p in (m[-1], m[0]))
    n = len(q)
    fwd = [q[(i + k) % n] for k in range((j - i) % n + 1)]
    bwd = [q[(i - k) % n] for k in range((i - j) % n + 1)]
    turn9 = np.array(min(fwd, bwd, key=len))
    t9 = turn9[(np.hypot(*(turn9 - m[-1]).T) > 60) & (np.hypot(*(turn9 - m[0]).T) > 60)][::8]
    (px, py), (lon, lat) = dg.RIVERSIDE_PX_REF
    o = tuple(to_lonlat((np.array([[px, -py]]) * dg.RIVERSIDE_PX_M - c) * -1, (lon, lat))[0])
    return dict(loop=open_loop(np.vstack([m, t9])), origin=o, on_road=None, north_up=True, quality="geographic",
                origin_acc=30, sources=[dict(SRC["usgs_topo"]), dict(SRC["julesr0y"], object="riverside-1", used_for="Turn 9")],
                method="Digitised from the topographic map (reading error about 10 m). Turn 9 comes from the outline, "
                       "because the map shows the version rebuilt in 1969.")


def m_caesars(dl, cid, cfg):
    p = open_loop(smooth_through(np.array(dg.CAESARS_AERIAL, float) * [1, -1]))
    k = 3650 / loop_length(p)
    strip = np.array([1030.0, -900.0])  # Las Vegas Boulevard / hotel tower in the photo ...
    o0 = network_origin(dl, cid)
    m = (p - strip) * k + [190.0, -60.0]  # ... and in OpenStreetMap
    return dict(loop=m, origin=o0, on_road=None, north_up=True, smooth=False, quality="geographic", origin_acc=100,
                sources=[dict(SRC["usgs_aerial"])],
                method="Digitised from an aerial photo of the finished track and scaled to the official length. The same "
                       "scale puts the roads either side of the site 632 m apart; OpenStreetMap says 635 m. Parked cars "
                       "hide part of the southern leg, which is interpolated.")


def m_avus(dl, cid, cfg):
    osm = load_json(f"{dl}/osm/area/avus.json")
    o = network_origin(dl, cid)
    rel = [e for e in osm["elements"] if e["type"] == "relation" and e["id"] == 7737313][0]
    ways = {e["id"]: e for e in osm["elements"] if e["type"] == "way"}
    ids = [m["ref"] for m in rel["members"] if m["type"] == "way"]
    k = ids.index(233307349)  # northbound carriageway first, north curve, then back down
    pts, node = [], None
    for i in ids[k:] + ids[:k]:
        g = to_xy([(q["lon"], q["lat"]) for q in ways[i]["geometry"]], o)
        n = ways[i]["nodes"]
        if node is not None and n[0] != node:
            raise ValueError(f"AVUS chain breaks at way {i}")
        pts.append(g if node is None else g[1:])
        node = n[-1]
    p = np.vstack(pts)
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    p = np.column_stack([np.interp(np.arange(0, s[-1], 2.0), s, p[:, c]) for c in (0, 1)])
    apex = int(np.argmax(np.hypot(*(p - p[0]).T)))
    back = cKDTree(p[apex:])
    for i in range(apex):  # move the south hairpin until the lap has the official length
        gap, j = back.query(p[i])
        lap = 2.0 * (apex + j - i) + math.pi * gap / 2
        if lap <= 8300:
            break
    a, b = p[apex + j], p[i]
    u = (a - p[apex + j - 5]) / np.hypot(*(a - p[apex + j - 5]))
    mid, r = (a + b) / 2, (b - a) / 2
    th = np.linspace(0, math.pi, 14)[1:-1, None]
    hairpin = mid - r * np.cos(th) + u * np.hypot(*r) * np.sin(th)
    return dict(loop=open_loop(np.vstack([p[i:apex + j + 1:8], hairpin])), origin=o, on_road=None, north_up=True, quality="geographic",
                sources=[dict(SRC["osm"], object="relation 7737313")],
                method="Both carriageways and the north curve from OpenStreetMap. The south hairpin is gone; it is a plain "
                       "half circle placed where the lap reaches the official 8,300 m, so its position and shape are inferred. "
                       "The banked north curve was demolished; the flat road that replaced it is used.")


METHOD = dict(bacinger=m_bacinger, chain=m_chain, trace=m_trace, snap=m_snap, registered=m_registered, hanoi=m_hanoi,
              phoenix=m_phoenix, riverside=m_riverside, caesars=m_caesars, avus=m_avus)


# ------------------------------------------------------------ start line, widths
def start_from_svg(dl, layout, loop):
    """Start line of the 26 circuits that julesr0y draws in detail: (xy, racing direction)."""
    f = f"{dl}/julesr0y/repo/circuits/detailed/black/{layout}.svg"
    if not os.path.exists(f):
        return None
    subs = [s for d in svg_paths(f) for s in svg_path_points(d)]
    line, arrow = subs[-2], subs[-1]
    r = fit_loop(svg_loop(f"{dl}/julesr0y/repo/circuits/minimal/black/{layout}.svg"), loop)
    d = arrow[1] - (arrow[0] + arrow[2]) / 2
    d = complex(*d) * r["z"]
    return apply_sim(line[:4].mean(0)[None], r["z"], r["w"])[0], np.array([d.real, d.imag]), r["mean"]


def widths(dl, cid, loop):
    a = np.loadtxt(f"{dl}/tumftm/repo/tracks/{TUMFTM[cid]}.csv", delimiter=",")
    keep = np.r_[True, np.hypot(*np.diff(a[:, :2], axis=0).T) > 0.01]
    a = a[keep]
    r = fit_loop(a[:, :2], loop)
    q = apply_sim(a[:, :2], r["z"], r["w"])
    d, j = cKDTree(q).query(loop)
    right, left = (a[j, 3], a[j, 2]) if r["reversed"] else (a[j, 2], a[j, 3])
    f = lambda v: [round(float(x), 2) if e < 10 else None for x, e in zip(v, d)]  # noqa: E731
    return dict(right_m=f(right), left_m=f(left), coverage=round(float((d < 10).mean()), 3),
                note="Distance from the centreline to the track edge, right and left of the driving direction. "
                     "null where the measured layout is more than 10 m away.",
                source=dict(SRC["tumftm"], object=f"tracks/{TUMFTM[cid]}.csv"))


HANOI_TURNS = ["T1", "T2-T3", "T4", "T5", "T6", "T7-T8", "T9", "T10", "T11-T12"] + [f"T{i}" for i in range(13, 24)]


def corners(p, names):
    """Split the lap into left and right arcs (radius under 400 m) and name them in driving order.

    The names follow Formula 1's 23-turn map; three pairs of turns form one continuous arc.
    """
    n = int(loop_length(p) / 2.3)
    q = resample(p, n)
    d = np.roll(q, -1, axis=0) - q
    h = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
    step = loop_length(p) / n
    k = np.gradient(gaussian_filter1d(h, 8, mode="nearest"), step)
    side = np.where(np.abs(k) > 1 / 400, np.sign(k), 0)
    out, i = [], 0
    while i < n:
        j = i
        while j < n and side[j] == side[i]:
            j += 1
        angle = math.degrees(h[min(j, n - 1)] - h[i])
        if side[i] and abs(angle) > 8:
            out.append(dict(from_m=round(i * step), to_m=round(j * step), angle_deg=abs(round(angle)),
                            side="left" if side[i] > 0 else "right"))
        i = j
    if len(out) != len(names):
        raise ValueError(f"{len(out)} arcs found, {len(names)} expected")
    return [dict(name=a, **b) for a, b in zip(names, out)]


# ------------------------------------------------------------ assembling one file
def build(args):
    dl, cid, with_widths = args
    cfg = CIRCUITS[cid]
    if cid == "hanoi":
        f = dict(name="Hanoi Street Circuit", on_calendar=False, returning=False, circuit_type="Street circuit",
                 direction="anticlockwise", location="Nam Từ Liêm, Hanoi", country="Vietnam", length_m=5607, turns=23,
                 years=[], grands_prix=0)
    else:
        f = parse_list(dl + "/wiki/list.wikitext")[cfg["article"]]
    direction = DIRECTION.get(cid) or f["direction"]
    g = METHOD[cfg["method"]](dl, cid, cfg)
    loop = g["loop"]
    st = start_from_svg(dl, cfg["layout"], loop) if cfg["layout"] else None
    # driving direction
    reverse = False
    if direction in ("clockwise", "anticlockwise"):
        reverse = (signed_area(loop) > 0) != (direction == "anticlockwise")
    elif st:
        t = roll_to(loop, st[0])
        reverse = float(((t[1] - t[0]) * st[1]).sum()) < 0
    if reverse:
        loop = loop[::-1]
    fine = smooth_through(loop, 1.0) if g.get("smooth", True) else loop
    # Sources mark some street corners with one vertex. 3 m of smoothing gives those a drivable
    # radius and moves the line by less than 0.5 m in a hairpin.
    fine = limit_radius(soften(fine, cfg.get("soften", 3.0)), 6.5)
    start = None
    if st:
        fine = roll_to(fine, st[0])
        start = dict(accuracy_m=int(max(10, math.ceil(st[2] * 3 / 5) * 5)), source="Start line drawn in julesr0y/f1-circuits-svg (detailed)")
    elif "start" in g:
        fine = roll_to(fine, g["start"])
        start = dict(accuracy_m=g["start_acc"], source=g["start_src"])
    spacing = cfg.get("spacing", 5.0)
    p = resample(fine, int(round(loop_length(fine) / spacing)))
    c = p.mean(0)
    origin = to_lonlat(c[None], g["origin"])[0]
    p = np.round(p - c, 2)
    length = loop_length(p)
    official = cfg.get("official", f["length_m"])
    on_road = g["on_road"]
    quality = g.get("quality") or ("geographic" if on_road is None or on_road >= 0.85 else "scaled_outline")
    lay = next((x for c_ in load_json(dl + "/julesr0y/repo/circuits.json") if c_["id"] == cid for x in c_["layouts"]
                if x["layoutId"] == cfg["layout"]), None)
    seasons = None
    if lay:
        ys = []
        for part in lay["seasons"].split(","):
            a, _, b = part.partition("-")
            ys += range(int(a), int(b or a) + 1)
        seasons = [y for y in ys if y in f["years"]]
    if start:
        start = dict(xy=[float(p[0][0]), float(p[0][1])], **start)
    turns_note = None
    if TURNS_ALT.get(cid):
        turns_note = f"The circuit's own Wikipedia article counts {TURNS_ALT[cid]}."
    d = dict(
        schema_version=1, id=cid, name=f["name"], location=f["location"], country=f["country"],
        country_code=COUNTRY[f["country"]],
        status="never_raced" if cid == "hanoi" else "current" if f["on_calendar"] else "past",
        returning_2027=f["returning"], circuit_type=f["circuit_type"], years_raced=f["years"], num_grands_prix=f["grands_prix"],
        official_length_m=official, length_note=cfg.get("length_note"),
        direction=direction, turns=f["turns"], turns_note=turns_note,
        layout=dict(name=cfg.get("layout_name") or (f"Layout used in {lay['seasons'].replace(',', ', ')}" if lay and not f["on_calendar"]
                                                   else "Current Grand Prix layout" if lay else "2020 Grand Prix layout"),
                    f1_seasons=[] if cfg.get("other_layout") else seasons,
                    is_last_f1_layout=None if cid == "hanoi" else not cfg.get("other_layout", False),
                    last_f1_layout_length_m=None if cid == "hanoi" else f["length_m"]),
        start_finish=start, origin_lonlat=[round(float(v), 6) for v in origin], origin_accuracy_m=g.get("origin_acc", 15),
        point_spacing_m=round(length / len(p), 3), num_points=len(p), computed_length_m=round(length, 1),
        length_error_pct=round((length / official - 1) * 100, 2), geometry_quality=quality,
        on_road_share=None if on_road is None else round(float(on_road), 3), north_up_verified=cfg.get("north_up", g["north_up"]),
        method=g["method"], note=cfg.get("note"), source=g["sources"][0], other_sources=g["sources"][1:],
        facts_source=dict(name="Wikipedia (facts only)", url=LIST_URL if cid != "hanoi" else
                          "https://en.wikipedia.org/w/index.php?title=Hanoi_Circuit&oldid=1366347783", article=cfg["article"]),
        source_order_reversed=bool(reverse), corners=corners(p, HANOI_TURNS) if cid == "hanoi" else None,
        centerline_m=p.tolist(), widths=None)
    if cid == "phoenix":
        d["layout"]["name"] = "Layout used in 1991"
    if cid == "hanoi":
        d["length_note"] = "Formula 1 published 5.607 km; Wikipedia says 5.613 km."
    if st and cfg["method"] == "bacinger":
        d["other_sources"].append(dict(SRC["julesr0y"], object=cfg["layout"], used_for="start line"))
    if with_widths and cid in TUMFTM:
        d["widths"] = widths(dl, cid, p)
    return d


def dump(path, obj):
    """Readable JSON with the long numeric arrays on one line."""
    long = {k: obj[k] for k in ("centerline_m",) if k in obj}
    txt = json.dumps({k: ("@" + k if k in long else v) for k, v in obj.items()}, ensure_ascii=False, indent=1)
    for k, v in long.items():
        txt = txt.replace(json.dumps("@" + k), json.dumps(v, separators=(",", ":")))
    w = obj.get("widths")
    if w:
        for k in ("right_m", "left_m"):
            txt = txt.replace(json.dumps(w[k], indent=1).replace("\n", "\n  "), json.dumps(w[k], separators=(",", ":")))
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(txt + "\n")


SUMMARY = ["id", "name", "location", "country", "country_code", "status", "returning_2027", "years_raced", "num_grands_prix",
           "official_length_m", "computed_length_m", "length_error_pct", "direction", "turns", "geometry_quality",
           "point_spacing_m", "num_points", "origin_lonlat"]


def write_index():
    rows = []
    folder = os.path.join(OUT, "circuits")
    for cid in CIRCUITS:
        path = os.path.join(folder, cid + ".json")
        if not os.path.exists(path):
            continue
        d = load_json(path)
        rows.append({**{k: d[k] for k in SUMMARY}, "layout": d["layout"]["name"], "is_last_f1_layout": d["layout"]["is_last_f1_layout"],
                     "has_start_finish": d["start_finish"] is not None, "has_widths": d["widths"] is not None,
                     "source": d["source"]["name"], "licence": d["source"]["licence"], "file": f"circuits/{cid}.json"})
    rows.sort(key=lambda r: (r["id"] != "hanoi", r["name"].casefold()))
    head = dict(schema_version=1, count=len(rows), units="metres; x east, y north; closed loop, first point not repeated; "
                "points follow the driving direction", circuits=rows)
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(head, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("downloads")
    ap.add_argument("--only")
    ap.add_argument("--no-widths", action="store_true")
    ap.add_argument("--jobs", type=int, default=8)
    a = ap.parse_args()
    ids = a.only.split(",") if a.only else list(CIRCUITS)
    os.makedirs(os.path.join(OUT, "circuits"), exist_ok=True)
    failed = []
    with ProcessPoolExecutor(a.jobs) as ex:
        jobs = {cid: ex.submit(build, (a.downloads, cid, not a.no_widths)) for cid in ids}
        for cid, j in jobs.items():
            try:
                d = j.result()
            except Exception as e:  # keep going, report at the end
                failed.append(cid)
                print(f"{cid:18} FAILED {type(e).__name__}: {e}", flush=True)
                continue
            dump(os.path.join(OUT, "circuits", cid + ".json"), d)
            print(f"{cid:18} {d['computed_length_m']:8.0f} / {d['official_length_m']:6} m {d['length_error_pct']:+6.2f}% "
                  f"{d['geometry_quality']:14} road {d['on_road_share']} rev {d['source_order_reversed']} "
                  f"start {bool(d['start_finish'])} widths {d['widths'] and d['widths']['coverage']}", flush=True)
    print(len(write_index()), "circuits in index.json;", "failed:", failed or "none")
    sys.exit(bool(failed))


if __name__ == "__main__":
    main()
