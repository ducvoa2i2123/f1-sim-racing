"""Puts small copies of the drivers' helmets on one picture, for the cars that the cameras do not follow.

Each one is laid out like a map of the world: once round the helmet from left to right,
and from the crown at the top to the neck at the bottom. The order is the same as in
`src/hanoi/rivals/looks.ts`.

Run from the project folder, after `prepare.py`:  python data/helmets/grid.py
"""
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

import prepare as P

ORDER = [
    "russell", "antonelli", "leclerc", "hamilton-black", "verstappen", "hadjar", "norris", "piastri", "lawson", "lindblad", "gasly", "colapinto",
    "bearman", "camara", "hulkenberg", "bortoleto", "sainz", "albon", "alonso", "stroll", "perez", "bottas",
]
ACROSS, DOWN, CELL = 4, 6, (384, 256)
# The light copy of the helmet is a stretched ball of this size, in metres, as in `shapes.worker.ts`.
BALL = np.array([0.127, 0.134, 0.16])
VISOR = (8, 9, 12)


def main():
    islands = np.asarray(Image.open(P.HERE / "islands.png").convert("L"))
    where = P.places(islands > 200)
    where[:, : int(P.MIDDLE * 2), 0] *= -1
    # The sun strip is part of the shell on the sheets, so everything but the visor itself is there.
    solid = np.asarray(Image.fromarray(islands > 200).resize(P.SIZE, Image.NEAREST))
    spots = np.argwhere(solid)[::3]
    points = where[spots[:, 0], spots[:, 1]]
    tree = cKDTree(points / np.linalg.norm(points, axis=1, keepdims=True))

    # As three.js lays its pictures round a ball: from the driver's right, past the front, to the left and the back.
    v, u = (np.mgrid[0 : CELL[1], 0 : CELL[0]] + 0.5) / np.array(CELL[::-1])[:, None, None]
    ball = np.stack([-np.cos(u * 2 * np.pi) * np.sin(v * np.pi), np.cos(v * np.pi), np.sin(u * 2 * np.pi) * np.sin(v * np.pi)], 2) * BALL
    away, near = tree.query(ball / np.linalg.norm(ball, axis=2, keepdims=True), k=4)
    # Nothing of the shell is close to the middle of the eye opening. Below its bottom edge there is only the neck.
    glass = (away[..., 0] > 0.022) & (ball[..., 1] > -0.07)

    out = Image.new("RGB", (CELL[0] * ACROSS, CELL[1] * DOWN), "#d8dadc")
    for k, name in enumerate(ORDER):
        sheet = np.asarray(Image.open(P.OUT / f"{name}.webp").convert("RGB").resize(P.SIZE, Image.LANCZOS), float)
        cell = sheet[spots[near, 0], spots[near, 1]].mean(2)
        cell[glass] = VISOR
        out.paste(Image.fromarray(cell.round().astype(np.uint8)), (k % ACROSS * CELL[0], k // ACROSS * CELL[1]))
    target = P.HERE.parents[1] / "src" / "hanoi" / "rivals" / "helmets.webp"
    out.save(target, quality=90, method=6)
    print(f"{target.name}: {len(ORDER)} helmets, {target.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
