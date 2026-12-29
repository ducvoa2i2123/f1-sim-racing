"""Download the Hanoi circuit as OpenStreetMap had it on 20 March 2020.

usage: python -I fetch_hanoi.py <out file>        (build_tracks.py expects osm/hist/attic_2020-03-20.json)

Way 761985295 was the complete lap at that date. The mapping was later split up and
partly removed, which is why today's map cannot be used.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_osm import fetch  # noqa: E402

QUERY = '[out:json][timeout:170][date:"2020-03-20T00:00:00Z"];way(761985295);out meta geom;'

if __name__ == "__main__":
    os.makedirs(os.path.dirname(os.path.abspath(sys.argv[1])), exist_ok=True)
    with open(sys.argv[1], "wb") as f:
        f.write(fetch(QUERY))
