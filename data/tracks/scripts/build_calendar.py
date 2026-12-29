"""Write calendar.json: the facts and a small outline of each circuit the game races on, for the Tracks page.

usage: python -I build_calendar.py
Reads circuits/<id>.json. The order is that of the 2026 season as announced in March, then Hanoi.
"""
import json
import math
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent
ROUNDS = ["melbourne", "shanghai", "suzuka", "miami", "montreal", "monaco", "catalunya", "spielberg", "silverstone", "spa-francorchamps",
          "hungaroring", "zandvoort", "monza", "madring", "baku", "marina-bay", "austin", "mexico-city", "interlagos", "las-vegas", "lusail", "yas-marina"]
# How people say where a race is, when the town is not what they would call it.
PLACES = {"catalunya": "Barcelona", "spa-francorchamps": "Spa", "hungaroring": "Budapest", "madring": "Madrid", "marina-bay": "Singapore", "las-vegas": "Las Vegas",
          "miami": "Miami", "monaco": "Monaco", "lusail": "Lusail", "yas-marina": "Abu Dhabi", "mexico-city": "Mexico City", "interlagos": "São Paulo", "hanoi": "Hanoi"}

# Formula 1's own count, where the article the facts come from counts differently.
TURNS = {"melbourne": 14, "spa-francorchamps": 19}


def simplify(points, slack):
    """Douglas and Peucker's way of dropping points that lie within `slack` metres of a straight line."""
    if len(points) < 3:
        return points
    (ax, ay), (bx, by) = points[0], points[-1]
    long = math.hypot(bx - ax, by - ay)
    worst, at = 0, 0
    for i, (x, y) in enumerate(points[1:-1], 1):
        off = abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / long if long else math.hypot(x - ax, y - ay)
        if off > worst:
            worst, at = off, i
    if worst <= slack:
        return [points[0], points[-1]]
    return simplify(points[: at + 1], slack)[:-1] + simplify(points[at:], slack)


def main():
    out = []
    for cid in ROUNDS + ["hanoi"]:
        c = json.loads((DATA / "circuits" / f"{cid}.json").read_text(encoding="utf8"))
        points = [tuple(p) for p in c["centerline_m"]]
        half = len(points) // 2
        line = simplify(points[: half + 1], 4)[:-1] + simplify(points[half:] + points[:1], 4)[:-1]
        out.append({
            "id": cid, "name": c["name"], "place": PLACES.get(cid, c["location"]), "country": c["country"], "code": c["country_code"],
            "length": c["official_length_m"], "turns": TURNS.get(cid, c["turns"]), "street": c["circuit_type"].startswith("Street"),
            "outline": [[round(x), round(y)] for x, y in line],
        })
    rows = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in out)
    (DATA / "calendar.json").write_text(f"[\n{rows}\n]\n", encoding="utf8")
    print(len(out), "circuits,", sum(len(r["outline"]) for r in out), "points,", (DATA / "calendar.json").stat().st_size, "bytes")


if __name__ == "__main__":
    main()
