"""Works out where every point of the helmet lies on the painted sheets.

`shell.json` is the left half of the shell as a grid of points, straight out of
`shellGrid()` in `src/driver/helmet/shell.ts`. This lays the grid flat on the
template in `islands.png` with as little stretching as it can, much like
pressing half an orange peel onto paper: the edges of the shell must follow the
edges of the template, and everything between slides to where it is least
distorted. The result goes to `src/driver/helmet/map.ts`.

Only needed again if the shape in `shell.ts` changes.
Run from the project folder:  python data/helmets/flatten.py
Needs Pillow, numpy and scipy.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.optimize import minimize

HERE = Path(__file__).parent
TARGET = HERE.parents[1] / "src" / "driver" / "helmet" / "map.ts"
# The template mirrors about this column.
MIDDLE = 514.35
# How far inside the template each edge of the shell runs, in pixels. The sheets repeat a few pixels on both sides of the cut
# over the crown and down the back: with 4 trimmed off each, words such as BELL and VERSTAPPEN join up.
TRIM = {"crown": 4.0, "eye": 1.5, "rim": 3.0}
# Corners of the half shell on the template: distance from the middle, then down the page.
# The brow is a little outside the template, whose corner there is rounded off.
BROW, BACK, CHIN_TOP, CHIN = (81.0, 57.7), (457.5, 351.0), (0.0, 263.5), (0.0, 393.0)
# Rough edges between the corners. They are pulled onto the template's real edge before use.
EYE_EDGE = [BROW, (100, 100), (135, 150), (172, 195), (176, 220), (168, 240), (130, 255), (60, 263), CHIN_TOP]
RIM_EDGE = [BACK, (400, 350), (300, 358), (200, 362), (100, 382), CHIN]
CROWN_EDGE = [BROW, (125, 28), (180, 10), (250, 3), (330, 20), (390, 55), (440, 110), (475, 180), (480, 240), (470, 300), BACK]
# Every how many columns and rows of the grid to keep. Curves fill in the rest.
KEEP = (2, 4)


class Template:
    """Distance to the edge of the template, positive inside, with both halves averaged."""

    pad = 30

    def __init__(self):
        mask = np.pad((np.asarray(Image.open(HERE / "islands.png").convert("L")) > 200).astype(float), self.pad)
        down, across = np.meshgrid(np.arange(-self.pad, 512), np.arange(500), indexing="ij")
        right, left = (ndimage.map_coordinates(mask, [down + self.pad, MIDDLE + s * across + self.pad], order=1) for s in (1, -1))
        half = right + left > 1
        # Put the mirror image back, so the middle of the chin does not count as an edge.
        both = np.concatenate([half[:, :0:-1], half], 1)
        inside, outside = ndimage.distance_transform_edt(both), ndimage.distance_transform_edt(~both)
        self.origin = half.shape[1] - 1
        self.distance = ndimage.gaussian_filter(np.where(both, inside - 0.5, 0.5 - outside), 2.5)
        self.down, self.across = np.gradient(self.distance)

    def at(self, p):
        """Distance to the edge at each point, and the way straight in from it."""
        spots = [p[:, 1] + self.pad, p[:, 0] + self.origin]
        d, x, y = (ndimage.map_coordinates(a, spots, order=1, mode="nearest") for a in (self.distance, self.across, self.down))
        return d, np.stack([x, y], 1)

    def edge(self, rough, trim):
        """The template's edge between two corners, `trim` pixels inside it. Close to a corner it runs straight."""
        p = spread(np.array(rough, float), 400)
        for _ in range(4):
            d, way = self.at(p)
            p = p - ((d - trim) / ((way**2).sum(1) + 1e-9))[:, None] * way
        clear = np.minimum(*(np.hypot(*(p - corner).T) for corner in (rough[0], rough[-1]))) > 30
        return Edge(ndimage.gaussian_filter1d(spread(np.concatenate([[rough[0]], p[clear], [rough[-1]]]), 600), 4, axis=0, mode="nearest"))


class Edge:
    def __init__(self, line):
        self.line = line
        way = np.gradient(line, axis=0)
        self.side = np.stack([-way[:, 1], way[:, 0]], 1) / np.hypot(*way.T)[:, None]

    def off(self, p):
        """How far each point is to one side of the edge, and which way that is."""
        near = ((p[:, None] - self.line[None]) ** 2).sum(2).argmin(1)
        return ((p - self.line[near]) * self.side[near]).sum(1), self.side[near]


def spread(line, n):
    walked = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    at = np.linspace(0, walked[-1], n)
    return np.stack([np.interp(at, walked, line[:, k]) for k in (0, 1)], 1)


def flatten(shell, template):
    columns, rows, _ = shell.shape
    points = shell.reshape(-1, 3)
    index = np.arange(columns * rows).reshape(columns, rows)
    a, b, c, d = index[:-1, :-1].ravel(), index[1:, :-1].ravel(), index[:-1, 1:].ravel(), index[1:, 1:].ravel()
    triangles = np.concatenate([np.stack([a, b, c], 1), np.stack([b, d, c], 1)])

    # Each triangle's own shape, laid flat. The page is seen from the other side, hence the minus sign.
    p0, p1, p2 = (points[triangles[:, k]] for k in range(3))
    e1, e2 = p1 - p0, p2 - p0
    length = np.linalg.norm(e1, axis=1)
    x = e1 / length[:, None]
    normal = np.cross(e1, e2)
    area = np.linalg.norm(normal, axis=1) / 2
    y = np.cross(normal / (2 * area[:, None]), x)
    corner = np.zeros((len(triangles), 2, 2))
    corner[:, 0, 0] = length
    corner[:, 0, 1], corner[:, 1, 1] = (e2 * x).sum(1), -(e2 * y).sum(1)
    inverse = np.linalg.inv(corner)
    weights = np.stack([-inverse[:, 0] - inverse[:, 1], inverse[:, 0], inverse[:, 1]], 1)

    # First guess: a plain blend between the four edges.
    edges = {k: template.edge(rough, TRIM[k]) for k, rough in (("eye", EYE_EDGE), ("rim", RIM_EDGE), ("crown", CROWN_EDGE))}
    eye, rim, crown = spread(edges["eye"].line, columns), spread(edges["rim"].line, columns), spread(edges["crown"].line, rows)
    u, v = np.linspace(0, 1, columns)[:, None, None], np.linspace(0, 1, rows)[None, :, None]
    flat = (1 - v) * eye[:, None] + v * rim[:, None] + (1 - u) * (crown[None] - (1 - v) * np.array(BROW) - v * np.array(BACK))
    flat = flat.reshape(-1, 2)

    def stretch(p):
        return np.einsum("tka,tkb->tab", p[triangles], weights)

    scale = np.sqrt(np.abs(np.linalg.det(stretch(flat)) * area).sum() / area.sum())
    share = area / area.mean()
    sliding = [("eye", index[1:-1, 0]), ("rim", index[1:-1, -1]), ("crown", index[0, 1:-1])]
    # The middle of the chin stays in the middle, and the corners stay put.
    free = np.ones_like(flat, bool)
    free[index[-1], 0] = False
    flat[index[-1], 0] = 0
    corners = [index[0, 0], index[0, -1], index[-1, 0], index[-1, -1]]
    flat[corners] = BROW, BACK, CHIN_TOP, CHIN
    free[corners] = False

    def cost(z, soft, pull):
        """How stretched the triangles are, which soars as one folds over, plus how far the edges have strayed."""
        p = flat.copy()
        p[free] = z
        j = stretch(p) / scale
        det = np.linalg.det(j)
        root = np.sqrt(det**2 + soft**2)
        size = (det + root) / 2
        top = (j**2).sum((1, 2)) / 2 + (det**2 + 1) / 4
        total = (share * top / size).sum()
        turned = np.stack([np.stack([j[:, 1, 1], -j[:, 1, 0]], 1), np.stack([-j[:, 0, 1], j[:, 0, 0]], 1)], 1)
        slope = (j + det[:, None, None] / 2 * turned) / size[:, None, None]
        slope -= (top * (1 + det / root) / 2 / size**2)[:, None, None] * turned
        slope *= (share / scale)[:, None, None]
        out = np.zeros_like(p)
        np.add.at(out, triangles, np.einsum("tab,tkb->tka", slope, weights))
        for edge, which in sliding:
            off, way = edges[edge].off(p[which])
            total += pull * (off**2).sum()
            out[which] += 2 * pull * off[:, None] * way
        return total, out[free]

    z = flat[free]
    for soft, pull in ((1, 0.05), (0.3, 0.2), (0.1, 1), (0.03, 3), (0.01, 10)):
        z = minimize(cost, z, (soft, pull), jac=True, method="L-BFGS-B", options={"maxiter": 800, "maxfun": 1200, "maxcor": 20}).x
    flat[free] = z
    j = stretch(flat)
    big, small = np.linalg.svd(j, compute_uv=False).T
    print("folded triangles:", (np.linalg.det(j) <= 0).sum())
    print("pixels per metre:", np.percentile(np.sqrt(big * small), [5, 50, 95]).round(), " longer than wide by", np.percentile(big / small, [50, 90, 99]).round(2))
    return flat.reshape(columns, rows, 2)


def main():
    flat = flatten(np.array(json.loads((HERE / "shell.json").read_text())), Template())
    kept = flat[:: KEEP[0], :: KEEP[1]]
    lines = "\n".join("  [" + ", ".join(f"[{x:.1f}, {y:.1f}]" for x, y in column) + "]," for column in kept + 0.0)
    TARGET.write_text(f"""import type {{ V2 }} from '../../car/frame';

/**
 * Where the left half of the shell lies on a helmet sheet: distance from the
 * middle of the page, then distance down it, in pixels of the 1024 x 512
 * originals. Columns run from the brow to the chin and rows from the eye opening
 * to the bottom edge, as in `shellGrid`. Made by `data/helmets/flatten.py`.
 */
export const FLAT: V2[][] = [
{lines}
];
""", encoding="utf-8", newline="\n")
    print(f"{TARGET.name}: {kept.shape[0]} x {kept.shape[1]} points")
    return flat


if __name__ == "__main__":
    main()
