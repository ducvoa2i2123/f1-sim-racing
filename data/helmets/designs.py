"""The helmets of the ten drivers who had no sheet, painted from photos of the real ones of 2026.

Every shape here was drawn by hand over what the photos show: nothing is copied
out of them. Numbers in shapes are pixels of the photo window in `paint.py`.
The photos show the left side and the front. The back and most of the crown are
filled in to match, so those parts are guesses.

Look at one with:  python data/helmets/designs.py piastri preview.png
"""
import sys

import numpy as np
from scipy import ndimage

import marks as M
from paint import FINE, FRAME, Helmet, colour, picture, smooth, words

RNG = np.random.default_rng


def front(y):
    """The middle of the helmet at a height, from the brow round to the forehead or down to the chin."""
    line = [(-0.139, 0.128), (-0.112, 0.1515), (-0.083, 0.1605), (-0.052, 0.158), (-0.025, 0.1545), (0, 0.151), (0.032, 0.1455), (0.064, 0.1335), (0.094, 0.111), (0.1175, 0.078), (0.1312, 0.038), (0.1345, -0.006)]
    return (0, y, float(np.interp(y, [a for a, _ in line], [b for _, b in line])))


def hatch(base, dark, slope, step, share=0.4, taper=0.0):
    """Slanted stripes, for `blend`."""
    a, b = colour(base), colour(dark)

    def paint(x, y):
        k = ((x + y * slope) / step) % 1
        on = np.clip((share + taper * (y % 40) / 40 - k) * step * FINE + 0.5, 0, 1)[..., None]
        return a * (1 - on) + b * on
    return paint


def noise(seed, *sizes):
    """Soft clouds over the whole photo window, 0 to 1."""
    rng = RNG(seed)
    out = 0
    for k, size in enumerate(sizes):
        small = rng.random((int(FRAME[1] / size) + 4, int(FRAME[0] / size) + 4))
        out = out + ndimage.zoom(small, size * FINE, order=3)[: FRAME[1] * FINE, : FRAME[0] * FINE] * 0.55**k
    return (out - out.min()) / (out.max() - out.min())


def oval_top(x, z, middle, rx, rz):
    return 1 - np.hypot(x / rx, (z - middle) / rz)


def solid(inside, c, soft=0.0008, scale=0.08):
    """A colour where `inside` is above zero, for `top`. `scale` is about how many metres one unit is."""
    share = np.clip(inside * scale / soft + 0.5, 0, 1)[..., None]
    return np.concatenate([np.broadcast_to(colour(c), (*inside.shape, 3)), share], -1)


def over(*layers):
    """Puts layers of a crown on top of each other."""
    out = layers[0].copy()
    for layer in layers[1:]:
        s = layer[..., 3:]
        out[..., :3] = out[..., :3] * (1 - s) + layer[..., :3] * s
        out[..., 3:] = np.maximum(out[..., 3:], s)
    return out


def piastri():
    RED, YELLOW, LINE, INK, BLUE = "#fb3a26", "#e2ee20", "#74b6e0", "#0c0d12", "#1b4a80"
    h = Helmet(RED, {"pivot": (537, 312), "brow": (192, 258), "chin": (112, 420), "rim": (122, 612), "crown": (345, 62), "heel": (558, 592), "band": (420, 310), "tail": (492, 330)}, "#3b1020")
    # The dark side, blue at the top and black below.
    side = [(388, 262), (430, 252), (560, 246), (612, 232), (618, 262), (700, 262), (700, 392), (610, 396), (596, 442), (556, 482), (420, 492), (372, 500), (392, 440), (380, 420), (380, 300)]
    h.fade(side, "#1c5287", "#0b0e16", (480, 255), (500, 420), LINE, 3)
    # Yellow arrows behind it.
    h.fade([(505, 496), (560, 486), (600, 444), (613, 400), (700, 392), (700, 440), (640, 442), (612, 484), (590, 506), (545, 512)], YELLOW, "#f3a52a", (600, 400), (600, 520), LINE, 3)
    h.fade([(640, 264), (720, 258), (720, 312), (650, 312)], YELLOW, "#f3a52a", (640, 262), (640, 330), LINE, 3)
    # Monster panel.
    h.shape([(316, 240), (350, 150), (386, 138), (376, 128), (420, 122), (520, 138), (612, 148), (668, 182), (720, 184), (720, 222), (668, 226), (560, 233), (440, 239)], INK, LINE, 3)
    # Forehead.
    h.fade([(120, 100), (228, 112), (262, 128), (300, 133), (354, 110), (312, 222), (292, 254), (264, 264), (60, 258)], YELLOW, "#f6b233", (250, 215), (250, 262), LINE, 4)
    # Chin.
    h.fade([(0, 410), (300, 430), (292, 478), (246, 510), (150, 522), (0, 500)], YELLOW, "#f5a233", (150, 462), (150, 524), LINE, 3)
    # Hatched wedges low on the side.
    wedge = hatch("#1c4f86", INK, 0.62, 17, 0.36)
    for pts in ([(362, 500), (460, 489), (522, 498), (500, 511), (395, 516), (296, 521), (352, 512)], [(238, 616), (270, 566), (430, 549), (447, 553), (424, 584), (434, 592), (398, 602), (300, 616)]):
        h.blend(pts, wedge)
        h.line([*pts, pts[0], pts[1]], LINE, 3)
    h.fade([(434, 592), (424, 582), (456, 552), (566, 545), (592, 556), (560, 582), (500, 590)], RED, "#f2b62c", (460, 560), (590, 565), LINE, 3)

    def crown(x, z, y):
        inside = oval_top(x, z, -0.012, 0.069, 0.092)
        k = ((x * np.sign(x) * 0.8 + z) / 0.0085) % 1
        blue = solid(inside, BLUE)
        dark = solid(inside, INK)
        dark[..., 3] *= k < 0.4
        flash = np.minimum(np.clip(0.016 + (z + 0.02) * 0.12, 0.006, 0.03) - np.abs(x), 0.012 - z)
        return over(solid(inside + 0.05, LINE), blue, dark, solid(flash, LINE, scale=1), solid(flash - 0.0022, YELLOW, scale=1))

    h.top(crown)
    h.strip("#15161a", (0, 0.5, "#eceef0"), (0.72, 1, "#eceef0"))
    h.put(words("OKX", "ariblk", INK, wide=1.25), front(0.091), 15, side="middle")
    h.put(words("McLaren", "GOTHICB", INK, lean=0.1), front(0.0615), 8, side="middle", clip="strip")
    h.put(M.mastercard(), 0.62, 9, clip="strip")
    h.put(words("Dropbox", "GOTHICB", "#1a1b20"), 0.89, 6, clip="strip")
    h.put(M.beside(M.claw(), M.monster(), 0.22, 100), (520, 178), 29, 2)
    h.put(M.union_jack(), (0.119, 0.0385, 0.004), 19, 3)
    h.put(M.cross_stars(), (0.117, 0.036, -0.052), 26, 0)
    h.put(words("OSCAR", "bahnschrift", "#ffffff", thick=3), (542, 461), 8.5, 4)
    h.put(words("FxPro", "georgiab", "#ffffff"), (0.062, 0.02, -0.135), 10)
    h.put(M.android(RED), front(-0.086), 27, side="middle")
    h.put(words("81", "FRAHVIT", "#ffffff", ("#0c0d12", 0.06)), (0, 0.128, -0.062), 30, side="middle")
    return h


def hadjar():
    LIME, NAVY, SILVER = "#c4f31c", "#0f1540", "#b9c3d2"
    h = Helmet(NAVY, {"pivot": (528, 268), "brow": (205, 212), "chin": (120, 412), "rim": (90, 632), "crown": (335, 52), "heel": (560, 592), "band": (425, 262), "tail": (500, 268)}, "#0c3f74")
    cloud, thin = noise(4, 95, 42, 20, 9), noise(9, 48, 22, 10)

    def galaxy(x, y):
        a = np.clip((cloud - 0.42) * 2.6, 0, 1)[..., None]
        glow = np.clip((cloud - 0.6) * 4, 0, 1)[..., None]
        vein = np.exp(-(((thin - 0.5) / 0.02) ** 2))[..., None] * glow
        art = colour(NAVY) * (1 - a) + colour("#5d2478") * a
        art = art * (1 - glow * 0.7) + colour("#c4475f") * glow * 0.7
        art = art * (1 - vein * 0.8) + colour("#e6b2ef") * vein * 0.8
        stars = RNG(2).random(x.shape) > 0.99965
        dots = ndimage.gaussian_filter(stars.astype(float), 1.5)
        return art + (np.clip(dots / dots.max() * 2.2, 0, 1)[..., None]) * (255 - art)

    h.blend([(0, 0), (470, 0), (470, 118), (360, 112), (285, 222), (0, 222)], galaxy)
    h.blend([(0, 540), (230, 545), (330, 425), (470, 425), (500, 505), (340, 560), (270, 640), (0, 640)], galaxy)
    # The upper side: a blue panel under two lime blades.
    h.fade([(298, 224), (344, 194), (500, 176), (560, 178), (486, 224), (440, 262), (330, 242)], "#154a7c", "#101a44", (340, 240), (520, 185))
    h.fade([(286, 226), (320, 162), (408, 146), (510, 142), (580, 118), (720, 122), (720, 160), (560, 166), (430, 176), (344, 192), (302, 224)], LIME, "#3fd22d", (330, 170), (600, 140), SILVER, 2.5)
    h.fade([(436, 62), (505, 84), (600, 112), (720, 112), (720, 134), (560, 122), (470, 106)], LIME, "#3fd22d", (450, 90), (590, 120), SILVER, 2.5)
    h.line([(292, 222), (318, 158), (357, 102)], LIME, 3)
    h.line([(330, 152), (420, 120), (510, 126), (600, 112)], LIME, 3)
    h.line([(440, 262), (486, 222), (545, 184), (720, 172)], SILVER, 3)
    # Chin.
    h.fade([(0, 408), (342, 412), (230, 546), (60, 548), (0, 505)], "#8df22a", "#d9f51e", (330, 420), (90, 520), SILVER, 2)
    # Low on the side: a lime blade with his name on it.
    h.shape([(300, 574), (352, 520), (432, 516), (560, 500), (720, 490), (720, 600), (560, 580), (430, 566), (330, 574)], NAVY)
    h.fade([(306, 572), (420, 538), (590, 506), (720, 498), (720, 540), (596, 526), (562, 578), (430, 564)], "#d9f51e", "#3fd22d", (330, 560), (590, 530), SILVER, 2)
    h.shape([(338, 548), (356, 520), (432, 513), (560, 497), (720, 484), (720, 496), (590, 506), (420, 538)], LIME)
    h.line([(262, 588), (292, 594)], LIME, 4)
    h.line([(264, 588), (366, 508), (420, 432)], LIME, 4)
    h.line([(420, 432), (370, 510), (440, 516), (560, 500), (720, 488)], LIME, 3.5)

    def crown(x, z, y):
        back = np.clip(-(z + 0.02) / 0.1, 0, 1)
        return over(solid(np.minimum(0.02 + back * 0.045 - np.abs(np.abs(x) - 0.04 - back * 0.02), -z - 0.03) * 9, "#76e429"), solid(np.minimum(0.0016 - np.abs(np.abs(x) - 0.02 + back * 0.004), -z - 0.03) * 12, LIME))

    h.top(crown, 0.085)
    h.strip("#1a2247", (0.6, 0.86, "#eceef2"), (0.86, 1, "#1d3f9c"))
    sun = picture(100, 100, lambda p: p.oval(50, 50, 49, 49, "#f6b60f"))
    h.put(sun, (0.119, 0.022, 0.0), 62)
    h.put(M.bull().transpose(0), (0.116, 0.024, -0.036), 50, -4, mirror=True)
    h.put(M.redbull(), (590, 440), 27, 9)
    h.put(M.bulls(), front(0.099), 40, side="middle")
    h.put(words("ORACLE", "GOTHICB", "#ffffff", wide=1.25, thick=2), front(0.0605), 11.5, side="middle", clip="strip")
    h.put(words("Mobil 1", "GOTHICB", "#1b3a94"), 0.715, 6.6, clip="strip")
    h.put(words("VISA", "ariblk", "#ffffff", lean=0.14), 0.94, 6.2, clip="strip")
    h.put(M.ford_racing("#c8d2e0"), (424, 220), 17, 2)
    h.put(words("DAMAC", "ERASBD", "#ffffff", lean=0.12), (378, 436), 7, 3)
    h.put(words("ISACK HADJAR", "ERASBD", NAVY, (LIME, 0.16), lean=0.2), (452, 521), 6.6, 4)
    h.put(words("6", "FRAHVIT", "#ffffff", ("#d3141f", 0.06)), (0, 0.131, -0.05), 30, side="middle")
    h.put(words("E = ħω", "cambriai", "#ffffff"), (0, 0.03, -0.147), 11, side="middle")
    return h


def lindblad():
    LIME, NAVY, CYAN, RED, WHITE = "#d3f01d", "#141b38", "#33b3da", "#f8432e", "#e9edf0"
    h = Helmet(WHITE, {"pivot": (550, 288), "brow": (212, 228), "chin": (150, 420), "rim": (118, 632), "crown": (345, 58), "heel": (570, 594), "band": (430, 289), "tail": (520, 284)}, "#0a2f78")
    h.fade([(330, 170), (382, 108), (430, 66), (530, 84), (620, 132), (720, 150), (720, 176), (560, 152), (430, 162), (345, 188)], CYAN, "#9fd9ec", (420, 100), (430, 185))
    h.shape([(200, 60), (340, 56), (410, 74), (462, 110), (512, 160), (440, 122), (384, 106), (250, 92)], LIME, NAVY, 3)
    h.shape([(520, 88), (580, 104), (640, 140), (610, 142), (560, 128)], RED, LIME, 3)
    h.fade([(302, 250), (318, 220), (500, 214), (545, 212), (502, 286), (440, 291)], LIME, "#c0dc18", (330, 230), (500, 260), NAVY, 3)
    # The dark side, with a blue blade over it.
    h.shape([(498, 288), (545, 224), (612, 196), (720, 190), (720, 470), (610, 470), (540, 486), (408, 522), (384, 500), (412, 430), (430, 400), (440, 292)], NAVY)
    h.fade([(496, 286), (540, 212), (612, 188), (720, 170), (720, 196), (618, 208), (556, 226), (524, 272)], CYAN, "#1d7ec2", (510, 270), (640, 190), NAVY, 3)
    h.line([(302, 250), (318, 218), (500, 212), (612, 186), (720, 168)], NAVY, 3)
    # Forehead.
    h.shape([(60, 222), (120, 100), (250, 92), (384, 108), (334, 166), (303, 246)], NAVY)
    h.line([(303, 248), (334, 166), (384, 108)], LIME, 4)
    # Cheek and chin.
    h.fade([(0, 405), (270, 430), (236, 512), (130, 545), (0, 490)], CYAN, "#4cc3e2", (90, 420), (200, 520))
    h.fade([(268, 430), (414, 430), (384, 512), (234, 512)], "#f4f6f3", "#b7c0c6", (300, 440), (360, 510), LIME, 3)
    h.fade([(234, 512), (386, 512), (396, 556), (330, 578), (256, 562), (150, 545)], CYAN, "#7fd0e8", (260, 520), (300, 575), LIME, 3)
    h.fade([(0, 500), (130, 540), (252, 560), (256, 586), (90, 568), (0, 540)], "#f5f7f8", "#7cc9e4", (100, 545), (110, 590))
    h.shape([(0, 548), (100, 584), (256, 590), (344, 560), (312, 632), (0, 640)], RED, LIME, 3)
    h.shape([(248, 556), (322, 520), (480, 502), (400, 552), (344, 566)], NAVY, LIME, 3)
    h.fade([(312, 632), (344, 566), (430, 560), (408, 584), (330, 632)], CYAN, "#2a8fc4", (330, 570), (400, 600), LIME, 3)
    h.fade([(404, 584), (432, 548), (570, 512), (720, 500), (720, 600), (560, 578)], LIME, "#bfe01a", (430, 550), (600, 530), NAVY, 2.5)
    h.shape([(436, 582), (570, 540), (640, 536), (560, 578)], CYAN, LIME, 2)
    h.shape([(552, 566), (612, 526), (720, 516), (720, 552), (600, 562)], RED, LIME, 2)

    def crown(x, z, y):
        side = np.abs(x)
        return over(solid(np.minimum(oval_top(x, z, -0.02, 0.075, 0.095), 0.02 - z) * 1.0, CYAN), solid(np.minimum(0.014 + (0.02 - z) * 0.18 - side, 0.03 - z) * 12, LIME),
                    solid(np.minimum(0.006 - np.abs(side - 0.05 + z * 0.2), -0.03 - z) * 12, RED))

    h.top(crown, 0.105)
    h.strip("#f3f4f5")
    h.put(picture(100, 100, lambda p: p.oval(50, 50, 49, 49, "#f0ad14")), (0.119, 0.02, -0.004), 58)
    h.put(M.bull().transpose(0), (0.116, 0.022, -0.038), 48, -4, mirror=True)
    h.put(M.redbull(), (584, 452), 28, 12)
    h.put(M.under(words("VISA", "ariblk", "#ffffff", lean=0.14), words("RB", "FRAHV", "#ffffff", lean=0.1, wide=1.2), 100, 1.0, 4), front(0.104), 28, side="middle")
    h.put(M.beside(picture(40, 40, lambda p: (p.box(0, 0, 40, 40, "#13c24c", 8), p.put(words("$", "GOTHICB", "#ffffff"), 20, 20, h=30))), words("Cash App", "GOTHICB", "#2c2f36"), 0.25), front(0.061), 10, side="middle", clip="strip")
    h.put(words("Mobil 1", "GOTHICB", "#1b3a94"), 0.87, 8.5, clip="strip")
    h.put(M.ford_racing("#1c2d62"), (478, 172), 17, 3)
    h.put(words("HUGO", "ERASBD", RED), (440, 256), 9.5, -4)
    h.put(M.boxed("CONFLUENT", "GOTHICB", "#17191d", "#f4f5f6", 12), (396, 530), 6.6, 7)
    h.put(words("A.LINDBLAD", "ERASBD", "#f2f4f5", (NAVY, 0.1), lean=0.3), (500, 545), 6.2, 9)
    h.put(words("41", "FRAHVIT", "#ffffff", (NAVY, 0.08)), (0, 0.131, -0.055), 32, side="middle")
    return h


def perez():
    LIME, INK, SILVER = "#c0f21d", "#121316", "#aab0b4"
    h = Helmet(INK, {"pivot": (551, 283), "brow": (212, 224), "chin": (148, 412), "rim": (120, 622), "crown": (370, 70), "heel": (582, 588), "band": (430, 268), "tail": (515, 262)}, "#0c3f78")

    def carbon(x, y):
        k = (((x + y * 0.35) // 9 + (y - x * 0.2) // 7) % 2)[..., None]
        return colour("#1b1c20") * (1 - k) + colour("#2f3135") * k

    h.blend([(0, 130), (440, 146), (372, 248), (0, 224)], carbon)
    h.blend([(280, 560), (340, 480), (396, 420), (440, 436), (360, 500), (300, 566), (230, 600), (0, 600), (0, 560)], carbon)
    h.fade([(480, 212), (622, 188), (720, 196), (720, 240), (592, 246), (500, 264), (428, 270)], LIME, "#9edb2c", (470, 240), (640, 210), SILVER, 2.5)
    # Silver blades behind the visor, inside a lime line.
    for k in range(6):
        y = 292 + k * 21
        h.fade([(560, y + 3), (690, y - 6), (690, y + 1), (545, y + 12)], "#3a3d42", "#d5d9dc", (550, y), (650, y))
    h.line([(300, 480), (372, 446), (500, 428), (596, 400), (612, 376), (640, 262), (560, 276)], LIME, 4)
    h.line([(300, 470), (372, 440), (500, 418), (584, 392), (600, 370), (622, 272)], SILVER, 2)
    h.line([(372, 248), (436, 158), (560, 136), (720, 168)], SILVER, 3)
    h.line([(488, 452), (632, 430), (650, 360), (530, 396), (488, 452)], SILVER, 2.5)
    h.line([(270, 590), (322, 532), (420, 502), (602, 474), (650, 440), (720, 430)], SILVER, 3)
    h.fade([(0, 402), (392, 412), (346, 470), (282, 536), (110, 550), (0, 530)], LIME, "#aee51f", (120, 430), (300, 530), SILVER, 2)
    h.shape([(273, 598), (324, 540), (420, 514), (612, 488), (602, 512), (544, 548), (584, 578), (470, 568), (380, 576)], LIME, SILVER, 2.5)
    h.shape([(562, 548), (640, 516), (720, 506), (720, 530), (600, 556), (640, 580), (600, 580)], LIME, SILVER, 2)

    def crown(x, z, y):
        inside = oval_top(x, z, 0.0, 0.074, 0.098)
        cell = np.floor(np.stack([x / 0.0065, z / 0.012], -1))
        spot = np.sin(cell[..., 0] * 12.9 + cell[..., 1] * 78.2) * 43758.5
        dash = solid(inside, INK)
        dash[..., 3] *= ((spot % 1) > 0.72) & (((z / 0.012) % 1) < 0.72) & (((x / 0.0065) % 1) < 0.55) & (inside > 0.05)
        return over(solid(inside + 0.03, SILVER), solid(inside, LIME), dash)

    h.top(crown)
    h.strip("#17181c")
    h.put(M.crest(), front(0.094), 24, side="middle")
    h.put(M.under(words("CADILLAC", "GOTHIC", "#f3f4f4", wide=1.2, thick=3), words("FORMULA 1 TEAM", "GOTHIC", "#f3f4f4", wide=1.1, thick=3), 150, 1.0, 5), front(0.0608), 13, side="middle", clip="strip")
    h.put(M.tommy(), 0.6, 15, clip="strip")
    h.put(words("JIM BEAM", "ROCKB", "#f3f4f4"), 0.82, 6.5, clip="strip")
    h.put(words("CADILLAC", "GOTHIC", "#f3f4f4", wide=1.35, thick=4), (530, 163), 9, 5)
    h.put(M.mercado(), (532, 466), 17, 4)
    h.put(M.kitkat(), (498, 541), 17, 5)
    h.put(words("telcel", "GOTHICB", "#f3f4f4", lean=0.12), (0.075, 0.0, -0.125), 11)
    h.put(words("11", "FRAHVIT", INK), (0, 0.131, -0.045), 30, side="middle")
    return h


def sainz():
    RED, DEEP, BLUE, YELLOW, DARK = "#f1131d", "#c20d18", "#1a4bd0", "#ffd910", "#14308f"
    h = Helmet(RED, {"pivot": (580, 271), "brow": (212, 224), "chin": (140, 398), "rim": (150, 645), "crown": (345, 40), "heel": (600, 568), "band": (440, 250), "tail": (555, 280)}, "#4a1a2a")
    h.fade([(0, 0), (720, 0), (720, 210), (640, 180), (607, 166), (560, 172), (455, 192), (434, 232), (390, 234), (330, 222), (0, 222)], "#1c55de", "#17379f", (300, 200), (420, 40))
    h.shape([(434, 232), (455, 192), (560, 172), (607, 166), (607, 226), (534, 238), (520, 248), (440, 246)], RED)
    h.shape([(536, 210), (607, 190), (607, 226), (534, 238)], DEEP)
    # Yellow, from the pivot down in blades.
    h.shape([(500, 262), (522, 246), (607, 226), (660, 204), (720, 200), (720, 250), (640, 256), (612, 288), (604, 344), (630, 408), (652, 470), (600, 544), (560, 549), (556, 532), (594, 476), (548, 452), (520, 400), (470, 398), (500, 330)], YELLOW)
    h.shape([(604, 344), (612, 288), (640, 256), (720, 250), (720, 470), (652, 470), (630, 408)], RED)
    h.shape([(560, 510), (640, 480), (720, 474), (720, 510), (650, 512), (560, 540)], DEEP)
    # Chin.
    h.fade([(0, 446), (330, 462), (372, 540), (332, 586), (120, 598), (0, 575)], "#2354cc", DARK, (150, 470), (200, 590))
    h.shape([(250, 540), (330, 500), (372, 540), (332, 586), (210, 594)], DARK)
    h.line([(0, 612), (150, 640), (340, 628), (520, 580), (640, 556), (720, 548)], "#111216", 6)

    def crown(x, z, y):
        side = np.abs(x)
        return over(solid(0.09 - np.hypot(x, z), BLUE), solid(np.minimum(0.0035 - np.abs(side - 0.052 + z * 0.12), 0.01 - z) * 12, RED), solid(np.minimum(0.0035 - np.abs(side - 0.06 + z * 0.12), 0.01 - z) * 12, YELLOW))

    h.top(crown, 0.112)
    h.strip("#35b9dd", (0.62, 0.74, "#f0a24a"), (0.74, 1, "#141518"))
    h.put(M.atlassian("#ffffff", tall=True), front(0.1), 36, side="middle")
    h.put(words("BARCLAYS", "GOUDOSB", "#ffffff", thick=2, lean=0.12), front(0.0605), 10, side="middle", clip="strip")
    h.put(words("DURACELL", "arialbd", "#ffffff", thick=2), 0.87, 6.6, clip="strip")
    h.put(M.atlassian("#ffffff"), (540, 128), 14.5, 3)
    h.put(M.newera("#ffffff"), (376, 440), 19, -4)
    h.put(M.estrella(), (428, 530), 33, 2)
    h.put(M.wilkinson("#15161a"), (618, 482), 17, 8)
    h.put(words("CARLOS", "bahnschrift", DEEP, space=0.35), (636, 236), 5, 12)
    h.put(words("55", "bahnschrift", RED, ("#3c6fe6", 0.09), lean=0.12, wide=1.1), (0.083, 0.01, -0.12), 40)
    h.put(M.kraken("#ffffff", DARK), front(-0.082), 38, side="middle")
    h.put(words("55", "FRAHVIT", "#ffffff", (RED, 0.07)), (0, 0.131, -0.045), 34, side="middle")
    h.put(M.picture(46, 60, lambda p: (p.shape(smooth([(12, 8), (30, 10), (36, 30), (22, 56), (20, 54), (24, 32), (10, 18)]), RED, "#ffffff", 2), p.line([(20, 8), (26, 0)], "#38a83c", 4))), (0, 0.1335, 0.012), 22, side="middle")
    return h


def albon():
    WHITE, INK, STEEL, BLUE = "#eceef0", "#17191d", "#4a5058", "#24409f"
    h = Helmet(WHITE, {"pivot": (534, 285), "brow": (168, 238), "chin": (100, 402), "rim": (112, 612), "crown": (335, 58), "heel": (566, 600), "band": (420, 278), "tail": (478, 296)}, "#15181d")
    bands = noise(12, 60, 26)

    def chrome(x, y):
        """Polished metal: bright and dark bands that bend, as if it mirrored a room."""
        k = 0.5 + 0.5 * np.sin(y * 0.034 + x * 0.014 + bands * 2.4)
        k = np.clip((k - 0.5) * 1.35 + 0.45, 0, 1)[..., None]
        warm = np.clip((bands - 0.55) * 3, 0, 1)[..., None]
        light = colour("#f2f5f7") * (1 - warm * 0.5) + colour("#d9c3a6") * warm * 0.5
        return colour("#474e57") * (1 - k) + light * k

    zig = [(343, 438), (388, 446), (410, 504), (440, 536), (484, 546), (500, 530), (470, 468), (476, 438), (500, 421), (596, 420), (588, 387), (720, 404), (720, 446), (660, 456), (618, 444), (604, 434), (522, 436), (512, 456), (556, 530), (562, 602), (430, 598), (394, 540), (368, 480)]
    top = [(384, 209), (400, 200), (602, 201), (612, 190), (720, 190), (720, 250), (612, 248), (598, 214), (402, 213)]
    for pts in (zig, top):
        h.blend(pts, chrome)
        h.line([*pts, pts[0], pts[1]], "#6a727b", 1.6)
    h.line([(560, 488), (222, 485), (207, 498), (212, 514), (268, 566), (264, 596)], STEEL, 3)
    h.fade([(300, 246), (352, 232), (400, 200), (420, 214), (372, 246)], "#c7ccd1", WHITE, (320, 245), (410, 205))
    h.blend([(0, 420), (250, 408), (346, 430), (350, 446), (160, 470), (0, 452)], lambda x, y: chrome(x * 0.5, y * 1.3))
    # The dark lines on the crown.
    for pts in ([(274, 164), (280, 122), (312, 82), (330, 62), (340, 74), (306, 118), (296, 150)], [(152, 164), (166, 120), (205, 84), (212, 92), (180, 130), (166, 160)]):
        h.shape(pts, STEEL)
    h.fade([(330, 104), (392, 60), (480, 74), (560, 118), (640, 150), (560, 136), (440, 130)], BLUE, "#2c2590", (400, 80), (540, 125))

    def crown(x, z, y):
        side = np.abs(x)
        inside = oval_top(x, z, -0.03, 0.066, 0.085)
        return over(solid(inside, BLUE), solid(np.minimum(0.0045 - np.abs(side - 0.036 - np.clip(-z, 0, 1) * 0.12), 0.05 - np.abs(z + 0.02)) * 12, WHITE), solid(np.minimum(0.003 - np.abs(side - 0.012), 0.03 - np.abs(z + 0.05)) * 12, "#0f1f66"))

    h.top(crown, 0.1)
    h.strip("#48b4e0", (0.55, 0.72, "#f0a24a"), (0.72, 1, "#141518"))
    h.put(M.atlassian(INK, tall=True), front(0.0985), 33, side="middle")
    h.put(words("BARCLAYS", "GOUDOSB", "#ffffff", thick=2, lean=0.12), front(0.0605), 10, side="middle", clip="strip")
    h.put(words("DURACELL", "arialbd", "#ffffff", thick=2), 0.86, 6.6, clip="strip")
    h.put(M.atlassian(INK), (505, 152), 14.5, 2)
    h.put(M.monsoon(), (0.1185, 0.037, -0.008), 14)
    h.put(words("DOMO", "GOTHICB", INK, wide=1.1), (0.112, 0.046, -0.058), 7, 2)
    h.put(M.aa(), (628, 320), 34, 0)
    h.put(M.newera(INK), (326, 462), 14, 2)
    h.put(M.monsoon(), (310, 533), 18, 3)
    h.put(M.beside(M.thai(), words("ALBON", "arialbi", INK), 0.4), (452, 509), 6, 1)
    h.put(M.wilkinson(INK), (566, 468), 15, 2)
    h.put(M.kraken("#5b2bc4", WHITE), front(-0.082), 36, side="middle")
    h.put(M.estrella(), (0.045, 0.0, -0.14), 28)
    h.put(words("23", "FRAHVIT", "#ffffff", (BLUE, 0.05)), (0, 0.129, -0.055), 30, side="middle")
    return h


def colapinto():
    WHITE, PINK, INK, CYAN, BLUE = "#f1f2f3", "#fb3f5c", "#111216", "#55bfe8", "#2577cf"
    h = Helmet(WHITE, {"pivot": (553, 312), "brow": (180, 248), "chin": (90, 408), "rim": (112, 622), "crown": (355, 46), "heel": (598, 606), "band": (420, 284), "tail": (540, 325)}, "#1a3a86")
    h.fade([(0, 128), (500, 125), (482, 156), (0, 152)], PINK, "#ff5a6e", (200, 130), (480, 150))
    h.shape([(500, 125), (622, 130), (720, 170), (720, 240), (672, 186), (624, 156), (482, 156)], INK)
    h.fade([(624, 156), (672, 186), (712, 246), (630, 250), (636, 200)], BLUE, CYAN, (640, 160), (690, 240))
    h.shape([(330, 240), (536, 244), (520, 276), (372, 272)], INK)
    h.shape([(536, 244), (720, 245), (720, 276), (520, 276)], PINK)
    # The flag of Argentina, right round the side.
    h.shape([(360, 270), (720, 275), (720, 326), (420, 326)], CYAN)
    h.shape([(420, 326), (720, 326), (720, 386), (420, 386)], WHITE)
    h.shape([(380, 384), (720, 386), (720, 432), (400, 432)], CYAN)
    h.shape([(470, 432), (720, 432), (720, 472), (466, 472)], PINK)
    h.shape([(370, 424), (484, 432), (468, 470), (640, 471), (606, 488), (356, 488)], INK)
    # Slanted bars below.
    h.fade([(274, 487), (346, 487), (250, 604), (178, 604)], BLUE, CYAN, (310, 487), (260, 560))
    h.shape([(346, 487), (556, 487), (508, 551), (300, 551)], WHITE)
    h.fade([(294, 550), (512, 550), (470, 604), (248, 604)], PINK, "#141014", (400, 570), (490, 590))
    h.fade([(556, 487), (612, 487), (526, 604), (470, 604)], BLUE, CYAN, (590, 487), (540, 550))
    h.shape([(612, 487), (640, 440), (700, 432), (610, 604), (526, 604)], WHITE)
    h.shape([(700, 432), (720, 432), (720, 520), (650, 604), (600, 604)], PINK)
    # Chin.
    h.shape([(0, 480), (246, 487), (196, 516), (0, 512)], PINK)
    h.shape([(0, 510), (200, 516), (274, 487), (178, 604), (0, 604)], INK)

    tri = RNG(43)
    pts = np.stack(np.meshgrid(np.arange(-0.13, 0.131, 0.024), np.arange(-0.15, 0.151, 0.026)), -1).reshape(-1, 2)
    pts = pts + tri.uniform(-0.0085, 0.0085, pts.shape)
    pts = np.concatenate([pts, pts * [-1, 1]])[: len(pts)]
    from scipy.spatial import Delaunay
    mesh = Delaunay(pts)
    paints = np.array([colour(c) for c in (CYAN, PINK, WHITE, "#8fd6f0")])[tri.choice(4, len(mesh.simplices), p=[0.36, 0.24, 0.22, 0.18])]

    def crown(x, z, y):
        which = mesh.find_simplex(np.stack([np.abs(x), z], -1))
        edge = np.clip((y - 0.1105) / 0.0012 + 0.5, 0, 1)[..., None]
        return np.concatenate([paints[which], edge], -1)

    h.top(crown, 0.095)
    h.strip("#1d1a20")
    h.put(M.moser(), front(0.0905), 25, side="middle")
    h.put(words("MOSER.WATCH", "GOUDOSB", "#7a1022"), (0.03, 0.1045, 0.0935), 4.4)
    h.put(words("MSC", "GOUDOSB", "#ffffff"), front(0.0605), 9.5, side="middle", clip="strip")
    h.put(words("eni", "GOTHICB", "#ffffff"), 0.82, 10.5, clip="strip")
    h.put(M.bwt(), (556, 184), 16.5, 0)
    h.put(M.etoro(), (650, 302), 13, 2)
    h.put(M.sun(), (678, 354), 15)
    h.put(M.latin(), (424, 520), 18, 0)
    h.put(M.claro(), (346, 577), 17, 3)
    h.put(M.castore(), (628, 500), 18, 4)
    h.put(M.bell(), (588, 562), 15, 6)
    h.put(words("43", "ariblk", "#2b4fb8", ("#ffffff", 0.08), lean=0.12, wide=1.2), (0, 0.1335, -0.004), 24, side="middle")
    h.put(words("eni", "GOTHICB", "#f2c818", thick=3), (0, 0.128, -0.047), 13, side="middle")
    h.put(words("BWT", "ariblk", "#ef5fa4"), (0, 0.09, -0.115), 14, side="middle")
    return h


def hulkenberg():
    WHITE, INK, ORANGE, SILVER = "#e9eaea", "#15161a", "#f4412c", "#a7abae"
    h = Helmet(WHITE, {"pivot": (573, 268), "brow": (212, 208), "chin": (172, 404), "rim": (162, 630), "crown": (355, 52), "heel": (560, 594), "band": (440, 250), "tail": (540, 256)}, "#0b0d11")
    metal = lambda x, y: colour("#92979b") * (1 - np.clip((x - 120) / 330, 0, 1))[..., None] + colour("#d3d5d6") * np.clip((x - 120) / 330, 0, 1)[..., None]
    h.blend([(0, 0), (560, 60), (560, 104), (500, 108), (440, 130), (404, 172), (386, 226), (300, 212), (0, 214)], metal)
    h.line([(384, 230), (402, 172), (440, 128), (500, 106), (600, 104)], INK, 6)
    h.line([(379, 226), (396, 170), (436, 124), (498, 101), (600, 99)], ORANGE, 3)
    # Chin: silver, with orange either side of the middle.
    h.fade([(0, 400), (345, 406), (328, 458), (190, 490), (150, 494), (0, 452)], "#d9dbdc", SILVER, (300, 410), (150, 480))
    h.shape([(0, 400), (268, 404), (238, 470), (178, 498), (150, 498), (0, 470)], ORANGE)
    h.shape([(0, 400), (196, 402), (196, 430), (172, 452), (0, 440)], "#d9dbdc")
    h.line([(345, 406), (330, 460), (190, 492), (150, 498), (0, 456)], INK, 6)
    h.line([(352, 406), (336, 466), (190, 499), (150, 505), (0, 462)], ORANGE, 2.6)
    # Red lines, like the tracks on a circuit board.
    for pts in ([(546, 408), (551, 375), (640, 372), (720, 366)], [(486, 530), (510, 482), (540, 455), (604, 451), (640, 418), (720, 412)], [(516, 542), (530, 506), (612, 500), (644, 464), (720, 456)], [(560, 584), (620, 546), (720, 536)]):
        h.line(pts, ORANGE, 3)
    h.line([(0, 612), (160, 628), (330, 610), (470, 580), (600, 580), (720, 590)], "#4a4e54", 7)

    def crown(x, z, y):
        side = np.abs(x)
        grey = solid(0.052 + np.clip(-z, 0, 1) * 0.12 - side, "#b4b7ba", scale=1)
        band = solid(np.minimum(0.034 + np.clip(-z, 0, 1) * 0.06 - side, 0.012 - z), ORANGE, scale=1)
        dark = solid(np.minimum(0.012 + np.clip(-z, 0, 1) * 0.03 - side, 0.012 - z), "#5e6368", scale=1)
        lines = solid(np.minimum(0.0012 - np.abs(side - 0.024 - np.clip(-z, 0, 1) * 0.045), 0.01 - z), WHITE, scale=1)
        return over(grey, band, dark, lines)

    h.top(crown, 0.112)
    h.strip("#f4f5f5")
    h.put(M.rings(), front(0.0605), 12, side="middle", clip="strip")
    h.put(M.rings(), 0.7, 12, clip="strip")
    h.put(words("Revolut", "GOTHICB", INK, thick=5), front(0.0915), 14.5, side="middle")
    h.put(picture(80, 8, lambda p: (p.box(0, 0, 34, 8, ORANGE), p.box(46, 0, 34, 8, ORANGE))), front(0.1105), 5, side="middle")
    h.put(M.paulaner(), (0, 0.1305, 0.035), 40, side="middle")
    def star(turn):
        def draw(p):
            pts = M.star(60, 60, 56, 23, 5, turn)
            p.shape(pts, "#f2f2ec")
            p.shape([pts[k] for k in (0, 1, 9)] + [(60, 60)], "#c9c6b6")
            p.shape([pts[k] for k in (4, 5, 3)] + [(60, 60)], "#d8d5c7")
            p.line([*pts, pts[0], pts[1]], INK, 3.4)
        return picture(120, 120, draw)
    for at, size, turn in (((430, 440), 54, -96), ((0.082, 0.087, 0.045), 58, -70), ((0.112, 0.062, -0.018), 40, -84), ((0.1, 0.05, -0.095), 44, -100), ((0.06, 0.105, -0.07), 38, -80)):
        h.put(star(turn), at, size)
    h.put(words("perk", "GOTHICB", INK, thick=2), (500, 192), 14, 4)
    h.put(words("+", "GOTHICB", INK), (541, 176), 6, 4)
    h.put(M.nexo(), (540, 137), 13, -6)
    h.put(words("Revolut", "GOTHICB", INK, thick=5), (560, 429), 12, -3)
    h.put(M.castrol(), (634, 352), 9.5, 2)
    h.put(M.qatar(), (322, 545), 20, 2)
    h.put(M.camozzi(), (459, 536), 16, 1)
    h.put(M.admin(), (550, 548), 15, 4)
    h.put(M.adidas(), front(-0.081), 11, side="middle")
    h.put(M.rings(), front(-0.107), 15, side="middle")
    h.put(words("HULKENBERG", "bahnschrift", INK, thick=4, space=0.08), (0, 0.02, -0.148), 11, side="middle")
    h.put(words("27", "FRAHVIT", INK), (0, 0.105, -0.1), 24, side="middle")
    return h


def stroll():
    INK, GREY, TEAL = "#0d0e10", "#24272b", "#0b6f68"
    h = Helmet(INK, {"pivot": (556, 288), "brow": (188, 206), "chin": (108, 404), "rim": (92, 622), "crown": (365, 60), "heel": (585, 612), "band": (430, 285), "tail": (478, 305)}, "#22303a")
    # The wings of the badge, in feathers a shade lighter than the rest.
    for k in range(9):
        y = 252 + k * 17
        reach = 720 - abs(k - 3) * 4
        h.fade([(462 + k * 11, y + 2), (reach, y - 16 + k * 3), (reach, y - 5 + k * 3), (470 + k * 11, y + 13)], GREY, "#3a3e44", (470, y), (690, y))
    for k in range(6):
        x = 330 + k * 40
        h.fade([(x, 420 + k * 3), (x + 24, 414 + k * 3), (x + 66, 520), (x + 48, 530)], GREY, INK, (x, 420), (x + 50, 530))
    for a, b in (((612, 410), (640, 456)), ((574, 450), (606, 492)), ((514, 477), (546, 516)), ((434, 503), (476, 560)), ((354, 522), (392, 578)), ((650, 372), (690, 430))):
        h.line([a, b], TEAL, 5)

    def crown(x, z, y):
        side = np.abs(x)
        return over(*[solid(np.minimum(0.0028 - np.abs(side - 0.014 - k * 0.011 + (z + 0.03) * 0.25), 0.045 - np.abs(z + 0.045 + k * 0.004)) * 12, "#2c3035") for k in range(5)])

    h.top(crown, 0.1)
    h.strip(TEAL, (0.54, 0.74, "#e9ebec"), (0.74, 1, "#141518"))
    h.put(M.honda(), front(0.1185), 8, side="middle")
    h.put(words("aramco", "GOTHICB", "#ffffff", wide=1.12, thick=4), front(0.0925), 12.5, side="middle")
    h.put(words("ASTON MARTIN", "GILB____", "#ffffff", wide=1.05), front(0.0605), 8, side="middle", clip="strip")
    h.put(words("ELEMIS", "GOTHIC", "#1b1c20", thick=2), 0.64, 5.6, clip="strip")
    h.put(words("Valvoline", "FRAHVIT", "#ffffff", thick=2), (520, 176), 14.5, -2)
    h.put(M.jcb(), (0.112, 0.056, -0.045), 18, 2)
    h.put(words("cognizant", "GOTHICB", "#ffffff"), (376, 545), 13.5, 6)
    h.put(M.under(words("lance", "ITCBLKAD", "#c9ec1c", lean=0.2, thick=4), words("stroll", "ITCBLKAD", "#c9ec1c", lean=0.2, thick=6), 90, 1.0, -4), (548, 524), 18, 8)
    h.put(M.maaden(), front(-0.066), 18, side="middle")
    h.put(words("KROWN", "ariblk", "#ffffff", wide=1.1), front(-0.099), 11, side="middle")
    h.put(words("18", "FRAHVIT", "#c9ec1c"), (0, 0.129, -0.055), 28, side="middle")
    h.put(words("aramco", "GOTHICB", "#ffffff", wide=1.12, thick=4), (0, 0.0, -0.15), 13, side="middle")
    return h


def camara():
    RED, DEEP, WHITE, GREEN, GOLD = "#e41a20", "#b80f17", "#f0f1f1", "#2f9a48", "#e2b63a"
    h = Helmet(RED, {"pivot": (551, 283), "brow": (200, 215), "chin": (130, 408), "rim": (110, 625), "crown": (350, 58), "heel": (575, 596), "band": (430, 265), "tail": (520, 270)}, "#4a2230")

    def blade(points, shade="#c9cdd0"):
        """A white blade with a green edge on one side and a gold one on the other."""
        pts = smooth(points, True, 6)
        h.line([*pts, pts[0], pts[1]], GREEN, 9)
        h.line([(x + 2, y + 3) for x, y in [*pts, pts[0], pts[1]]], GOLD, 6)
        (a, _), (b, _) = min(points), max(points)
        h.fade(pts, WHITE, shade, (a, 0), (b, 0))

    # Three blades of a wing behind the visor, and long ones over and under it.
    blade([(300, 208), (380, 128), (520, 104), (720, 128), (720, 144), (540, 128), (420, 152), (340, 214)])
    blade([(500, 236), (600, 190), (720, 176), (720, 206), (620, 218), (540, 244)])
    blade([(596, 288), (650, 262), (720, 250), (720, 282), (660, 300), (610, 316)])
    blade([(600, 356), (660, 336), (720, 326), (720, 356), (664, 372), (610, 388)])
    blade([(250, 540), (330, 500), (470, 470), (600, 430), (720, 400), (720, 440), (620, 480), (480, 520), (350, 556), (262, 590)])
    h.shape([(470, 560), (600, 520), (720, 500), (720, 540), (600, 566), (500, 588)], DEEP)
    h.shape([(0, 575), (150, 604), (300, 590), (260, 640), (0, 650)], DEEP)
    # Chin, with a green and white edge by each vent.
    h.shape(smooth([(200, 418), (330, 420), (300, 470), (238, 478), (214, 450)]), GREEN)
    h.shape(smooth([(214, 418), (336, 420), (310, 462), (246, 468), (226, 446)]), WHITE)

    def crown(x, z, y):
        side = np.abs(x)
        wing = np.minimum(0.034 + np.clip(0.06 - z, 0, 0.2) * 0.16 - side, 0.072 - z - side * 0.55)
        split = np.minimum(0.003 - np.abs(side - 0.015 - np.clip(0.05 - z, 0, 0.2) * 0.09), 0.058 - z)
        return over(solid(wing + 0.0042, GREEN, scale=1), solid(wing + 0.0022, GOLD, scale=1), solid(wing, WHITE, scale=1), solid(split, "#aeb3b7", scale=1))

    h.top(crown, 0.085)
    h.strip("#f3f4f4")
    h.put(M.horse(), front(0.0905), 24, side="middle")
    h.put(words("DRIVER ACADEMY", "GOTHICB", "#17181c", thick=2, space=0.04), front(0.0605), 7, side="middle", clip="strip")
    h.put(words("ambipar", "GOTHICB", "#c6e62a", (("#1f7a34"), 0.04), thick=2), (470, 178), 13, 4)
    h.put(M.hp(), front(-0.062), 24, side="middle")
    h.put(M.claro(), front(-0.101), 13, side="middle")
    h.put(words("RAFAEL CAMARA", "bahnschrift", "#ffffff", thick=3, lean=0.15), (560, 545), 6, 8)
    h.put(M.bell(), (420, 566), 13, 5)
    h.put(words("RC", "FRAHVIT", "#ffffff"), (0, -0.02, -0.15), 17, side="middle")
    h.put(M.brazil(), (0, 0.128, -0.068), 15, side="middle")
    h.put(words("50", "FRAHVIT", RED, (WHITE, 0.02)), (0, 0.133, -0.03), 24, side="middle")
    return h


DESIGNS = {f.__name__: f for f in (piastri, hadjar, lindblad, colapinto, camara, hulkenberg, sainz, albon, stroll, perez)}

if __name__ == "__main__":
    name, target = sys.argv[1:3]
    helmet = DESIGNS[name]()
    texture = helmet.texture()
    helmet.preview(texture).save(target)
