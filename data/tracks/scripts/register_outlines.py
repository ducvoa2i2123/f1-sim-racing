"""Find where each outline lies on the OSM road network and save it to placements.json.

usage: python -I register_outlines.py <download dir> [layout ...]

Slow (1-6 minutes per circuit, every rotation is tried), which is why the result is kept
in placements.json and build_tracks.py only reads it. Existing entries are kept.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402

from config import OUTLINE_SPECS  # noqa: E402
from digitised import MONSANTO_PNG  # noqa: E402
from osm_match import Network, register  # noqa: E402
from tracklib import load_json, loop_length, open_loop, smooth_through, svg_loop  # noqa: E402

KEEP = {"all": lambda t: t.get("highway") not in ("footway", "path", "cycleway", "track"),
        "any": lambda t: True, "race": lambda t: "raceway" in t.values()}


def outline(dl, layout):
    if layout == "monsanto-1":  # the julesr0y drawing of Monsanto is distorted; this one matches the roads
        return smooth_through(open_loop(np.array(MONSANTO_PNG, float) * [1, -1]))
    return svg_loop(f"{dl}/julesr0y/repo/circuits/minimal/black/{layout}.svg")


def network(dl, layout, tpl, length, mode, near):
    cid = layout.rsplit("-", 1)[0]
    c = {c["id"]: c for c in load_json(dl + "/julesr0y/repo/circuits.json")}[cid]
    origin = (c["longitude"], c["latitude"])
    r = np.hypot(*(tpl - tpl.mean(0)).T).max() * length / loop_length(tpl)
    return Network(load_json(f"{dl}/osm/area/{cid}.json"), origin, keep=KEEP[mode], radius=r + near + 300), origin


def main():
    dl, out = sys.argv[1], os.path.join(HERE, "placements.json")
    done = load_json(out) if os.path.exists(out) else {}
    for layout in sys.argv[2:] or OUTLINE_SPECS:
        if layout in done and not sys.argv[2:]:
            continue
        length, mode, rot, near = OUTLINE_SPECS[layout]
        tpl = outline(dl, layout)
        net, origin = network(dl, layout, tpl, length, mode, near)
        rots = None if rot is None else [rot + d for d in (-4, -2, 0, 2, 4)]
        _, cand = register(tpl, net, length, rots=rots, near=near)
        cand = [c for c in cand if 0.9 < abs(c[0]) < 1.1] or cand[:1]
        z, w, m, inl = cand[0]
        done[layout] = dict(z=[z.real, z.imag], w=[w.real, w.imag], origin=origin, mean_m=round(m, 2),
                            inlier_share=round(inl, 3), runner_up_inlier_share=round(cand[1][3], 3) if cand[1:] else None)
        print(layout, done[layout], flush=True)
        with open(out, "w", encoding="utf-8") as f:
            json.dump(done, f, indent=1)


if __name__ == "__main__":
    main()
