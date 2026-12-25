"""Textures of the four daytime tracks: python3 tools/gen_wilds.py

land_col / land_nrm: nine tiles of 1024 px stacked in one tall picture, which the game cuts into a
texture array: 0 grass, 1 sand, 2 rock, 3 jungle floor, 4 pavers, 5 slabs, 6 planks, 7 bark,
8 masonry. Colours are scaled to the same mean brightness (0.25 linear), so the game tints them.
In land_nrm red and green are the normal and blue is the roughness.
leaves: eight foliage cards of 512 px, 4 x 2: 0 palm frond, 1 fern frond, 2 small leaves,
3 broad leaves, 4 grass tuft, 5 reeds, 6 hanging vines, 7 meadow flowers.
"""
import math
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from gen_textures import OUT, noise, normal, rng

N = 1024


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return np.asarray(a) * (1 - t[..., None]) + np.asarray(b) * t[..., None]


def strokes(n, count, length, width, angle, spread, seed):
    """Short blades drawn on a wrapping tile: height map 0..1 and a random tone per blade."""
    r = random.Random(seed)
    im, tone = Image.new("L", (n, n), 0), Image.new("L", (n, n), 128)
    d, dt = ImageDraw.Draw(im), ImageDraw.Draw(tone)
    for q in range(count):
        x, y, a = r.random() * n, r.random() * n, angle + r.uniform(-spread, spread)
        ln, h, t = length * r.uniform(0.5, 1.2), int(60 + 195 * q / count), r.randrange(60, 200)
        bend = r.uniform(-0.5, 0.5)
        pts = [(x, y)]
        for s in range(3):
            a += bend / 3
            pts.append((pts[-1][0] + math.cos(a) * ln / 3, pts[-1][1] + math.sin(a) * ln / 3))
        ext = ln * 1.1
        for ox in ([0] + ([n] if x < ext else []) + ([-n] if x > n - ext else [])):
            for oy in ([0] + ([n] if y < ext else []) + ([-n] if y > n - ext else [])):
                p = [(u + ox, v + oy) for u, v in pts]
                d.line(p, fill=h, width=width)
                dt.line(p, fill=t, width=width)
    return np.asarray(im.filter(ImageFilter.GaussianBlur(0.7)), float) / 255, np.asarray(tone.filter(ImageFilter.GaussianBlur(0.7)), float) / 255


def cells(rows, cols, off, gap, wob, n=N):
    """Running-bond blocks: bevel mask, row and column ids."""
    y, x = np.mgrid[0:n, 0:n] / n
    x = x + (noise(n, 1.6, 3) - 0.5) * wob
    y = y + (noise(n, 1.6, 3) - 0.5) * wob
    r = np.floor(y * rows).astype(int) % rows
    cx = x * cols + (r % 2) * off
    c = np.floor(cx).astype(int) % cols
    fx, fy = cx % 1, (y * rows) % 1
    d = np.minimum(np.minimum(fx, 1 - fx) / cols, np.minimum(fy, 1 - fy) / rows)
    return ss(gap * 0.4, gap * 2.2, d + (noise(n, 1.1, 20) - 0.5) * gap), r, c


def grass():
    h, t = strokes(N, 26000, 30, 2, -1.57, 1.5, 1)
    big = noise(N, 1.5, 2)
    c = mix((0.16, 0.24, 0.06), (0.40, 0.50, 0.16), np.clip(h * 0.75 + (t - 0.5) * 0.6, 0, 1))
    c = mix(c, (0.52, 0.47, 0.20), ss(0.68, 0.95, t) * 0.6) * (0.75 + 0.5 * big)[..., None]
    return c, h + big * 0.4, 3.0, 0.92 - 0.12 * h


def sand():
    y, x = np.mgrid[0:N, 0:N] / N
    w = noise(N, 1.8, 2) - 0.5
    p = y * 22 + x * 3 + w * 5
    rip = (0.5 + 0.5 * np.sin(math.tau * p + 0.6 * np.sin(math.tau * p))) * (0.45 + 0.55 * noise(N, 1.7, 2))
    g, big = noise(N, 0.1, 100), noise(N, 1.5, 2)
    c = mix((0.60, 0.45, 0.28), (0.78, 0.62, 0.42), np.clip(rip * 0.6 + (g - 0.5) * 0.9 + big * 0.3, 0, 1))
    return c, rip * 0.9 + g * 0.14, 3.2, 0.9 - 0.1 * g


def rock():
    a = noise(N, 1.35, 2)
    crack = 1 - ss(0.0, 0.05, np.abs(noise(N, 1.5, 3) - 0.5)) * 1.0
    crack = np.maximum(crack, (1 - ss(0.0, 0.03, np.abs(noise(N, 1.5, 5) - 0.52))) * 0.7)
    fine = noise(N, 0.7, 20)
    y = np.mgrid[0:N, 0:N][0] / N
    st = 0.5 + 0.5 * np.sin(math.tau * (y * 9 + (a - 0.5) * 5))
    h = a * 1.6 + fine * 0.35 + st * 0.22 - crack * 0.35
    c = mix((0.26, 0.24, 0.22), (0.52, 0.48, 0.43), np.clip(a * 0.7 + (fine - 0.5) * 0.9 + st * 0.18, 0, 1)) * (1 - 0.5 * crack)[..., None]
    return c, h, 7.0, 0.86 - 0.15 * a


def floor():
    h, t = strokes(N, 9000, 34, 9, 0, 3.2, 3)
    big = noise(N, 1.4, 2)
    c = mix((0.13, 0.10, 0.05), (0.42, 0.30, 0.13), np.clip(h * 0.5 + (t - 0.5) * 0.9 + 0.1, 0, 1))
    c = mix(c, (0.20, 0.34, 0.08), ss(0.48, 0.64, big + (noise(N, 0.6, 20) - 0.5) * 0.3) * 0.85)
    return c, h * 0.8 + big, 3.6, 0.88 - 0.1 * h


def blocks(rows, cols, off, gap, wob, a, b, rough):
    m, r, c = cells(rows, cols, off, gap, wob)
    tone, lift = rng.random((rows, cols))[r, c], rng.random((rows, cols))[r, c]
    fine, big = noise(N, 0.6, 24), noise(N, 1.5, 2)
    chips = ss(0.60, 0.72, noise(N, 1.1, 8))
    h = m * (0.8 + 0.3 * lift) + fine * 0.16 + big * 0.3 - chips * 0.14
    col = mix(a, b, np.clip(tone * 0.65 + (fine - 0.5) * 0.8 + big * 0.3, 0, 1)) * (0.42 + 0.58 * m)[..., None] * (1 - 0.12 * chips)[..., None]
    return col, h, 4.5, rough + 0.12 * fine


def planks():
    y, x = np.mgrid[0:N, 0:N] / N
    k = 7
    c = np.floor(y * k).astype(int) % k
    fy = (y * k) % 1
    r = random.Random(4)
    cut = np.array([r.random() for _ in range(k)])[c]
    d = np.minimum(np.minimum(fy, 1 - fy) / k, np.minimum((x - cut) % 1, (cut - x) % 1))
    m = ss(0.002, 0.010, d)
    warp = noise(N, 1.7, 2)
    f = np.fft.fftfreq(N) * N
    fx, fv = np.meshgrid(f, f)
    a = 1 / np.maximum(np.hypot(fx * 9, fv), 6) ** 0.9
    g = np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * a).real
    g = np.clip((g - g.mean()) / g.std() * 0.2 + 0.5, 0, 1)
    nail = np.zeros_like(x)
    for u in (0.02, 0.98):
        for v in (0.25, 0.75):
            nail = np.maximum(nail, 1 - ss(0.0035, 0.0055, np.hypot((x - cut - u) % 1 - 0.0, 0) + np.abs(fy - v) / k))
    tone = np.array([r.random() for _ in range(k)])[c]
    col = mix((0.24, 0.16, 0.09), (0.52, 0.38, 0.24), np.clip(g * 0.8 + tone * 0.35 + warp * 0.1 - 0.1, 0, 1)) * (0.3 + 0.7 * m)[..., None] * (1 - 0.6 * nail)[..., None]
    return col, m * 1.1 + g * 0.45 + tone * 0.2, 4.0, 0.80 - 0.18 * g


def bark():
    f = np.fft.fftfreq(N) * N
    fx, fv = np.meshgrid(f, f)
    def aniso(k, lo, b):
        a = 1 / np.maximum(np.hypot(fx, fv * k), lo) ** b
        a[0, 0] = 0
        z = np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * a).real
        return (z - z.mean()) / z.std()
    ridge = 1 - np.clip(np.abs(aniso(5, 8, 1.7)) * 1.3, 0, 1)
    fine = np.clip(aniso(3, 20, 0.9) * 0.2 + 0.5, 0, 1)
    h = 1 - ridge ** 2.2 + fine * 0.35
    col = mix((0.13, 0.09, 0.06), (0.46, 0.35, 0.25), np.clip(h * 0.62 + (fine - 0.5) * 0.5, 0, 1))
    col = mix(col, (0.22, 0.32, 0.10), ss(0.60, 0.75, noise(N, 1.4, 3)) * 0.55)
    return col, h, 6.0, 0.88 - 0.1 * fine


def land():
    tiles = [grass(), sand(), rock(), floor(), blocks(12, 6, 0.5, 0.0045, 0.004, (0.34, 0.27, 0.23), (0.58, 0.48, 0.41), 0.62),
             blocks(5, 4, 0.5, 0.0035, 0.004, (0.46, 0.38, 0.28), (0.68, 0.59, 0.46), 0.68), planks(), bark(),
             blocks(6, 4, 0.5, 0.0045, 0.006, (0.48, 0.38, 0.27), (0.70, 0.58, 0.43), 0.8)]
    cs, ns = [], []
    for c, h, k, rough in tiles:
        c = np.clip(c, 0.004, 1)
        lin = c ** 2.2
        lin *= 0.25 / (lin @ np.array([0.2126, 0.7152, 0.0722])).mean()
        cs.append(np.clip(lin, 0, 1) ** (1 / 2.2))
        nn = normal(h, k)
        nn[..., 2] = np.clip(rough, 0, 1)
        ns.append(nn)
    for a, name, q in ((cs, "land_col", 66), (ns, "land_nrm", 50)):
        Image.fromarray((np.concatenate(a) * 255 + 0.5).astype(np.uint8)).save(f"{OUT}/{name}.webp", quality=q, method=5)


# --- leaves ---------------------------------------------------------------------------
S = 1024      # each card is drawn at twice its size


def leaf(d, x, y, a, ln, w, col, fold=0.25, tip=0.55, r=random):
    """One leaf from its stalk: a lit half, a darker half and a pale rib."""
    c, s = math.cos(a), math.sin(a)
    up, dn = [], []
    for i in range(9):
        t = i / 8
        q = w * math.sin(math.pi * min(1, t ** tip)) ** 0.8 * (1 if t < 1 else 0)
        up.append((x + c * ln * t - s * q, y + s * ln * t + c * q))
        dn.append((x + c * ln * t + s * q, y + s * ln * t - c * q))
    k = r.uniform(0.75, 1.2)
    sh = lambda f: tuple(int(max(0, min(255, v * k * f))) for v in col) + (255,)
    d.polygon(up + dn[::-1], fill=sh(1.0))
    d.polygon(up + [(x + c * ln, y + s * ln), (x, y)], fill=sh(1 - fold))
    d.line([(x, y), (x + c * ln * 0.92, y + s * ln * 0.92)], fill=sh(1.35), width=max(1, int(w * 0.10)))


def card(fn, seed):
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    fn(ImageDraw.Draw(im), random.Random(seed))
    a = np.asarray(im.resize((512, 512), Image.LANCZOS), float) / 255
    # spread the colour under the transparent part, so mipmaps do not get dark edges
    rgb, al = a[..., :3], a[..., 3:]
    fill = Image.fromarray((np.concatenate([rgb * al, al], 2) * 255).astype(np.uint8), "RGBA")
    out, cover = rgb * al, al.copy()
    for k in (2, 5, 12, 30, 80):
        b = np.asarray(Image.merge("RGBA", [c.filter(ImageFilter.GaussianBlur(k)) for c in fill.split()]), float) / 255
        out = out + (1 - cover) * b[..., :3]
        cover = cover + (1 - cover) * b[..., 3:]
    return np.concatenate([out / np.maximum(cover, 1e-3), al], 2)


def palm(d, r):
    for i in range(74):
        t = i / 73
        x = 30 + t * 930
        ln = 330 * math.sin(math.pi * (0.10 + 0.86 * t)) ** 0.7 + 40
        for s in (-1, 1):
            leaf(d, x, 512, s * (1.25 - 0.75 * t) + r.uniform(-0.05, 0.05), ln * r.uniform(0.85, 1.05), 11, (96, 128, 48), 0.3, 0.5, r)
    d.line([(0, 512), (980, 512)], fill=(150, 140, 74, 255), width=12)


def fern(d, r):
    for i in range(21):
        t = i / 20
        x = 60 + t * 880
        ln = 400 * (1 - t) ** 0.8 * min(1, 0.35 + t * 5) + 26
        for s in (-1, 1):
            a = s * (1.32 - 0.35 * t)
            n = max(3, int(ln / 20))
            for q in range(n):
                f = q / n
                px, py = x + math.cos(a) * ln * f, 512 + math.sin(a) * ln * f
                for z in (-1, 1):
                    leaf(d, px, py, a + z * 0.95, (1 - f) * 22 + 9, 6, (72, 124, 40), 0.25, 0.6, r)
            d.line([(x, 512), (x + math.cos(a) * ln, 512 + math.sin(a) * ln)], fill=(92, 118, 44, 255), width=4)
    d.line([(0, 512), (960, 512)], fill=(110, 100, 46, 255), width=9)


def cluster(n, ln, w, col):
    def f(d, r):
        for q in range(7):
            a = r.random() * math.tau
            d.line([(512, 512), (512 + math.cos(a) * 330, 512 + math.sin(a) * 330)], fill=(84, 62, 36, 255), width=9)
        for q in range(n):
            a, k = r.random() * math.tau, r.random() ** 0.6
            f0 = 0.55 + 0.55 * q / n      # the later, upper leaves are brighter
            leaf(d, 512 + math.cos(a) * 330 * k, 512 + math.sin(a) * 330 * k, a + r.uniform(-0.9, 0.9), ln * r.uniform(0.7, 1.15), w, tuple(v * f0 for v in col), 0.28, 0.65, r)
    return f


def blades(n, w, col, tops=None, spread=0.55):
    def f(d, r):
        for q in range(n):
            x, a, ln = 512 + r.uniform(-300, 300) * (0.8 if spread > 0.3 else 1.25), -math.pi / 2 + r.uniform(-spread, spread), r.uniform(430, 940)
            bend, p, pts = r.uniform(-0.6, 0.6) * spread, (x, 1023), []
            for s in range(9):
                pts.append(p)
                p = (p[0] + math.cos(a) * ln / 8, p[1] + math.sin(a) * ln / 8)
                a += bend / 4
            f0 = 0.6 + 0.55 * q / n
            c = tuple(int(min(255, v * f0 * r.uniform(0.85, 1.15))) for v in col) + (255,)
            for s in range(8):
                d.line([pts[s], pts[s + 1]], fill=c, width=max(2, int(w * (1 - s / 8.5))))
            if tops:
                tops(d, r, pts[-1], a)
    return f


def papyrus(d, r, p, a):
    if r.random() < 0.55:
        for q in range(26):
            b = a + r.uniform(-1.5, 1.5)
            d.line([p, (p[0] + math.cos(b) * 95, p[1] + math.sin(b) * 95 + 20)], fill=(142, 148, 66, 255), width=4)


def flower(d, r, p, a):
    if r.random() < 0.45:
        c, k = r.choice([(236, 176, 52), (226, 110, 60), (190, 130, 210), (240, 230, 200)]), r.uniform(15, 26)
        for q in range(6):
            b = q / 6 * math.tau
            d.ellipse([p[0] + math.cos(b) * k - k * 0.7, p[1] + math.sin(b) * k - k * 0.7, p[0] + math.cos(b) * k + k * 0.7, p[1] + math.sin(b) * k + k * 0.7], fill=c + (255,))
        d.ellipse([p[0] - k * 0.5, p[1] - k * 0.5, p[0] + k * 0.5, p[1] + k * 0.5], fill=(130, 80, 24, 255))


def vines(d, r):
    for q in range(13):
        x, y, ln = 60 + q * 76, 0, r.uniform(420, 1000)
        ph = r.random() * 6
        while y < ln:
            nx = x + math.sin(y * 0.012 + ph) * 3
            d.line([(x, y), (nx, y + 14)], fill=(74, 66, 32, 255), width=6)
            x, y = nx, y + 14
            for s in (-1, 1):
                if r.random() < 0.62:
                    leaf(d, x, y, math.pi / 2 - s * r.uniform(0.5, 1.2), r.uniform(28, 58), 13, (74, 120, 40), 0.3, 0.6, r)


def leaves():
    cs = [card(palm, 1), card(fern, 2), card(cluster(430, 88, 21, (112, 142, 52)), 3), card(cluster(150, 210, 52, (78, 128, 44)), 4),
          card(blades(120, 15, (124, 146, 62)), 5), card(blades(80, 14, (126, 146, 70), papyrus, 0.16), 6), card(vines, 7), card(blades(90, 9, (112, 138, 54), flower, 0.3), 8)]
    a = np.concatenate([np.concatenate(cs[:4], 1), np.concatenate(cs[4:], 1)])
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(f"{OUT}/leaves.webp", quality=84, alpha_quality=80, method=5, exact=True)


if __name__ == "__main__":
    land()
    leaves()
