"""Sculpts the palace gate for the intro as depth and colour maps.

Run: python3 tools/bake_gate.py   (needs numpy, scipy, pillow)
The gate is symmetrical, so only its left half (1024 x 832 units) and left door leaf are stored.
Each *-relief.webp stacks three grey images: slope x, slope y, height. Height 0 means "nothing here".
"""
import math, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, zoom

OUT = Path(__file__).parent.parent / "src" / "assets"
SS, FINAL = 3, 1.5          # working and stored pixels per unit
rng = np.random.default_rng(612)

SAND, ALABASTER = (178, 146, 104), (205, 188, 156)
BLUE, DEEP, GOLD, WHITE, RED = (28, 78, 142), (17, 46, 92), (222, 164, 58), (232, 222, 198), (160, 62, 40)
BRONZE, WOOD = (176, 118, 52), (74, 46, 30)


def spline(pts, closed=True, n=10):
    """Smooth curve through the points."""
    p = [np.array(q, float) for q in pts]
    get = (lambda i: p[i % len(p)]) if closed else (lambda i: p[max(0, min(len(p) - 1, i))])
    out = []
    for i in range(len(p) if closed else len(p) - 1):
        a, b, c, d = get(i - 1), get(i), get(i + 1), get(i + 2)
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    if not closed:
        out.append(p[-1])
    return [tuple(q) for q in out]


class Relief:
    def __init__(self, w, h, base, colour):
        self.w, self.h = w, h
        self.H = np.full((h * SS, w * SS), float(base))
        self.C = np.ones((h * SS, w * SS, 3)) * colour

    def mask(self, draw_fn):
        im = Image.new("L", (self.w * SS, self.h * SS))
        draw_fn(ImageDraw.Draw(im))
        return np.asarray(im) > 127

    def poly(self, pts):
        return self.mask(lambda d: d.polygon([(x * SS, y * SS) for x, y in pts], fill=255))

    def line(self, pts, width):
        def fn(d):
            q = [(x * SS, y * SS) for x, y in pts]
            d.line(q, fill=255, width=max(1, round(width * SS)), joint="curve")
            r = width * SS / 2
            for x, y in (q[0], q[-1]):
                d.ellipse((x - r, y - r, x + r, y + r), fill=255)
        return self.mask(fn)

    def disc(self, x, y, r, ry=None):
        ry = ry or r
        return self.mask(lambda d: d.ellipse(((x - r) * SS, (y - ry) * SS, (x + r) * SS, (y + ry) * SS), fill=255))

    def rect(self, x0, y0, x1, y1):
        if x1 - x0 < 1 or y1 - y0 < 1:
            return np.zeros_like(self.H, bool)
        return self.mask(lambda d: d.rectangle((x0 * SS, y0 * SS, x1 * SS - 1, y1 * SS - 1), fill=255))

    def _window(self, m):
        ys, xs = np.where(m.any(1))[0], np.where(m.any(0))[0]
        if not len(ys):
            return None
        return slice(max(ys[0] - 2, 0), ys[-1] + 3), slice(max(xs[0] - 2, 0), xs[-1] + 3)

    def raise_(self, m, top, bevel, colour=None, base=None):
        """Add a rounded form: `top` units above what is there, or above `base`."""
        win = self._window(m)
        if win is None:
            return
        s = m[win]
        d = np.clip(distance_transform_edt(np.pad(s, 1))[1:-1, 1:-1] / (bevel * SS), 0, 1)
        dome = np.sqrt(1 - (1 - d) ** 2)
        H = self.H[win]
        under = H if base is None else np.full_like(H, float(base))
        H[s] = (under + top * dome)[s]
        if colour is not None:
            self.C[win][s] = colour

    def cut(self, m, depth, soft=.5):
        win = self._window(m)
        if win is None:
            return
        self.H[win] -= depth * gaussian_filter(m[win].astype(float), soft * SS)

    def level(self, m, height, colour=None):
        self.H[m] = height
        if colour is not None:
            self.C[m] = colour


def rosette(r, x, y, radius, petals=12, petal=GOLD, heart=WHITE):
    for i in range(petals):
        a = i / petals * 2 * math.pi
        w = math.pi / petals * .86
        tip = radius
        pts = [(x + math.cos(a + da) * d, y + math.sin(a + da) * d) for da, d in
               ((0, tip * .25), (-w * .75, tip * .7), (-w * .7, tip * .9), (0, tip), (w * .7, tip * .9), (w * .75, tip * .7))]
        r.raise_(r.poly(spline(pts, n=4)), 4, radius * .1, petal)
    r.raise_(r.disc(x, y, radius * .3), 6, radius * .22, heart)
    r.raise_(r.disc(x, y, radius * .13), 3, radius * .1, RED)


def star(r, x, y, radius, colour, up=6):
    for wavy in (True, False):
        for i in range(4):
            a = i * math.pi / 2 + (math.pi / 4 if wavy else 0)
            if wavy:
                for off in (-.17, 0, .17):
                    pts = [(x + math.cos(a + off * (1 - .3 * t) + .05 * math.sin(t * 9)) * radius * (.3 + .62 * t),
                            y + math.sin(a + off * (1 - .3 * t) + .05 * math.sin(t * 9)) * radius * (.3 + .62 * t)) for t in np.linspace(0, 1, 14)]
                    r.raise_(r.line(pts, radius * .06), up * .7, radius * .03, colour)
            else:
                b = .5
                pts = [(x + math.cos(a) * radius, y + math.sin(a) * radius), (x + math.cos(a + b) * radius * .3, y + math.sin(a + b) * radius * .3),
                       (x, y), (x + math.cos(a - b) * radius * .3, y + math.sin(a - b) * radius * .3)]
                r.raise_(r.poly(pts), up, radius * .14, colour)
    r.raise_(r.disc(x, y, radius * .25), up * 1.4, radius * .2, colour)
    r.cut(r.disc(x, y, radius * .16) & ~r.disc(x, y, radius * .12), 3)


def lamassu(r, ox, oy, k=1.0, stone=ALABASTER, base=26):
    """Winged bull with a crowned human head, in profile facing right. About 290 x 400 units."""
    T = lambda pts: [(ox + x * k, oy + y * k) for x, y in pts]
    form = lambda pts, top, bevel, smooth=True: r.raise_(r.poly(spline(T(pts)) if smooth else T(pts)), top, bevel * k, stone, base)
    over = lambda m, top, bevel: r.raise_(m, top, bevel * k, stone)
    groove = lambda pts, w=1.6, d=3.0: r.cut(r.line(T(pts), w * k), d)
    ring = lambda x, y, rad: r.cut(r.disc(*T([(x, y)])[0], rad * k) & ~r.disc(*T([(x, y)])[0], (rad - 1.6) * k), 2.4)

    # Far legs, tail, then the near side.
    form([(72, 250), (118, 262), (112, 305), (98, 335), (104, 378), (114, 396), (80, 396), (80, 340), (70, 300)], 8, 12)
    form([(150, 262), (186, 262), (190, 320), (204, 376), (216, 396), (182, 396), (172, 330)], 7, 12)
    form([(232, 235), (268, 238), (274, 305), (270, 376), (286, 396), (248, 396), (250, 320)], 10, 12)
    r.raise_(r.line(spline(T([(34, 200), (12, 222), (8, 270), (12, 318)]), False), 9 * k), 10, 4 * k, stone, base)
    r.raise_(r.poly(spline(T([(4, 312), (20, 312), (24, 344), (13, 366), (2, 344)]))), 12, 7 * k, stone, base)
    form([(28, 205), (60, 182), (130, 178), (200, 168), (248, 178), (268, 215), (262, 256), (226, 280), (170, 284), (110, 276), (66, 288), (28, 262), (20, 230)], 20, 44)
    form([(20, 226), (62, 222), (88, 256), (80, 296), (60, 330), (64, 376), (76, 396), (38, 396), (42, 336), (28, 300), (16, 262)], 22, 18)
    form([(204, 236), (254, 236), (256, 280), (242, 326), (242, 376), (256, 396), (216, 396), (220, 330), (208, 284)], 23, 18)
    for x0, x1 in ((38, 76), (216, 256), (80, 113), (182, 215), (249, 285)):  # hooves
        groove([(x0 + 1, 384), (x1 - 3, 384)], 2, 4)
    for x, y in ((52, 338), (231, 328)):  # tendons
        groove([(x, y), (x + 1, y + 38)], 1.6, 3)
    for row in range(3):  # curled hair along belly and chest
        for i in range(9 - row):
            ring(112 + i * 11 + row * 5, 270 - row * 9, 4.6)

    # Wing: long flight feathers, two rows of coverts, then a scaled shoulder.
    tips = spline([(2, 34), (-4, 58), (0, 84), (12, 110), (30, 134), (54, 156), (82, 176), (112, 194)], False, 6)
    for i in range(13):
        f = i / 12
        tx, ty = tips[int(f * (len(tips) - 1))]
        rx, ry = 214 - 6 * f, 150 + 72 * f
        mid = ((tx + rx) / 2, (ty + ry) / 2 - 16 * (1 - f))
        path = spline(T([(rx, ry), mid, (tx, ty)]), False, 12)
        r.raise_(r.line(path, 15 * k), 11 + (12 - i) * .25, 7 * k, stone, base + 14)
        r.cut(r.line(path, 1.4 * k), 3)
    for reach, count, wide, up in ((.52, 11, 15, 27), (.32, 9, 14, 33)):
        for i in range(count):
            f = i / (count - 1)
            tx, ty = tips[int(f * (len(tips) - 1))]
            rx, ry = 218 - 6 * f, 156 + 66 * f
            ex, ey = rx + (tx - rx) * reach, ry + (ty - ry) * reach - 7 * (1 - f)
            r.raise_(r.line(T([(rx, ry), (ex, ey)]), wide * k), up - 14, 7 * k, stone, base + 14)
            r.cut(r.line(T([(rx, ry), (ex, ey)]), 1.2 * k), 2)
    form([(196, 150), (228, 146), (250, 176), (248, 222), (222, 246), (198, 230), (188, 188)], 36, 20)
    for row in range(6):
        for i in range(4):
            ring(202 + i * 12 + (row % 2) * 6, 168 + row * 12, 5.6)

    # Head: hair, face, beard, horned crown.
    form([(188, 112), (214, 104), (226, 130), (222, 164), (204, 178), (184, 168), (180, 138)], 38, 16)
    for row in range(5):
        for i in range(3):
            ring(191 + i * 11 + (row % 2) * 4, 122 + row * 11, 5)
    form([(212, 76), (254, 74), (258, 90), (260, 96), (273, 114), (264, 120), (268, 126), (264, 131), (267, 137), (256, 146), (228, 146), (214, 120)], 40, 14, False)
    form([(222, 130), (244, 134), (264, 138), (270, 160), (272, 214), (236, 220), (228, 176)], 46, 12, False)
    for y in (152, 168, 184, 200):
        groove([(230, y + 2), (270, y)], 2, 5)
    for i in range(6):
        x = 235 + i * 6.4
        for y in (142, 158, 174, 190, 206):
            ring(x, y + 1, 3.2)
    m = r.poly(spline(T([(239, 102), (248, 96), (257, 101), (248, 106)])))
    over(m, 4, 4); ring(249, 101, 3.4)
    over(r.line(spline(T([(234, 95), (246, 88), (259, 92)]), False), 4 * k), 5, 2)
    over(r.poly(spline(T([(217, 104), (227, 102), (229, 116), (221, 126), (215, 116)]))), 6, 4)
    groove([(256, 129), (267, 128)], 1.6, 4)
    form([(206, 82), (257, 78), (254, 34), (248, 22), (216, 22), (209, 36)], 44, 12, False)
    for i in range(8):
        groove([(215 + i * 5, 8 + 14), (214.5 + i * 5, 34)], 1.6, 4)
    groove([(209, 38), (254, 36)], 2, 5)
    for y in (48, 59, 70):  # stacked horns of divinity
        over(r.line(spline(T([(207, y + 8), (232, y + 6), (250, y), (258, y - 11)]), False), 5 * k), 6, 2.5)
    return base


def sacred_tree(r, x, y0, y1, colour=GOLD):
    r.raise_(r.rect(x - 5, y0 + 60, x + 5, y1), 7, 5, colour)

    def palmette(px, py, size, turn=0.0):
        for i in range(7):
            a = -math.pi / 2 + turn + (i - 3) * .36
            tip = size * (1 - abs(i - 3) * .07)
            r.raise_(r.line([(px + math.cos(a) * size * .25, py + math.sin(a) * size * .25), (px + math.cos(a) * tip, py + math.sin(a) * tip)], size * .19), 6, size * .1, WHITE if i % 2 else colour)
        r.raise_(r.disc(px, py, size * .24), 8, size * .2, RED)

    span = y1 - y0 - 60
    levels = [y0 + 60 + span * f for f in (.2, .46, .72)]
    for ly in levels:
        for side in (-1, 1):
            r.raise_(r.line(spline([(x, ly + 26), (x + side * 26, ly + 10), (x + side * 46, ly + 18)], False), 5), 5, 2.5, colour)
            palmette(x + side * 48, ly + 14, 24, side * .5)
        r.raise_(r.rect(x - 11, ly + 22, x + 11, ly + 32), 9, 4, WHITE)
    for side in (-1, 1):
        for a, b in zip(levels, levels[1:]):
            r.raise_(r.line(spline([(x + side * 48, a + 20), (x + side * 62, (a + b) / 2 + 14), (x + side * 48, b - 14)], False), 4), 4, 2, colour)
    palmette(x, y0 + 60, 50)
    r.raise_(r.rect(x - 22, y1 - 12, x + 22, y1), 8, 4, WHITE)


def finish(r, name, contrast):
    """Weather the stone, add contact shadows, and store."""
    solid = r.H > 0
    rough = gaussian_filter(rng.standard_normal(r.H.shape), .8 * SS) * SS * .9 + gaussian_filter(rng.standard_normal(r.H.shape), 3.5 * SS) * SS * 5
    H = np.where(solid, gaussian_filter(r.H, .45 * SS) + rough * contrast, 0)
    hollow = np.clip((gaussian_filter(np.where(solid, H, 20), 7 * SS) - H) / 12, -.35, 1)
    stain = gaussian_filter(rng.standard_normal(r.H.shape), (26 * SS, 9 * SS)) * 26 * SS
    C = r.C * (1 - .55 * np.clip(hollow, 0, 1) + .25 * np.clip(-hollow, 0, 1))[..., None] * (1 + .10 * np.clip(stain, -2, 2) + rough * .05)[..., None]
    f = FINAL / SS
    small = lambda a: np.asarray(Image.fromarray(a.astype(np.float32)).resize((round(r.w * FINAL), round(r.h * FINAL)), Image.BOX))
    h = small(H)
    gy, gx = np.gradient(h, 1 / FINAL)
    pack = lambda g: 127.5 + 127.5 * np.clip(g / 3, -1, 1)
    grey = np.concatenate([pack(gx), pack(gy), np.where(small(solid.astype(float)) > .5, 8 + np.clip(h, 0, 96) * 2.55, 0)])
    Image.fromarray(np.clip(grey, 0, 255).astype(np.uint8)).convert("RGB").save(OUT / f"{name}-relief.webp", quality=82, method=6)
    rgb = np.stack([small(np.clip(C[..., i], 0, 255)) for i in range(3)], -1)
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(OUT / f"{name}-colour.webp", quality=80, method=6)
    print(name, h.shape, "height", round(float(h.min()), 1), round(float(h.max()), 1), [(p.name, p.stat().st_size // 1024) for p in OUT.glob(f"{name}-*.webp")])


def gate():
    W, Ht, CX = 1024, 832, 1024
    r = Relief(W, Ht, 20, SAND)
    # Brick courses.
    joints = np.zeros_like(r.H, bool)
    tint = np.ones_like(r.H)
    for row, y in enumerate(range(0, Ht, 26)):
        joints |= r.rect(0, y, W, y + 1.8)
        for x in range(-78 + (row % 2) * 39, W, 78):
            joints[int(y * SS):int((y + 26) * SS), max(0, int(x * SS)):max(0, int((x + 1.8) * SS))] = True
            tint[int(y * SS):int((y + 26) * SS), max(0, x * SS):max(0, (x + 78) * SS)] = rng.uniform(.86, 1.08)
    r.C *= tint[..., None]
    r.cut(joints, 3.4, .7)

    # Glazed frieze between two beaded borders.
    def band(y0, y1, up=4):
        r.level(r.rect(0, y0, W, y1), 20 + up, BLUE)
    band(78, 160)
    for y in (78, 150):
        for i in range(0, W // 16 + 1):
            r.raise_(r.rect(i * 16 + 1, y, i * 16 + 15, y + 10), 5, 3, (GOLD, WHITE)[i % 2])
    for i in range(0, 16):
        rosette(r, 1024 - 33 - i * 66, 119, 27)
        r.raise_(r.rect(1024 - 67 - i * 66, 94, 1024 - 65 - i * 66, 144), 3, 1, WHITE)

    # Recessed niches with glazed sacred trees.
    for cx in (100, 290):
        for i, inset in enumerate((0, 9, 18)):
            r.level(r.rect(cx - 88 + inset, 200 + inset, cx + 88 - inset, 790), 17 - i * 5, tuple(c * (.95 - i * .05) for c in SAND))
        r.level(r.rect(cx - 66, 232, cx + 66, 776), 9, BLUE)
        for x in (cx - 66, cx + 59):
            for i in range(34):
                r.raise_(r.rect(x, 232 + i * 16 + 1, x + 7, 232 + i * 16 + 15), 4, 2.5, (GOLD, WHITE)[i % 2])
        rosette(r, cx, 278, 28)
        sacred_tree(r, cx, 330, 740)

    # Alabaster slab with the winged bull.
    r.level(r.rect(430, 330, 776, 832), 22, ALABASTER)
    r.raise_(r.rect(430, 330, 776, 342), 14, 5, ALABASTER)
    r.raise_(r.rect(430, 800, 776, 832), 20, 5, ALABASTER)
    for i in range(6):
        rosette(r, 459 + i * 57.5, 362, 15, 10, ALABASTER, ALABASTER)
    lamassu(r, 464, 396, 1.02)

    # Arch: gold edges, blue ground, rosettes following the curve down the jambs.
    yy, xx = np.mgrid[0:Ht * SS, 0:W * SS] / SS
    dist = np.where(yy < 420, np.hypot(xx - CX, yy - 420), CX - xx)
    def ring(a, b, height, colour, bevel=None):
        m = (dist >= a) & (dist < b) & (yy > 100)
        if bevel: r.raise_(m, height - 24, bevel, colour, 24)
        else: r.level(m, height, colour)
    ring(190, 252, 26, BLUE)
    ring(190, 199, 38, GOLD, 4); ring(243, 252, 36, GOLD, 4)
    for i in range(6):
        a = math.pi / 2 + math.pi / 2 * i / 5.2
        rosette(r, CX + math.cos(a) * 221, 420 - math.sin(a) * 221, 20)
    for i in range(7):
        rosette(r, CX - 221, 462 + i * 58, 20)
    r.H[(dist < 190) & (yy > 100)] = 0

    # Stepped battlements against the sky.
    for i in range(0, 12):
        x = 1024 - i * 96
        for half, depth in ((14, 60), (26, 40), (38, 20)):
            r.H[r.rect(max(0, x - half), 0, min(W, x + half), depth)] = 0
        r.raise_(r.rect(max(0, x - 96 + 44), 28, max(1, x - 44), 52), 4, 3, BLUE) if x - 44 > 1 else None
    finish(r, "gate", 1.0)
    return r


def door():
    W, Ht = 190, 602
    r = Relief(W, Ht, 20, WOOD)
    for x in range(0, W, 38):
        r.cut(r.rect(x, 0, x + 2, Ht), 6, .8)
    grain = gaussian_filter(rng.standard_normal(r.H.shape), (40 * SS, .6 * SS)) * 60
    r.C *= (1 + .16 * np.clip(grain, -2, 2))[..., None]
    for y in (92, 176, 440, 524):
        r.raise_(r.rect(0, y, W, y + 42), 9, 4, BRONZE)
        for edge in (y + 5, y + 35):
            r.raise_(r.rect(0, edge, W, edge + 2.5), 3, 1.2, BRONZE)
        for i in range(5):
            rosette(r, 19 + i * 38, y + 21, 12, 8, BRONZE, BRONZE)
    for y in (68, 152, 250, 410, 500, 584):
        for i in range(5):
            r.raise_(r.disc(19 + i * 38, y, 5), 8, 5, BRONZE)
    r.raise_(r.rect(178, 0, 190, Ht), 8, 4, BRONZE)
    r.raise_(r.disc(190, 330, 84), 14, 6, BRONZE)
    r.cut(r.disc(190, 330, 76) & ~r.disc(190, 330, 72), 5)
    star(r, 190, 330, 68, GOLD, 9)
    finish(r, "door", .7)
    return r


if __name__ == "__main__":
    if "--look" in sys.argv:  # text view of the winged bull, for checking its shape in a terminal
        r = Relief(300, 410, 20, ALABASTER); lamassu(r, 6, 2)
        rows = r.H[::SS * 8, ::SS * 4]
        ramp = " .:-=+*#%@"
        for row in rows: print("".join(ramp[int(np.clip((v - 20) / 56 * 9, 0, 9))] for v in row))
    else:
        gate(); door()
