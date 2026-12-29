"""Badges and lettering for the helmets in `designs.py`, drawn from simple shapes and ordinary fonts."""
import numpy as np

from paint import picture, smooth, words

BULL = smooth([
    (2, 30), (10, 22), (22, 18), (30, 9), (44, 6), (56, 8), (70, 10), (84, 16), (92, 14), (99, 6), (101, 12), (97, 20), (101, 27), (98, 33), (90, 32), (84, 36), (88, 46), (82, 54), (77, 52),
    (80, 46), (72, 40), (62, 40), (50, 44), (40, 45), (34, 52), (24, 58), (16, 62), (13, 58), (22, 52), (26, 44), (20, 38), (10, 40), (5, 46), (1, 44), (4, 36),
], steps=5)


def bull(fill="#e0142a", edge="#ffffff"):
    def draw(p):
        p.shape([(x + 8, y + 6) for x, y in BULL], fill, edge, 3.2 if edge else 0)
        p.shape([(x + 8, y + 6) for x, y in BULL], fill)
    return picture(118, 78, draw)


def bulls(text=True):
    """Two bulls in front of the sun, with the name under them."""
    def draw(p):
        p.oval(110, 40, 34, 34, "#f7b713")
        one = bull("#e0142a", None)
        p.put(one, 58, 44, w=104)
        p.put(one.transpose(0), 162, 44, w=104)
        if text:
            p.put(redbull("#e0142a", "#ffffff"), 110, 108, w=196)
    return picture(220, 140 if text else 84, draw)


def redbull(fill="#e0142a", edge="#ffffff"):
    return words("Red Bull", "FRAHV", fill, (edge, 0.05) if edge else None, wide=1.02, thick=2)


def claw(fill="#6fd32c"):
    def draw(p):
        for x, top, low, lean in ((8, 8, 92, 6), (32, 2, 98, 5), (56, 10, 84, 9)):
            pts = [(x, top), (x + 8, top + 5), (x + 14, top), (x + 15, 26), (x + 12, 34), (x + 17, 44), (x + 13, 58), (x + 14, 70), (x + 6 - lean / 3, low), (x + 4, 72), (x + 6, 60), (x + 1, 50), (x + 5, 38), (x + 1, 24)]
            p.shape(pts, fill)
    return picture(80, 102, draw)


def monster():
    def draw(p):
        p.put(words("MONSTER", "BERNHC", "#e9ebea", wide=1.45, space=0.03), 150, 26, w=294)
        p.line([(63, 2), (63, 50)], "#e9ebea", 3)
        p.put(words("ENERGY", "arialbd", "#6fd32c", space=0.42), 150, 66, h=17)
    return picture(300, 78, draw)


def rings(fill="#15161a"):
    def draw(p):
        for k in range(4):
            p.oval(24 + k * 34, 24, 21, 21, None, fill, 4.2)
    return picture(150, 48, draw)


def robot(fill="#ffffff", under="#fb3b25"):
    def draw(p):
        p.box(6, 14, 68, 60, fill, 34)
        p.box(0, 44, 80, 40, under)
        for s in (-1, 1):
            p.line([(40 + s * 20, 18), (40 + s * 30, 2)], fill, 4)
            p.oval(40 + s * 16, 32, 3.6, 3.6, under)
    return picture(80, 45, draw)


def android(under):
    def draw(p):
        p.put(words("Android", "GOTHICB", "#ffffff"), 70, 22, w=136)
        p.put(robot("#ffffff", under), 70, 66, w=58)
    return picture(140, 86, draw)


def atlassian_mark(fill):
    def draw(p):
        p.shape([(60, 0), (96, 90), (66, 90), (50, 46), (54, 18)], fill)
        p.shape([(40, 40), (52, 72), (44, 90), (4, 90), (20, 66)], fill)
    return picture(100, 92, draw)


def atlassian(fill, tall=False):
    text = words("ATLASSIAN", "ariblk", fill, wide=0.98, lean=0.12)
    if tall:
        def draw(p):
            p.put(atlassian_mark(fill), 75, 50, h=96)
            p.put(text, 75, 116, w=136)
        return picture(150, 130, draw)

    def draw(p):
        p.put(atlassian_mark(fill), 22, 25, h=44)
        p.put(text, 175, 27, w=250)
    return picture(306, 50, draw)


def kraken(fill, text):
    def draw(p):
        p.box(12, 4, 76, 74, fill, 37)
        p.box(12, 40, 76, 36, fill)
        p.box(12, 76, 76, 10, (255, 255, 255, 0))
        for x in (27, 42.5, 58):
            p.box(x, 38, 8, 50, text, 4)
        p.put(words("kraken", "GOTHICB", fill, thick=2), 50, 98, w=96)
    return picture(100, 114, draw)


def estrella():
    def draw(p):
        p.oval(70, 62, 68, 52, "#ffffff")
        p.oval(70, 62, 66, 50, "#101114")
        p.shape([(x, y) for x, y in [(70 + 65 * np.cos(a), 62 + 49 * np.sin(a)) for a in np.radians(np.arange(28, 153, 5))]], "#1f63b8")
        p.oval(70, 14, 15, 13, "#ffffff")
        p.oval(70, 14, 12.5, 11, "#d8142a")
        p.shape(star(70, 14, 8, 3.4), "#ffffff")
        p.put(words("Estrella", "OLDENGL", "#ffffff", thick=2), 70, 44, w=92)
        p.put(words("Galicia", "OLDENGL", "#ffffff", thick=2), 70, 68, w=84)
        p.put(words("0,0", "ITCEDSCR", "#ffffff", thick=3), 70, 96, h=16)
    return picture(140, 116, draw)


def star(x, y, big, small, points=5, turn=-90):
    return [(x + (big if k % 2 == 0 else small) * np.cos(np.radians(turn + 180 / points * k)), y + (big if k % 2 == 0 else small) * np.sin(np.radians(turn + 180 / points * k))) for k in range(points * 2)]


def wilkinson(fill):
    def draw(p):
        for s in (-1, 1):
            p.line([(75 - s * 70, 4), (75 + s * 58, 74)], fill, 3)
            p.oval(75 + s * 60, 72, 9, 6, None, fill, 3)
        p.box(6, 24, 138, 28, fill, 3)
        light = "#ffffff" if fill != "#ffffff" else "#101114"
        p.put(words("WILKINSON", "arialbd", light), 75, 38, w=128)
        p.put(words("SWORD", "arialbd", fill), 75, 63, h=13)
    return picture(150, 82, draw)


def newera(fill):
    def draw(p):
        p.shape([(8, 6), (62, 0), (70, 30), (52, 34), (50, 48), (14, 50)], None, fill, 4)
        p.line([(22, 40), (22, 18), (44, 36), (44, 14)], fill, 6)
        p.put(words("NEW ERA", "ERASBD", fill), 38, 62, w=74)
    return picture(78, 72, draw)


def monsoon(fill="#17181b"):
    def draw(p):
        p.line(smooth([(30, 26), (60, 6), (96, 4), (112, 18)], False), fill, 3)
        p.put(words("MONSOON", "TCB_____", fill), 70, 32, w=136)
        p.put(words("VALLEY", "TCB_____", fill), 70, 56, w=80)
        p.put(words("GRAPE JUICE", "arial", fill, thick=1), 70, 74, w=70)
        for s in (-1, 1):
            p.line([(70 + s * 40, 74), (70 + s * 58, 74)], fill, 2)
    return picture(140, 82, draw)


def aa(fill="#17191d"):
    """Albon's own two letters, joined in one sign."""
    def draw(p):
        p.box(0, 0, 100, 96, fill, 14)
        hole = (238, 240, 241, 255)
        p.shape([(0, 0), (34, 0), (12, 44), (0, 60)], hole)
        p.box(40, 40, 60, 11, hole)
        p.box(36, 40, 11, 60, hole, 4)
        p.box(66, 64, 10, 36, hole, 4)
        p.shape([(14, 62), (28, 40), (34, 40), (22, 64)], hole)
    return picture(100, 96, draw)


def crest(fill="#eef0ef"):
    """Cadillac's shield, as an outline with its blocks."""
    def draw(p):
        rim = [(6, 8), (60, 2), (110, 2), (164, 8), (160, 30), (136, 62), (110, 76), (60, 76), (34, 62), (10, 30)]
        p.shape(rim, None, fill, 5)
        for x, y, w, h in ((20, 14, 26, 8), (52, 12, 30, 9), (92, 12, 26, 9), (26, 26, 22, 8), (56, 25, 24, 9), (96, 25, 44, 9), (32, 38, 50, 8), (90, 38, 30, 8), (44, 50, 24, 7), (74, 50, 40, 7), (62, 61, 46, 7)):
            p.shape([(x, y), (x + w, y), (x + w - 2, y + h), (x + 2, y + h)], fill)
    return picture(170, 80, draw)


def tommy():
    def draw(p):
        p.box(0, 0, 80, 60, "#131b45")
        p.box(3, 15, 37, 30, "#ffffff")
        p.box(40, 15, 37, 30, "#c8142b")
        p.put(words("TOMMY", "arialbd", "#ffffff", space=0.2), 40, 8, h=8)
        p.put(words("HILFIGER", "arialbd", "#ffffff", space=0.1), 40, 53, h=8)
    return picture(80, 60, draw)


def kitkat():
    def draw(p):
        p.oval(60, 40, 58, 38, "#ffffff")
        p.oval(60, 40, 54, 34, "#d3141f")
        p.put(words("KitKat", "FRAHVIT", "#ffffff", thick=3), 60, 40, w=92)
    return picture(120, 80, draw)


def mercado():
    def draw(p):
        p.oval(30, 26, 28, 20, "#2d3277")
        p.oval(30, 26, 26, 18, "#ffe600")
        p.shape(smooth([(8, 22), (20, 18), (30, 21), (42, 18), (52, 23), (44, 32), (32, 38), (20, 33)]), "#ffffff", "#2d3277", 1.6)
        p.put(words("mercado", "GOTHICB", "#ffffff"), 104, 15, w=78)
        p.put(words("libre", "GOTHICB", "#ffffff"), 85, 38, w=40)
    return picture(146, 52, draw)


def ford():
    def draw(p):
        p.oval(60, 26, 58, 24, "#ffffff")
        p.oval(60, 26, 55, 21.5, "#12408f")
        p.put(words("Ford", "BRUSHSCI", "#ffffff", thick=3), 60, 27, w=74)
    return picture(120, 52, draw)


def ford_racing(fill):
    def draw(p):
        p.put(ford(), 70, 26, w=108)
        p.put(words("RACING", "ERASBD", fill, space=0.08), 70, 66, w=124)
    return picture(140, 78, draw)


def boxed(text, face, fill, base, pad=10, round=3, **more):
    art = words(text, face, fill, **more)
    k = 40 / art.height
    w = int(art.width * k)

    def draw(p):
        p.box(0, 0, w + pad * 2, 40 + pad * 2, base, round)
        p.put(art, w / 2 + pad, 20 + pad, h=40)
    return picture(w + pad * 2, 40 + pad * 2, draw)


def mastercard():
    def draw(p):
        p.oval(20, 20, 19, 19, "#eb001b")
        p.oval(44, 20, 19, 19, "#f79e1b")
        p.shape(smooth([(32, 5), (38, 20), (32, 35), (26, 20)]), "#ff5f00")
    return picture(64, 40, draw)


def union_jack():
    def draw(p):
        p.box(0, 0, 120, 60, "#1b3f86")
        for a, b in (((0, 0), (120, 60)), ((0, 60), (120, 0))):
            p.line([a, b], "#ffffff", 12)
            p.line([a, b], "#d3202c", 4.5)
        p.box(50, 0, 20, 60, "#ffffff")
        p.box(0, 20, 120, 20, "#ffffff")
        p.box(54, 0, 12, 60, "#d3202c")
        p.box(0, 24, 120, 12, "#d3202c")
    return picture(120, 60, draw)


def cross_stars():
    def draw(p):
        for x, y, r in ((30, 6, 5), (8, 26, 5), (50, 22, 5), (30, 52, 6), (38, 32, 3)):
            p.shape(star(x, y, r, r * 0.45, 7), "#ffffff")
    return picture(60, 60, draw)


def bwt():
    def draw(p):
        p.box(4, 0, 9, 56, "#ef7fb4", 4)
        p.oval(26, 38, 22, 20, None, "#ef7fb4", 8)
        p.oval(26, 38, 8, 7, None, "#ef7fb4", 5)
        p.put(words("BWT", "ariblk", "#1a2350"), 112, 32, w=112)
    return picture(172, 62, draw)


def moser():
    def draw(p):
        p.shape([(4, 4), (76, 4), (74, 62), (60, 84), (40, 94), (20, 84), (6, 62)], None, "#1b1c20", 3)
        p.shape([(40, 14), (72, 60), (72, 74), (40, 34), (8, 74), (8, 60)], "#1b1c20")
        p.put(words("HM", "GOUDOSB", "#1b1c20"), 40, 56, w=26)
        p.put(words("& Co", "GOUDOSB", "#1b1c20"), 40, 76, w=34)
    return picture(80, 98, draw)


def etoro():
    def draw(p):
        p.put(words("etoro", "GOTHICB", "#1a2350", thick=5), 70, 32, w=116)
        p.shape([(4, 0), (8, 16), (24, 20), (14, 24), (3, 16)], "#1a2350")
        p.shape([(136, 0), (132, 16), (116, 20), (126, 24), (137, 16)], "#1a2350")
    return picture(140, 54, draw)


def sun():
    def draw(p):
        p.shape(star(40, 40, 38, 20, 16), "#f0a21c")
        p.oval(40, 40, 17, 17, "#f6b83a", "#8a5412", 1.6)
        for s in (-1, 1):
            p.oval(40 + s * 6, 37, 1.8, 1.8, "#8a5412")
        p.line([(35, 47), (45, 47)], "#8a5412", 1.6)
    return picture(80, 80, draw)


def castore(fill="#1b1c20"):
    def draw(p):
        for s in (-1, 1):
            for k in range(4):
                p.shape(smooth([(35 + s * 4, 50 - k * 2), (35 + s * (12 + k * 5), 32 - k * 5), (35 + s * (20 + k * 4), 12 - k * 3 + 8), (35 + s * (12 + k * 4), 40 - k * 4)]), fill)
        p.put(words("CASTORE", "arialbd", fill), 35, 62, w=68)
    return picture(70, 70, draw)


def bell():
    def draw(p):
        p.oval(60, 34, 58, 32, "#ffffff", "#1b1c20", 1.6)
        p.oval(60, 34, 54, 28, None, "#d3141f", 3)
        p.put(words("BELL", "ariblk", "#d3141f", lean=0.16), 60, 30, w=82)
        p.put(words("HELMETS", "arialbd", "#1b1c20"), 60, 50, h=7)
    return picture(120, 68, draw)


def latin():
    def draw(p):
        p.shape([(4, 10), (16, 14), (16, 46), (4, 42)], "#2aa6df")
        p.shape([(16, 46), (30, 34), (30, 0), (18, 8), (18, 30), (16, 32)], "#2aa6df")
        p.put(words("LATIN", "bahnschrift", "#22285a", thick=3), 74, 14, w=74)
        p.put(words("SECURITIES", "bahnschrift", "#22285a", thick=3), 112, 42, w=150)
    return picture(190, 58, draw)


def claro(fill="#ffffff"):
    def draw(p):
        p.put(words("Claro", "GOTHICB", fill, thick=5), 62, 40, w=118)
        for a, b in (((110, 14), (108, 2)), ((120, 18), (130, 8)), ((124, 30), (138, 28))):
            p.line([a, b], fill, 4)
    return picture(142, 66, draw)


def paulaner():
    def draw(p):
        p.oval(50, 50, 49, 49, "#1a2350")
        p.oval(50, 50, 46.5, 46.5, None, "#e9e4d2", 1.6)
        p.oval(50, 50, 31, 31, "#d8261f", "#e9e4d2", 2)
        p.shape(smooth([(40, 72), (34, 56), (38, 40), (50, 32), (62, 38), (65, 50), (60, 60), (64, 72)]), "#e8c39a", "#5a3218", 1.4)
        p.shape(smooth([(36, 48), (40, 34), (54, 28), (64, 38), (52, 38), (44, 46)]), "#6b3b1c")
        for text, start, step in (("PAULANER", 214, 15.6), ("MÜNCHEN", 137, -15.2)):
            for k, c in enumerate(text):
                a = np.radians(start + k * step)
                art = words(c, "GOTHICB", "#ffffff", thick=3).resize((40, 56))
                art = art.rotate(-(start + k * step + 90) if step > 0 else -(start + k * step - 90), expand=True)
                p.put(art, 50 + 38.5 * np.cos(a), 50 + 38.5 * np.sin(a), w=8.6)
    return picture(100, 100, draw)


def adidas(fill="#15161a"):
    def draw(p):
        for k, (x, h) in enumerate(((2, 16), (18, 30), (36, 46))):
            p.shape([(x, 48 - h + 6), (x + 11, 48 - h), (x + 11 + h * 0.62, 48), (x + h * 0.36, 48)], fill)
    return picture(80, 50, draw)


def qatar(fill="#15161a"):
    def draw(p):
        p.put(words("visit", "GOTHICB", fill, space=0.08), 84, 16, h=28)
        p.put(words("QATAR", "BRITANIC", fill, space=0.04), 62, 52, w=120)
    return picture(124, 72, draw)


def camozzi():
    def draw(p):
        for x in (38, 56):
            p.oval(x, 14, 9, 11, None, "#15161a", 5)
            p.box(x + 3, 8, 10, 12, (255, 255, 255, 0))
        p.put(words("CAMOZZI", "arialbd", "#15161a"), 48, 38, w=92)
        p.box(2, 52, 92, 4, "#f0402e")
    return picture(96, 58, draw)


def admin():
    def draw(p):
        p.oval(24, 26, 21, 21, None, "#15161a", 5)
        p.line([(14, 26), (22, 34), (36, 16)], "#15161a", 5)
        p.put(words("Admin", "ariali", "#15161a", thick=2), 78, 16, w=56)
        p.put(words("By Request", "ariali", "#15161a", thick=2), 82, 38, w=64)
    return picture(118, 54, draw)


def castrol():
    def draw(p):
        p.oval(18, 20, 17, 17, "#12813c")
        p.shape([(18, 10), (32, 14), (28, 30), (14, 30), (12, 18)], "#d3141f")
        p.put(words("Castrol", "arialbi", "#d3141f", thick=2), 84, 21, w=94)
    return picture(134, 40, draw)


def nexo():
    def draw(p):
        p.shape([(0, 4), (18, 0), (50, 44), (50, 4), (32, 8), (0, 48)], "#15161a")
        p.put(words("NEXO", "GOTHICB", "#15161a"), 116, 26, w=112)
    return picture(176, 50, draw)


def jcb():
    def draw(p):
        p.box(0, 0, 110, 66, "#f7a51b", 3)
        p.box(5, 5, 100, 56, "#15161a", 2)
        p.box(8, 8, 94, 50, "#f7a51b", 2)
        p.box(11, 11, 88, 44, "#15161a", 1)
        p.put(words("JCB", "ariblk", "#ffffff", lean=0.12), 56, 33, w=78)
    return picture(110, 66, draw)


def honda(fill="#ffffff"):
    def draw(p):
        p.shape([(0, 24), (10, 24), (34, 4), (24, 4)], fill)
        p.shape([(44, 30), (54, 30), (80, 6), (70, 6)], fill)
        p.shape([(16, 18), (62, 16), (56, 22), (12, 24)], fill)
    return picture(82, 34, draw)


def maaden(fill="#ffffff"):
    def draw(p):
        for s in (-1, 1):
            p.line(smooth([(50 - s * 2, 30), (50 + s * 10, 4), (50 + s * 22, 30), (50 + s * 12, 34), (50 + s * 4, 18)], False), fill, 5)
        p.put(words("MAADEN", "GOTHICB", fill, thick=2), 50, 50, w=98)
    return picture(100, 60, draw)


def hp():
    def draw(p):
        p.oval(30, 30, 29, 29, "#ffffff")
        p.oval(30, 30, 27, 27, "#0a7fd0")
        p.put(words("hp", "GOTHICBI", "#ffffff", lean=0.1), 30, 32, h=32)
    return picture(60, 60, draw)


def horse():
    """The yellow shield, with a rearing horse made from a few curves."""
    def draw(p):
        rim = smooth([(4, 6), (24, 3), (30, 3), (56, 6), (57, 40), (46, 68), (30, 79), (14, 68), (3, 40)])
        p.shape(rim, "#f9d616", "#15161a", 2)
        for k, c in enumerate(("#12813c", "#ffffff", "#d3141f")):
            p.box(7, 6 + k * 3, 46, 3, c)
        body = smooth([(22, 62), (25, 52), (21, 44), (27, 36), (33, 33), (35, 25), (40, 19), (44, 24), (41, 28), (40, 36), (47, 34), (50, 40), (44, 39), (39, 44), (36, 52), (40, 58), (37, 66), (34, 58), (29, 52), (27, 60), (25, 68)])
        p.shape(body, "#15161a")
        p.line(smooth([(22, 46), (13, 42), (12, 30), (18, 26)], False), "#15161a", 3)
        p.line(smooth([(36, 40), (44, 48), (50, 46)], False), "#15161a", 2.4)
    return picture(60, 82, draw)


def brazil():
    def draw(p):
        p.box(0, 0, 60, 40, "#159a45")
        p.shape([(30, 4), (55, 20), (30, 36), (5, 20)], "#ffdf1b")
        p.oval(30, 20, 9, 9, "#173a8f")
    return picture(60, 40, draw)


def thai():
    def draw(p):
        for y, h, c in ((0, 5, "#d3141f"), (5, 5, "#ffffff"), (10, 10, "#26305f"), (20, 5, "#ffffff"), (25, 5, "#d3141f")):
            p.box(0, y, 44, h, c)
    return picture(44, 30, draw)


def beside(a, b, gap=0.3, high=60):
    """Two pictures in a row."""
    wa, wb = a.width * high / a.height, b.width * high / b.height
    space = high * gap

    def draw(p):
        p.put(a, wa / 2, high / 2, h=high)
        p.put(b, wa + space + wb / 2, high / 2, h=high)
    return picture(int(wa + space + wb), high, draw)


def under(a, b, wide=120, share=1.0, gap=6):
    """One picture under another."""
    ha, hb = a.height * wide / a.width, b.height * wide * share / b.width

    def draw(p):
        p.put(a, wide / 2, ha / 2, w=wide)
        p.put(b, wide / 2, ha + gap + hb / 2, w=wide * share)
    return picture(wide, int(ha + gap + hb), draw)
