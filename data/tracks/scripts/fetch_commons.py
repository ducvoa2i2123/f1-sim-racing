"""Download the few public-domain / CC reference maps used to place demolished circuits.

usage: python -I fetch_commons.py <out dir>
Slow on purpose: Wikimedia answers 429 to quick successive downloads.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

UA = {"User-Agent": "track-geometry-research/1.0 (offline dataset build)"}
TITLES = ["Caesars Palace Grand Prix circuit aerial photo 1983-06-19.jpg", "Phoenix Grand Prix Route - 1991.svg",
          "Circuit Monsanto.png", "Circuit Zeltweg.png", "Sebring International Raceway - Historical (1952).svg"]


def get(url):
    for attempt in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(max(15 * (attempt + 1), int(e.headers.get("Retry-After") or 0)))
    raise RuntimeError("still rate-limited: " + url)


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    q = dict(action="query", titles="|".join("File:" + t for t in TITLES), prop="imageinfo",
             iiprop="url|extmetadata|size", format="json", formatversion=2)
    pages = json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(q)))["query"]["pages"]
    meta = {}
    for p in pages:
        if "imageinfo" not in p:
            print("missing", p["title"])
            continue
        i = p["imageinfo"][0]
        m = i["extmetadata"]
        name = re.sub(r"[^A-Za-z0-9.]+", "_", p["title"][5:])
        meta[name] = dict(page=i["descriptionurl"], size=[i["width"], i["height"]],
                          **{k: re.sub("<[^>]+>", "", m.get(k, {}).get("value", "")).strip()
                             for k in ("LicenseShortName", "Artist", "ImageDescription", "Credit", "DateTimeOriginal")})
        dst = os.path.join(out, name)
        if not os.path.exists(dst) or os.path.getsize(dst) == 0:
            time.sleep(6)
            data = get(i["url"].split("?")[0])
            with open(dst, "wb") as f:
                f.write(data)
        print(name, meta[name], flush=True)
    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
