"""Download the OSM data around each circuit from the Overpass API (one file per circuit).

usage: python -I fetch_osm.py <circuits.json of julesr0y> <out dir> [id ...]
Circuits in ROADS also get the ordinary road network, because they ran on public
roads, on airfields, or on tracks that OSM no longer tags as raceway.
"""
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

URLS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
UA = "track-geometry-research/1.0 (offline dataset build)"
HALF_KM = {"pescara": 11, "spa-francorchamps": 6, "nurburgring": 6, "reims": 5, "avus": 6, "clermont-ferrand": 5,
           "sebring": 5, "rouen": 5, "ain-diab": 5, "porto": 4.5, "bremgarten": 5, "monsanto": 4.5}
ROADS = set("""adelaide ain-diab aintree avus bremgarten caesars-palace clermont-ferrand dallas detroit east-london
long-beach monsanto montjuic nivelles pedralbes pescara phoenix porto reims riverside rouen sebring valencia zeltweg
anderstorp jacarepagua yeongam bugatti baku las-vegas""".split())
ROAD_RE = "^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street|pedestrian|track|" \
          "motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|cycleway|footway|path|busway|construction)$"


def query(cid, lat, lon):
    h = HALF_KM.get(cid, 3.5)
    dy, dx = h / 110.6, h / (111.3 * math.cos(math.radians(lat)))
    bb = f"({lat - dy:.5f},{lon - dx:.5f},{lat + dy:.5f},{lon + dx:.5f})"
    parts = [f"way{bb}[highway=raceway];", f"way{bb}[~'^(abandoned|disused|historic|razed|demolished|was|removed):highway$'~'.'];",
             f"way{bb}[historic=raceway];", f"way{bb}['abandoned:leisure'='track'];"]
    if cid in ROADS:
        parts += [f"way{bb}[highway~'{ROAD_RE}'];", f"way{bb}[aeroway~'^(runway|taxiway|apron)$'];"]
    return f"[out:json][timeout:170];({''.join(parts)});out meta geom;" \
           f"(relation{bb}[type=circuit];relation{bb}[route=raceway];);out meta;"


def fetch(q):
    last = None
    for attempt in range(5):
        url = URLS[attempt % 2]
        try:
            req = urllib.request.Request(url, urllib.parse.urlencode({"data": q}).encode(), {"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=200) as r:
                raw = r.read()
            data = json.loads(raw)
            if data.get("remark"):
                raise RuntimeError(data["remark"])
            return raw
        except Exception as e:  # noqa: BLE001 - retry on anything, report the last error
            last = e
            time.sleep(8 * (attempt + 1))
    raise RuntimeError(last)


def main():
    src, out, only = sys.argv[1], sys.argv[2], set(sys.argv[3:])
    os.makedirs(out, exist_ok=True)
    with open(src, encoding="utf-8") as f:
        circuits = json.load(f)
    for c in circuits:
        cid, dst = c["id"], os.path.join(out, c["id"] + ".json")
        if (only and cid not in only) or os.path.exists(dst):
            continue
        try:
            raw = fetch(query(cid, c["latitude"], c["longitude"]))
        except RuntimeError as e:
            print("FAILED", cid, e, flush=True)
            continue
        with open(dst, "wb") as f:
            f.write(raw)
        print(cid, len(raw), flush=True)
        time.sleep(2)


if __name__ == "__main__":
    main()
