"""Write preview.html: every circuit as inline SVG on one page, Hanoi first.

usage: python -I preview.py
"""
import html
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402

from tracklib import load_json  # noqa: E402

OUT = os.path.dirname(HERE)
SIZE, PAD = 220, 16
CSS = """
:root{color-scheme:light}
body{margin:0;padding:24px;background:#f4f5f3;color:#1b1f1d;font:14px/1.4 system-ui,"Segoe UI",sans-serif}
h1{font-size:22px;margin:0 0 4px}.lead{margin:0 0 20px;max-width:900px;color:#4a524e}
.key span{display:inline-block;margin-right:18px}.key i{display:inline-block;width:18px;height:4px;vertical-align:middle;margin-right:6px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(236px,1fr));gap:12px}
article{background:#fff;border:1px solid #dde1de;border-radius:6px;padding:8px 10px 10px}
article.vn{grid-column:span 2;grid-row:span 2;border:2px solid #c8102e}
svg{display:block;width:100%;height:auto}h2{font-size:15px;margin:4px 0 2px}p{margin:0;color:#4a524e;font-size:12.5px}
.bad{color:#a02c00}
"""


def card(row, d):
    p = np.array(d["centerline_m"])
    lo, hi = p.min(0), p.max(0)
    k = (SIZE - 2 * PAD) / max(hi - lo)
    q = (p - (lo + hi) / 2) * [k, -k] + SIZE / 2
    step = max(1, len(q) // 700)
    path = "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in q[::step]) + "Z"
    col = "#1d4e89" if d["geometry_quality"] == "geographic" else "#b35c00"
    # direction arrow a little after the first point
    i = max(2, len(q) // 40)
    t = q[(i + 2) % len(q)] - q[i - 2]
    t = t / np.hypot(*t)
    n = np.array([-t[1], t[0]])
    a = " ".join(f"{x:.1f},{y:.1f}" for x, y in (q[i] + t * 6, q[i] - t * 3 + n * 4, q[i] - t * 3 - n * 4))
    start = ""
    if d["start_finish"]:
        s = q[1] - q[0]
        s = np.array([-s[1], s[0]]) / np.hypot(*s) * 7
        start = f'<line x1="{q[0][0]-s[0]:.1f}" y1="{q[0][1]-s[1]:.1f}" x2="{q[0][0]+s[0]:.1f}" y2="{q[0][1]+s[1]:.1f}" stroke="#111" stroke-width="2.2"/>'
    bar_m = 1000 if max(hi - lo) > 1500 else 500
    bar = (f'<path d="M8 {SIZE-6}h{bar_m*k:.1f}" stroke="#777" stroke-width="1.5"/>'
           f'<text x="8" y="{SIZE-10}" font-size="8" fill="#666">{bar_m} m</text>')
    e = html.escape
    years = d["years_raced"]
    when = "never raced" if not years else str(years[0]) if len(years) == 1 else f"{years[0]}–{years[-1]}, {d['num_grands_prix']} GP"
    err = d["length_error_pct"]
    return (f'<article class="{"vn" if d["id"] == "hanoi" else ""}"><svg viewBox="0 0 {SIZE} {SIZE}" role="img" aria-label="{e(d["name"])}">'
            f'<path d="{path}" fill="none" stroke="{col}" stroke-width="{2.6 if d["id"] != "hanoi" else 2}" stroke-linejoin="round"/>'
            f'<polygon points="{a}" fill="#c8102e"/>{start}{bar}</svg><h2>{e(d["name"])}</h2>'
            f'<p>{e(d["location"])}, {e(d["country"])} · {when}</p><p>{d["official_length_m"]/1000:.3f} km official, '
            f'<span class="{"bad" if abs(err) > 3 else ""}">{d["computed_length_m"]/1000:.3f} km here ({err:+.1f}%)</span></p>'
            + (f'<p>{e(d["note"])}</p>' if d["note"] and d["layout"]["is_last_f1_layout"] is False else "") + "</article>")


def main():
    idx = load_json(os.path.join(OUT, "index.json"))
    cards = [card(r, load_json(os.path.join(OUT, r["file"]))) for r in idx["circuits"]]
    page = (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
            f'<title>Formula 1 circuit centrelines</title><style>{CSS}</style></head><body><h1>Formula 1 circuit centrelines</h1>'
            f'<p class="lead">{idx["count"]} circuits, north up, each scaled to fit its box. The red arrow shows the driving '
            f'direction; the black line is the start, where known.</p><p class="key"><span><i style="background:#1d4e89"></i>'
            f'geographic</span><span><i style="background:#b35c00"></i>scaled outline</span></p><br><main>{"".join(cards)}</main>'
            f'<p style="margin-top:20px">Map data © OpenStreetMap contributors (ODbL). Track data: bacinger/f1-circuits (MIT), '
            f'julesr0y/f1-circuits-svg (CC BY 4.0). Full credits in SOURCES.md.</p></body></html>')
    with open(os.path.join(OUT, "preview.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print("preview.html", len(cards), "circuits", len(page) // 1024, "kB")


if __name__ == "__main__":
    main()
