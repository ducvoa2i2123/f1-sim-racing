"""The tools that `designs.py` paints helmets with.

A design is drawn over a photo of the real helmet, in the photo's own pixels.
`View` knows how that photo was taken, so everything drawn on it can be put in
the right place on the game's helmet. The right side is the left one mirrored,
except for the lettering, which always reads the right way round.
"""
import os
from functools import lru_cache

import numpy as np
from PIL import Image, ImageColor, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage
from scipy.interpolate import RBFInterpolator
from scipy.optimize import least_squares

import prepare as P

# Half as large again as the textures made from sheets, to keep small lettering sharp.
SCALE = int(os.environ.get("HELMET_SCALE", 3))
SIZE = (1024 * SCALE, 512 * SCALE)
# The photos were measured in a window this large, and are drawn at this many times that size.
FRAME, FINE = (762, 709), 3
# Further round than this, in degrees from the front, the photos show nothing, so what is there carries on to the back.
ROUND = 122
# Lettering comes from fonts that Windows has. Without them, `font` falls back on a plain one.
FONTS = "C:/Windows/Fonts/"

# Points of the helmet that can be found in every photo, in metres, as in `shell.ts`.
MARKS = {
    "pivot": (0.119, 0.0265, 0.0354), "brow": (0, 0.071, 0.128), "chin": (0, -0.0278, 0.1565), "rim": (0, -0.1268, 0.1415),
    "crown": (0, 0.1345, -0.006), "heel": (0.083, -0.1135, -0.09),
    # The top edge of the sun strip, on its way round, and at its end.
    "band": (0.0818, 0.0763, 0.0838), "tail": (0.1179, 0.0379, 0.0306),
}


def colour(c):
    return np.array(ImageColor.getrgb(c) if isinstance(c, str) else c, float)


@lru_cache
def shell():
    """The point of the helmet under every pixel of the texture, and the way it faces. The driver's left has x above zero."""
    islands = np.asarray(Image.open(P.HERE / "islands.png").convert("L"))
    where = P.places(islands > 200)
    where = np.stack([ndimage.zoom(where[..., k], (SIZE[1] / P.SIZE[1], SIZE[0] / P.SIZE[0]), order=1, grid_mode=True, mode="nearest") for k in range(3)], 2)
    where[:, : int(P.MIDDLE * SCALE), 0] *= -1
    # The shell is close to round, so the way it faces comes from its shape: x and z squashed less than y.
    normal = where / np.array([0.1235, 0.1345, 0.15]) ** 2
    return where, normal / np.linalg.norm(normal, axis=2, keepdims=True)


class View:
    """Where a photo was taken from, found from a few points of the helmet in it."""

    def __init__(self, marks):
        names = list(marks)
        self.solid = np.array([MARKS[n] for n in names], float)
        seen = np.array([marks[n] for n in names], float)

        def off(v):
            return ((self.flat(self.solid, v) - seen) * [[1, 1]] * np.array([3 if n == "pivot" else 1 for n in names])[:, None]).ravel()

        self.pose = least_squares(off, [2900, np.radians(55), np.radians(3), 440, 400]).x
        # Real helmets are not all the same shape as ours, so ease each point the rest of the way.
        self.ease = RBFInterpolator(self.solid[:, 1:] * 10 + self.solid[:, :1] * [[3, 0]], seen - self.flat(self.solid, self.pose), kernel="thin_plate_spline", smoothing=0.05, degree=1)

    @staticmethod
    def flat(p, pose):
        size, turn, tip, x, y = pose
        across = p[:, 0] * np.cos(turn) - p[:, 2] * np.sin(turn)
        toward = p[:, 0] * np.sin(turn) + p[:, 2] * np.cos(turn)
        near = 1 + toward * 0.55  # The camera was about two metres away.
        return np.stack([x + size * across * near, y - size * (p[:, 1] * np.cos(tip) - toward * np.sin(tip)) * near], 1)

    def __call__(self, p):
        return self.flat(p, self.pose) + self.ease(p[:, 1:] * 10 + p[:, :1] * [[3, 0]])

    def find(self, spot):
        """The point of the shell that shows at a place in the photo."""
        where, normal, at = self.grid()
        d = ((at - np.array(spot, float)) ** 2).sum(2) + np.where(normal @ self.toward() < 0.05, 1e9, 0)
        k = np.unravel_index(np.argmin(d), d.shape)
        return where[k], normal[k]

    def toward(self):
        return np.array([np.sin(self.pose[1]), 0, np.cos(self.pose[1])])

    def grid(self):
        if not hasattr(self, "_grid"):
            where, normal = shell()
            right = slice(int(P.MIDDLE * SCALE) + 1, None)
            w, n = where[::3, right][:, ::3], normal[::3, right][:, ::3]
            self._grid = w, n, self(w.reshape(-1, 3)).reshape(*w.shape[:2], 2)
        return self._grid


def font(name, size):
    try:
        return ImageFont.truetype(FONTS + name + ".ttf", size)
    except OSError:
        return ImageFont.load_default(size)


def words(text, face="arialbd", fill="#ffffff", edge=None, wide=1.0, lean=0.0, space=0, thick=0):
    """Lettering as a picture, cut close. `edge` is `(colour, share of the height)`, `wide` stretches it and `lean` makes it italic."""
    size = 160
    f = font(face, size)
    stroke = int(size * edge[1]) if edge else 0
    glyphs = list(text) if space else [text]
    width = sum(f.getlength(g) for g in glyphs) + space * size * (len(glyphs) - 1)
    img = Image.new("RGBA", (int(width) + 160, size * 2), (*[int(v) for v in colour(edge[0] if edge else fill)], 0))
    draw = ImageDraw.Draw(img)
    x = 80
    for g in glyphs:
        draw.text((x, 40), g, font=f, fill=fill, stroke_width=stroke + thick, stroke_fill=edge[0] if edge else fill)
        if edge:
            draw.text((x, 40), g, font=f, fill=fill, stroke_width=thick, stroke_fill=fill)
        x += f.getlength(g) + space * size
    if lean:
        img = img.transform((img.width + int(abs(lean) * img.height), img.height), Image.AFFINE, (1, lean, -lean * img.height if lean > 0 else 0, 0, 1, 0), Image.BICUBIC)
    img = img.crop(img.getchannel("A").getbbox())
    return img.resize((max(1, int(img.width * wide)), img.height), Image.LANCZOS) if wide != 1 else img


def picture(w, h, paint):
    """A small drawing on a clear page. `paint` gets a pen and is drawn at four times the size."""
    img = Image.new("RGBA", (w * 4, h * 4), (255, 255, 255, 0))
    draw = ImageDraw.Draw(img)

    class Pen:
        image = img

        def shape(self, points, fill, line=None, width=0):
            draw.polygon([(x * 4, y * 4) for x, y in points], fill=fill)
            if line:
                draw.line([(x * 4, y * 4) for x, y in [*points, points[0], points[1]]], fill=line, width=int(width * 4), joint="curve")

        def line(self, points, fill, width):
            draw.line([(x * 4, y * 4) for x, y in points], fill=fill, width=int(width * 4), joint="curve")

        def oval(self, x, y, rx, ry, fill=None, line=None, width=0):
            draw.ellipse([(x - rx) * 4, (y - ry) * 4, (x + rx) * 4, (y + ry) * 4], fill=fill, outline=line, width=int(width * 4))

        def box(self, x, y, w, h, fill, round=0):
            draw.rounded_rectangle([x * 4, y * 4, (x + w) * 4, (y + h) * 4], round * 4, fill=fill)

        def put(self, art, x, y, w=None, h=None):
            """Another picture, by its middle, and as wide or as high as asked."""
            k = (w * 4 / art.width) if w else (h * 4 / art.height)
            art = art.resize((max(1, int(art.width * k)), max(1, int(art.height * k))), Image.LANCZOS)
            img.alpha_composite(art, (max(0, int(x * 4 - art.width / 2)), max(0, int(y * 4 - art.height / 2))))

    paint(Pen())
    return img


def smooth(points, closed=True, steps=8):
    """A soft curve through some points."""
    p = np.array(points, float)
    n = len(p)
    out = []
    for i in range(n if closed else n - 1):
        a, b, c, d = (p[(i + k) % n] if closed else p[min(n - 1, max(0, i + k))] for k in (-1, 0, 1, 2))
        for t in np.arange(steps) / steps:
            out.append(b + t / 2 * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))))
    return [tuple(v) for v in (out if closed else [*out, p[-1]])]


class Helmet:
    """One helmet being painted. Shapes are in pixels of its photo, and lettering in millimetres on the shell."""

    def __init__(self, base, marks, visor="#090a0c"):
        self.view = View(marks)
        self.page = Image.new("RGB", (FRAME[0] * FINE, FRAME[1] * FINE), base)
        self.pen = ImageDraw.Draw(self.page)
        self.visor = visor
        self.tops, self.prints, self.strips = [], [], []
        self.strip_colour = "#ffffff"

    # Drawing on the photo.

    def _at(self, points):
        return [(x * FINE, y * FINE) for x, y in points]

    def shape(self, points, fill, line=None, width=0):
        self.pen.polygon(self._at(points), fill=fill)
        if line:
            self.line([*points, points[0], points[1]], line, width)

    def line(self, points, fill, width):
        self.pen.line(self._at(points), fill=fill, width=max(1, round(width * FINE)), joint="curve")

    def fade(self, points, start, end, a, b, line=None, width=0):
        """A shape that goes from one colour at `a` to another at `b`."""
        self.blend(points, lambda x, y: self._ramp(x, y, start, end, a, b))
        if line:
            self.line([*points, points[0], points[1]], line, width)

    @staticmethod
    def _ramp(x, y, start, end, a, b):
        (ax, ay), (bx, by) = a, b
        k = np.clip(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1)[..., None]
        return colour(start) * (1 - k) + colour(end) * k

    def blend(self, points, paint, soft=0):
        """Fills a shape with whatever `paint(x, y)` gives: colours, or colours with a share."""
        mask = Image.new("L", self.page.size)
        ImageDraw.Draw(mask).polygon(self._at(points), fill=255)
        if soft:
            mask = mask.filter(ImageFilter.GaussianBlur(soft * FINE))
        y, x = np.mgrid[0 : self.page.height, 0 : self.page.width] / FINE
        art = paint(x, y)
        share = np.asarray(mask, float)[..., None] / 255
        if art.shape[2] == 4:
            share = share * art[..., 3:]
        was = np.asarray(self.page, float)
        self.page = Image.fromarray((was * (1 - share) + art[..., :3] * share).round().astype(np.uint8))
        self.pen = ImageDraw.Draw(self.page)

    # Drawing on the shell itself.

    def top(self, paint, below=0.06):
        """Paints the crown, seen from above. `paint(x, z, y)` takes metres and gives colours with a share, above a height of `below`."""
        self.tops.append((paint, below))

    def put(self, art, at, high, turn=0, side="both", clip=None, mirror=False):
        """Lays a picture flat on the shell. `at` is its middle in the photo, `high` its height in mm, and `turn` degrees anticlockwise.
        `side` is both, or middle for something on the centre line. `clip` is the strip, or None for the shell, and `mirror` turns the picture round on the right side."""
        self.prints.append((art, at, high / 1000, turn, side, clip, mirror))

    def strip(self, base, *bands):
        """The sun strip: its colour, then `(from, to, colour)` for the bands on each side, in shares of the way from the brow to the end."""
        self.strips = [(0, 1, base), *bands]

    def texture(self):
        where, normal = shell()
        out = np.empty_like(where)
        x, y, z = np.abs(where[..., 0]), where[..., 1], where[..., 2]

        # Where the photo shows nothing, take what is at its edge at the same height.
        turn = np.arctan2(x, z)
        most = np.radians(ROUND)
        far = np.hypot(x, z)
        clamp = np.minimum(turn, most)
        seen = np.stack([np.sin(clamp) * far, y, np.cos(clamp) * far], 2)
        at = self.view(seen.reshape(-1, 3)).reshape(*x.shape, 2)
        page = np.asarray(self.page.filter(ImageFilter.GaussianBlur(0.8)), float)
        for k in range(3):
            out[..., k] = ndimage.map_coordinates(page[..., k], [at[..., 1] * FINE, at[..., 0] * FINE], order=1, mode="nearest")
        for paint, below in self.tops:
            art = paint(where[..., 0], z, y)
            share = art[..., 3:] * (y > below)[..., None]
            out[:] = out * (1 - share) + art[..., :3] * share

        # The strip is a band beside the eye opening on the page, `along` from the brow to its end.
        down, across = (np.mgrid[0 : SIZE[1], 0 : SIZE[0]] + 0.5) / SCALE
        out_ = np.abs(across - P.MIDDLE)
        mask = Image.new("L", SIZE)
        for s in (1, -1):
            ImageDraw.Draw(mask).polygon([((P.MIDDLE + s * a) * SCALE, b * SCALE) for a, b in [(70, 40), (104, 34), (122, 71), (157, 120), (195, 169), (206, 191), (165, 200), (120, 150)]], fill=255)
        strip = np.asarray(mask) > 0
        along = np.clip((down - 45) / (192 - 45), 0, 1)
        for a, b, c in self.strips:
            out[strip & (along >= a) & (along <= b)] = colour(c)

        for print_ in self.prints:
            self._lay(out, where, normal, strip, *print_)

        # The visor, whose arms reach up between the chin and the middle of the page.
        islands = np.asarray(Image.open(P.HERE / "islands.png").convert("L").resize(SIZE, Image.NEAREST)) > 200
        glass = (out_ <= 196) & (down > np.where(out_ < 134, 400, 372)) & ~ndimage.binary_dilation(islands, iterations=3 * SCALE)
        out[glass] = colour(self.visor)
        return Image.fromarray(out.clip(0, 255).round().astype(np.uint8))

    @staticmethod
    def _along(where, t):
        """A point on the middle of the strip, a share of the way from the brow to its end."""
        x = P.MIDDLE + np.interp(t, [0, 0.33, 0.66, 1], [92.5, 111, 146, 184])
        y = np.interp(t, [0, 0.33, 0.66, 1], [46, 86, 135, 182])
        return where[int(y * SCALE), int(x * SCALE)]

    def _lay(self, out, where, normal, strip, art, spot, high, tilt, side, clip, mirror):
        if isinstance(spot, float):
            p = self._along(where, spot)
            n = p / np.array([0.1235, 0.1345, 0.15]) ** 2
            n /= np.linalg.norm(n)
            # Lettering runs along the strip.
            way = self._along(where, min(1, spot + 0.06)) - self._along(where, max(0, spot - 0.06))
            up = np.array([0, 1, 0]) - n * n[1]
            up /= np.linalg.norm(up)
            tilt = np.degrees(np.arctan2(way @ up, way @ np.cross(up, n)))
        elif len(spot) == 3:
            p = np.array(spot, float)
            n = p / np.array([0.1235, 0.1345, 0.15]) ** 2
            n /= np.linalg.norm(n)
        else:
            p, n = self.view.find(spot)
        if side == "middle":
            p, n = p * [0, 1, 1], n * [0, 1, 1]
            n /= np.linalg.norm(n)
        rgba = np.asarray(art.convert("RGBA"), float)
        # Soften it to the size it will have, or fine lines would break up.
        per = art.height / (high * 1090 * SCALE)
        if per > 1:
            for k in range(4):
                rgba[..., k] = ndimage.gaussian_filter(rgba[..., k], per * 0.42)
        wide = high * art.width / art.height
        for s in (1,) if side == "middle" else (1, -1):
            m = np.array([s, 1, 1])
            q, f = p * m, n * m
            up = np.array([0, 1, 0]) - f * f[1]
            if np.linalg.norm(up) < 0.3:
                # On top of the head there is no up. What is at the front reads from the front, and the rest from behind.
                ahead = np.array([0, 0, -1 if q[2] > 0.01 else 1])
                up = ahead - f * (f @ ahead)
            up /= np.linalg.norm(up)
            right = np.cross(up, f)
            a = np.radians(tilt * s)
            right, up = right * np.cos(a) + up * np.sin(a), up * np.cos(a) - right * np.sin(a)
            d = where - q
            across, rise, deep = d @ right, d @ up, d @ f
            near = (np.abs(across) < wide / 2 + 0.002) & (np.abs(rise) < high / 2 + 0.002) & (deep > -0.055) & (normal @ f > 0.2)
            near &= strip if clip == "strip" else ~strip
            flip = -1 if mirror and s < 0 else 1
            u, v = (flip * across[near] / wide + 0.5) * art.width - 0.5, (0.5 - rise[near] / high) * art.height - 0.5
            got = np.stack([ndimage.map_coordinates(rgba[..., k], [v, u], order=1, mode="constant" if k == 3 else "nearest") for k in range(4)], 1)
            share = got[:, 3:] / 255
            out[near] = out[near] * (1 - share) + got[:, :3] * share

    def preview(self, texture, size=1.0, turn=None, back=False):
        """The finished helmet as the photo shows it, or turned by hand, for checking."""
        where, normal = shell()
        pose = self.view.pose.copy()
        if turn is not None:
            pose[1] = np.radians(turn)
            pose[3], pose[4] = 380, 390
        dirs = np.array([np.sin(pose[1]), 0, np.cos(pose[1])])
        q = where.reshape(-1, 3)
        at = self.view.flat(q, pose) * size
        face = normal.reshape(-1, 3) @ dirs
        islands = np.asarray(Image.open(P.HERE / "islands.png").convert("L").resize(SIZE, Image.NEAREST)).ravel() > 200
        ok = islands & (face > 0.02)
        w, h = int(FRAME[0] * size), int(FRAME[1] * size)
        x, y = at[ok, 0].astype(int), at[ok, 1].astype(int)
        good = (x >= 0) & (x < w) & (y >= 0) & (y < h)
        order = np.argsort(face[ok][good])
        img = np.full((h, w, 3), 128, np.uint8)
        shade = (0.55 + 0.45 * face[ok][good][order])[:, None]
        img[y[good][order], x[good][order]] = (np.asarray(texture).reshape(-1, 3)[ok][good][order] * shade).astype(np.uint8)
        return Image.fromarray(img)
