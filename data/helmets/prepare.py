"""Turns the helmet sheets in `sheets/` into the textures the game loads.

All the sheets use one template, so `islands.png` works for every design: white
is the shell, grey is the visor, black is everything else. The backdrops,
photos, drawings and notes on the sheets are all in the black part, and are
replaced with the nearest paint, so none of it can show at a seam.

The drivers who have no sheet get the helmets in `designs.py`, which are painted
from photos of the real ones. There is also a plain design for each team, for
anyone new.

Run from the project folder:  python data/helmets/prepare.py
Add names, such as `norris plain-audi`, to do only those. Each takes a few seconds,
and up to half a minute for the ones in `designs.py`.
Needs Pillow, numpy and scipy, and for `designs.py` the fonts of Windows and Office.
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor, ImageDraw, ImageFilter
from scipy import ndimage
from scipy.interpolate import CloughTocher2DInterpolator

HERE = Path(__file__).parent
OUT = HERE.parents[1] / "src" / "driver" / "helmets"
MAP = HERE.parents[1] / "src" / "driver" / "helmet" / "map.ts"
SIZE = (2048, 1024)
# The outlines on the sheets are soft and differ by a pixel or two, so trim that much before carrying colour outwards.
TRIM = 2
# Colour is carried this far past each island, in sheet pixels. The seams stay clean when the texture is shrunk.
BLEED = 12
SMOKE = (9, 10, 12)
# These two have the visor drawn as a separate piece, with the sun strip on it. On the rest the strip is beside the eye opening.
OWN_VISOR = ["antonelli", "russell"]
# Bolts of the visor catch that were drawn away from where the model has its own: left, top, right, bottom.
REPAIRS = {"russell": (632, 264, 651, 283)}
# The template mirrors about this column.
MIDDLE = 514.85
# Main colour, second colour and accent, picked to suit each car.
PLAIN = {
    "mercedes": ("#c3c7ca", "#101214", "#16cfc0"),
    "ferrari": ("#dc0914", "#f3f3f1", "#15161a"),
    "redbull": ("#0b0c66", "#d81f38", "#f5b512"),
    "mclaren": ("#ff7e00", "#131417", "#2c8a9d"),
    "racingbulls": ("#f3f4f7", "#15178a", "#dd1f36"),
    "alpine": ("#0f6ab4", "#ec8cc6", "#f5f5f5"),
    "haas": ("#f2f2f2", "#d9121c", "#121316"),
    "audi": ("#b9babc", "#ee3a12", "#121316"),
    "williams": ("#1b6ee0", "#090e44", "#f4f6fa"),
    "astonmartin": ("#056a5b", "#0c1513", "#b0672c"),
    "cadillac": ("#f1f1f1", "#0f1012", "#8b8e93"),
}


def fill(sheet, island):
    """Replaces everything outside the island with the nearest colour inside it."""
    nearest = ndimage.distance_transform_edt(~ndimage.binary_erosion(island, iterations=TRIM), return_distances=False, return_indices=True)
    return sheet[tuple(nearest)]


def repair(sheet, left, top, right, bottom):
    """Paints over a small box with a smooth blend of what is round it."""
    x, y = (np.linspace(0, 1, n + 2)[1:-1] for n in (right - left, bottom - top))
    x, y = x[None, :, None], y[:, None, None]
    soft = ndimage.gaussian_filter(sheet.astype(float), (1.5, 1.5, 0))
    across = soft[top:bottom, left - 1 : left] * (1 - x) + soft[top:bottom, right : right + 1] * x
    down = soft[top - 1 : top, left:right] * (1 - y) + soft[bottom : bottom + 1, left:right] * y
    # Lean on whichever pair of edges is nearer.
    near_side, near_end = 1 / np.minimum(x, 1 - x), 1 / np.minimum(y, 1 - y)
    out = sheet.copy()
    out[top:bottom, left:right] = (across * near_side + down * near_end) / (near_side + near_end)
    return out


def visor(name, sheet, island):
    """The smoked visor. Reflections painted on it are toned down, because the game adds real ones."""
    if name not in OWN_VISOR:
        return np.full_like(sheet, SMOKE)
    piece = fill(sheet, island).astype(float)
    # The sun strip is the flat, bright band at the top of the piece.
    strip = np.zeros(island.shape, bool)
    for x in np.flatnonzero(island.any(0)):
        column = np.flatnonzero(island[:, x])
        top = piece[column[0] + 3, x]
        if top.sum() > 200:
            strip[column[0] - 9 : column[0] + 18, x] = True
    soft = ndimage.gaussian_filter1d(piece, 9, axis=1) * 0.3 + np.array(SMOKE) * 0.7
    piece[~strip] = soft[~strip]
    return piece.astype(np.uint8)


def enlarge(sheet):
    """Twice the size, with the stair-steps on slanted edges smoothed out: soften, sharpen, and never go past the colours nearby."""
    big = Image.fromarray(sheet).resize((SIZE[0] * 2, SIZE[1] * 2), Image.BICUBIC)
    low, high = (np.asarray(big.filter(f(5))).astype(float) for f in (ImageFilter.MinFilter, ImageFilter.MaxFilter))
    soft = ndimage.gaussian_filter(np.asarray(big).astype(float), (1.9, 1.9, 0))
    sharp = np.clip(soft + 1.9 * (soft - ndimage.gaussian_filter(soft, (3.2, 3.2, 0))), low, high)
    return Image.fromarray(sharp.astype(np.uint8)).resize(SIZE, Image.BOX)


def clean(name, shell, glass):
    sheet = np.asarray(Image.open(HERE / "sheets" / f"{name}.webp").convert("RGB"))
    if name in REPAIRS:
        sheet = repair(sheet, *REPAIRS[name])
    paint, lens = fill(sheet, shell), visor(name, sheet, glass)
    # Each pixel goes to whichever piece is nearer.
    away = [ndimage.distance_transform_edt(~island) for island in (shell, glass)]
    out = np.where((away[0] <= away[1])[..., None], paint, lens)
    out[np.minimum(*away) > BLEED] = SMOKE
    return enlarge(out)


def places(shell):
    """The point of the helmet that each pixel of a texture lies on, in metres. Every second column and fourth row of `shell.json` is in the map."""
    points = np.array(json.loads((HERE / "shell.json").read_text()))
    numbers = re.findall(r"-?[\d.]+", MAP.read_text(encoding="utf-8").split("FLAT")[1].split("=")[1])
    flat = np.array(numbers, float).reshape(33, 13, 2)
    kept = points[::2, ::4]
    down, across = (np.mgrid[0 : SIZE[1], 0 : SIZE[0]] + 0.5) / 2
    # The map counts down the page to the middle of each pixel.
    where = CloughTocher2DInterpolator(flat.reshape(-1, 2), kept.reshape(-1, 3))(abs(across - MIDDLE), down - 0.5)
    # Past the edges, carry on as at the edge.
    inside = np.isfinite(where[..., 0]) & np.asarray(Image.fromarray(shell).resize(SIZE, Image.NEAREST))
    return where[tuple(ndimage.distance_transform_edt(~inside, return_distances=False, return_indices=True))]


def plain(where, main, second, accent):
    """Simple stripes: a round panel on the crown, and a dark chin whose edge sweeps up along the sides to the back."""
    main, second, accent = (np.array(ImageColor.getrgb(c), float) for c in (main, second, accent))
    x, y, z = np.moveaxis(where, 2, 0)
    art = np.empty_like(where)
    art[:] = main

    def paint(colour, inside):
        """`inside` is the distance in from the edge of the shape, in metres. Half a millimetre of blending keeps the edge smooth."""
        share = np.clip(inside / 0.0005 + 0.5, 0, 1)[..., None]
        art[:] = art * (1 - share) + colour * share

    # The height of the sweep depends only on how far back it is, so it meets itself at the chin and at the back.
    back = np.clip((0.13 - z) / 0.27, 0, 1)
    below = -0.072 + 0.062 * back * back * (3 - 2 * back) - y
    paint(second, np.minimum(below + 0.016, -0.012 - below))
    paint(accent, below)
    paint(second, below - 0.008)
    panel = 0.09 * (1 - np.hypot(x / 0.08, (z + 0.008) / 0.092))
    for colour, wider in ((accent, 0.013), (main, 0.006), (second, 0)):
        paint(colour, np.minimum(panel + wider, y))

    picture = Image.fromarray(art.round().astype(np.uint8))
    draw = ImageDraw.Draw(picture)
    for side in (1, -1):

        def shape(points, colour):
            draw.polygon([((MIDDLE + side * px) * 2, py * 2) for px, py in points], fill=colour)

        # The sun strip, then the visor, whose arms reach up between the chin and the middle of the page.
        shape([(70, 40), (104, 34), (122, 71), (157, 120), (195, 169), (206, 191), (165, 200), (120, 150)], tuple(int(v) for v in second))
        shape([(-2, 400), (134, 400), (134, 372), (196, 372), (196, 512), (-2, 512)], SMOKE)
    return picture


def main():
    islands = np.asarray(Image.open(HERE / "islands.png").convert("L"))
    shell, glass = islands > 200, (islands > 60) & (islands < 200)
    OUT.mkdir(parents=True, exist_ok=True)
    where = places(shell)
    # It needs the tools above, so it can only be read now.
    from designs import DESIGNS

    names = sys.argv[1:] or [p.stem for p in sorted((HERE / "sheets").glob("*.webp"))] + list(DESIGNS) + [f"plain-{team}" for team in PLAIN]
    for name in names:
        if name in DESIGNS:
            picture = DESIGNS[name]().texture()
        else:
            picture = plain(where, *PLAIN[name[6:]]) if name.startswith("plain-") else clean(name, shell, glass)
        target = OUT / f"{name}.webp"
        picture.save(target, quality=90, method=6)
        print(f"{name:20} {target.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
