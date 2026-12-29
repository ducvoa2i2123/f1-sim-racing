"""Download what stands round the 22 circuits of the 2026 calendar, from OpenStreetMap.

usage: python -I fetch_surroundings.py <out dir> [circuit id ...]
Writes <out dir>/<id>.json, the plain Overpass answers. `build_surroundings.py` turns them into the files the game loads.
Answers that are already there are kept, so it can be stopped and started again.
"""
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
CIRCUITS = HERE.parent / "circuits"
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
UA = "track-geometry-research/1.0 (offline dataset build)"
# The 22 races of the calendar as announced in March 2026. Sepang, added later in the year, is not one of them.
CALENDAR = ["melbourne", "shanghai", "suzuka", "miami", "montreal", "monaco", "catalunya", "spielberg", "silverstone", "spa-francorchamps",
            "hungaroring", "zandvoort", "monza", "madring", "baku", "marina-bay", "austin", "mexico-city", "interlagos", "las-vegas", "lusail", "yas-marina"]
MARGIN = 520  # metres round the circuit


def box(cid):
    c = json.loads((CIRCUITS / f"{cid}.json").read_text(encoding="utf8"))
    lon, lat = c["origin_lonlat"]
    xs, ys = zip(*c["centerline_m"])
    up, across = 111_200, 111_320 * math.cos(math.radians(lat))
    return (lat + (min(ys) - MARGIN) / up, lon + (min(xs) - MARGIN) / across, lat + (max(ys) + MARGIN) / up, lon + (max(xs) + MARGIN) / across)


def query(cid):
    b = ",".join(f"{v:.5f}" for v in box(cid))
    return f"""[out:json][timeout:180];
(
 way({b})[building]; relation({b})[building];
 way({b})[natural~"^(water|wood|scrub|sand|beach|coastline|bay)$"]; relation({b})[natural~"^(water|wood|sand|beach)$"];
 way({b})[waterway=riverbank]; way({b})[leisure~"^(stadium|park|pitch|track|garden|golf_course|bleachers|marina|swimming_pool)$"]; relation({b})[leisure~"^(park|golf_course)$"];
 way({b})[landuse~"^(grass|forest|meadow|farmland|recreation_ground|village_green|orchard|vineyard)$"]; relation({b})[landuse~"^(forest|grass)$"];
 way({b})[highway~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|primary_link|secondary_link|trunk_link)$"];
 way({b})[highway=raceway]; way({b})[highway=service][name~"[Pp]it"]; way({b})[service=pit_lane]; way({b})[amenity=parking];
);
out body geom({b});"""


def whole_waters(cid):
    """Rivers and lakes with islands, uncut. The other question cuts them off at the edge of the map, which can turn them inside out."""
    b = ",".join(f"{v:.5f}" for v in box(cid))
    return f'[out:json][timeout:180];relation({b})[natural=water];out body geom;'


def ask(text):
    data = urllib.parse.urlencode({"data": text}).encode()
    for n in range(8):
        req = urllib.request.Request(SERVERS[n % len(SERVERS)], data=data, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=240) as r:
                answer = json.load(r)
            if "remark" in answer and not answer["elements"]:
                raise ValueError(answer["remark"])
            return answer
        except Exception as e:  # busy servers say so in many ways
            print("   retry", n + 1, type(e).__name__, str(e)[:90], flush=True)
            time.sleep(15 * (n + 1))
    return None


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    missed = []
    for cid in sys.argv[2:] or CALENDAR:
        target = out / f"{cid}.json"
        if target.exists():
            continue
        answer = ask(query(cid))
        waters = answer and ask(whole_waters(cid))
        if waters is None:
            missed.append(cid)
            continue
        whole = {e["id"]: e for e in waters["elements"]}
        answer["elements"] = [whole.get(e["id"], e) if e["type"] == "relation" else e for e in answer["elements"]]
        target.write_text(json.dumps(answer), encoding="utf8")
        print(f"{cid:20} {len(answer['elements']):6} things {target.stat().st_size // 1024:7} KB", flush=True)
        time.sleep(6)
    print("done" if not missed else f"MISSED {missed}")


if __name__ == "__main__":
    main()
