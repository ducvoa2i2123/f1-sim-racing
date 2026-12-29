"""Download today's streets around finished circuits, only to verify their position.

usage: python -I fetch_osm_check.py <out dir> <id> [id ...]
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402

from fetch_osm import fetch  # noqa: E402
from tracklib import load_json, to_lonlat  # noqa: E402


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for cid in sys.argv[2:]:
        dst = os.path.join(out, cid + ".json")
        if os.path.exists(dst):
            continue
        d = load_json(os.path.join(HERE, "..", "circuits", cid + ".json"))
        p = np.array(d["centerline_m"])
        (w, s), (e, n) = to_lonlat(np.array([p.min(0) - 200, p.max(0) + 200]), d["origin_lonlat"])
        raw = fetch(f"[out:json][timeout:170];way({s:.5f},{w:.5f},{n:.5f},{e:.5f})[highway];out tags geom;")
        with open(dst, "wb") as f:
            f.write(raw)
        print(cid, len(raw), flush=True)


if __name__ == "__main__":
    main()
