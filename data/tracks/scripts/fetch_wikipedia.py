"""Download the Wikipedia circuit list and each circuit's article (wikitext, facts only).

usage: python -I fetch_wikipedia.py <out dir>
Writes list.wikitext, articles.json {title: {revid, timestamp, wikitext}}.
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

API = "https://en.wikipedia.org/w/api.php?"
UA = "track-geometry-research/1.0 (offline dataset build)"


def get(titles):
    q = dict(action="query", prop="revisions", rvprop="content|ids|timestamp", rvslots="main", format="json",
             formatversion=2, redirects=1, titles="|".join(titles))
    req = urllib.request.Request(API + urllib.parse.urlencode(q), headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        d = json.load(r)["query"]
    back = {x["to"]: x["from"] for x in d.get("redirects", []) + d.get("normalized", [])}
    out = {}
    for p in d["pages"]:
        if "revisions" in p:
            v = p["revisions"][0]
            out[p["title"]] = dict(revid=v["revid"], timestamp=v["timestamp"], asked=back.get(p["title"], p["title"]),
                                   wikitext=v["slots"]["main"]["content"])
    return out


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    lst = get(["List of Formula One circuits"])["List of Formula One circuits"]
    with open(os.path.join(out, "list.wikitext"), "w", encoding="utf-8") as f:
        f.write(lst["wikitext"])
    table = lst["wikitext"].split("|+ Formula One circuits")[1]
    titles = {m.group(1).split("#")[0] for m in re.finditer(r"\n\|-[^\n]*\n[^\n]*?\[\[(?!File)([^\]|]+)", table)}
    titles = sorted(titles | {"Hanoi Circuit", "Vietnamese Grand Prix"})
    arts = {"List of Formula One circuits": lst}
    for i in range(0, len(titles), 10):
        arts.update(get(titles[i:i + 10]))
        time.sleep(1)
    with open(os.path.join(out, "articles.json"), "w", encoding="utf-8") as f:
        json.dump(arts, f, ensure_ascii=False)
    print(len(titles), "titles,", len(arts), "articles")


if __name__ == "__main__":
    main()
