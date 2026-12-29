"""Check the finished files. Reads only circuits/*.json and index.json, plus OSM extracts if given.

usage: python -I verify_tracks.py [download dir]
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402
from scipy.spatial import cKDTree  # noqa: E402

from tracklib import load_json, loop_length, resample, signed_area, to_lonlat, to_xy  # noqa: E402

OUT = os.path.dirname(HERE)


def crossings(p):
    """Number of places where the loop crosses itself."""
    q = np.roll(p, -1, axis=0)
    d = q - p
    n = len(p)
    tree = cKDTree((p + q) / 2)
    r = np.hypot(*d.T).max() * 1.01
    c = 0
    for i, j in tree.query_pairs(r):
        if (j - i) % n in (0, 1, n - 1):
            continue
        cr = d[i][0] * d[j][1] - d[i][1] * d[j][0]
        if abs(cr) < 1e-9:
            continue
        w = p[j] - p[i]
        t, u = (w[0] * d[j][1] - w[1] * d[j][0]) / cr, (w[0] * d[i][1] - w[1] * d[i][0]) / cr
        c += 0 <= t < 1 and 0 <= u < 1
    return c


def osm_points(path, origin, race_only):
    pts = []
    for e in load_json(path)["elements"]:
        t = e.get("tags", {})
        if e["type"] != "way" or not e.get("geometry") or (race_only and "raceway" not in t.values()):
            continue
        if not race_only and "highway" not in t and "aeroway" not in t:
            continue
        g = to_xy([(q["lon"], q["lat"]) for q in e["geometry"] if q], origin)
        for a, b in zip(g, g[1:]):
            m = max(1, int(np.hypot(*(b - a)) / 4))
            pts.append(a + (b - a) * np.linspace(0, 1, m + 1)[:, None])
    return np.vstack(pts) if pts else None


def main():
    dl = sys.argv[1] if len(sys.argv) > 1 else None
    idx = load_json(os.path.join(OUT, "index.json"))
    files = {f[:-5] for f in os.listdir(os.path.join(OUT, "circuits"))}
    problems, notes = [], []
    if {r["id"] for r in idx["circuits"]} != files or idx["count"] != len(files):
        problems.append("index.json does not list the same circuits as the folder")
    if idx["circuits"][0]["id"] != "hanoi":
        problems.append("Hanoi is not first")
    for r in idx["circuits"]:
        d = load_json(os.path.join(OUT, r["file"]))
        cid, bad = d["id"], []
        flat = {**d, "layout": d["layout"]["name"], "is_last_f1_layout": d["layout"]["is_last_f1_layout"],
                "source": d["source"]["name"], "licence": d["source"]["licence"], "file": f"circuits/{cid}.json",
                "has_start_finish": d["start_finish"] is not None, "has_widths": d["widths"] is not None}
        bad += [f"index differs in {k}" for k, v in r.items() if flat[k] != v]
        p = np.array(d["centerline_m"], float)
        s = np.hypot(*(np.roll(p, -1, axis=0) - p).T)
        sp = d["point_spacing_m"]
        if not np.isfinite(p).all() or p.shape != (d["num_points"], 2):
            bad.append("bad point array")
        if s.min() < 0.6 * sp:  # chords get shorter than the arc only in tight corners
            bad.append(f"points too close: {s.min():.2f} m")
        if s.max() > 1.05 * sp:
            bad.append(f"gap of {s.max():.1f} m")
        if s[-1] > 1.05 * sp:
            bad.append("loop does not close")
        v = np.roll(p, -1, axis=0) - p
        h = np.arctan2(v[:, 1], v[:, 0])
        turn = np.degrees(np.abs((np.roll(h, -1) - h + np.pi) % (2 * np.pi) - np.pi))
        # total heading change inside any 15 m; a hairpin of 6 m radius gives about 140 degrees
        k = max(1, int(round(15 / sp)))
        kink = np.convolve(np.r_[turn, turn[:k]], np.ones(k), "valid")
        if turn.max() > 75 or kink.max() > 150:
            i = int(np.argmax(turn))
            bad.append(f"spike: {turn.max():.0f} deg at point {i + 1}")
        x = crossings(p)
        if x != (1 if d["direction"] == "figure_of_eight" else 0):
            bad.append(f"crosses itself {x} times")
        L = loop_length(p)
        err = (L / d["official_length_m"] - 1) * 100
        if abs(L - d["computed_length_m"]) > 1 or abs(err - d["length_error_pct"]) > 0.05:
            bad.append("stored length is wrong")
        if abs(err) > 3:
            notes.append(f"{cid}: length {err:+.1f}% ({L:.0f} m, official {d['official_length_m']} m)")
        if d["direction"] in ("clockwise", "anticlockwise") and (signed_area(p) > 0) != (d["direction"] == "anticlockwise"):
            bad.append("points run against the sourced direction")
        if not 4 <= sp <= 10.5:
            bad.append(f"spacing {sp}")
        if d["start_finish"] and np.hypot(*(p[0] - d["start_finish"]["xy"])) > 0.01:
            bad.append("first point is not the start line")
        w = d["widths"]
        if w:
            a = np.array([v for v in w["right_m"] + w["left_m"] if v is not None])
            if len(w["right_m"]) != len(p) or len(w["left_m"]) != len(p) or a.min() < 2 or a.max() > 20:
                bad.append(f"widths wrong ({a.min()}..{a.max()})")
        for src in [d["source"]] + d["other_sources"]:
            if not all(src.get(q) for q in ("name", "url", "licence")):
                bad.append("source without licence")
        line = f"{cid:18} {L:7.0f} m {err:+5.1f}%  max turn {turn.max():3.0f}  min step {s.min():.2f}"
        check = f"{dl}/osm/check/{cid}.json"
        check = check if os.path.exists(check) else f"{dl}/osm/area/{cid}.json"
        if dl and os.path.exists(check):
            o = d["origin_lonlat"]
            for race in (True, False):
                q = osm_points(check, o, race)
                if q is not None:
                    e = cKDTree(q).query(p)[0]
                    line += f" | {'raceway' if race else 'any road'} median {np.median(e):5.1f} m, within 15 m {np.mean(e < 15):4.0%}"
        print(line + ("   <-- " + "; ".join(bad) if bad else ""))
        problems += [f"{cid}: {b}" for b in bad]
    print(f"\n{len(files)} files checked, {len(problems)} problems")
    print("\n".join(problems))
    print("\nOutside 3 % of the official length:\n" + "\n".join(notes))
    sys.exit(bool(problems))


if __name__ == "__main__":
    main()
