"""Street textures and the final image files: python3 tools/gen_textures.py

Makes the paving and riveted-plate tiles from height maps with numpy, then converts every baked and
generated tile to WebP in public/assets. The red channel of an _orm file is the window glass (walls)
or the height (paving), green is roughness, blue is metal.
"""
import json
import os
import re

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, OUT = os.path.join(ROOT, "build", "raw"), os.path.join(ROOT, "public", "assets")
rng = np.random.default_rng(5)


def noise(n, beta, lo=1):
    """Tileable noise with a 1/f^beta spectrum, scaled to 0..1."""
    f = np.fft.fftfreq(n) * n
    r = np.hypot(*np.meshgrid(f, f))
    a = np.where(r < lo, 0, 1 / np.maximum(r, 1) ** beta)
    z = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * a).real
    z = (z - z.mean()) / z.std()
    return np.clip(z * 0.18 + 0.5, 0, 1)


def normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength      # image rows run down, v runs up
    n = np.dstack([-dx, dy, np.ones_like(h)])
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5


def save(a, name, q=86):
    if a.ndim == 2:
        a = np.dstack([a] * 3)
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, name + ".webp"), quality=q, method=5)


def paving(n=1024):
    """5 x 5 m of dark basalt setts in a running bond, worn smooth, joints full of water."""
    y, x = np.mgrid[0:n, 0:n] / n
    rows, cols = 14, 7
    r = np.floor(y * rows).astype(int)
    off = np.where(r % 2, 0.5, 0.0)
    cx = x * cols + off
    c = np.floor(cx).astype(int) % cols
    fx, fy = cx % 1, (y * rows) % 1
    dx = np.minimum(fx, 1 - fx) * 5 / cols
    dy = np.minimum(fy, 1 - fy) * 5 / rows
    d = np.minimum(dx, dy) - 0.006 + (noise(n, 1.2, 20) - 0.5) * 0.02
    t = np.clip(d / 0.045, 0, 1)
    bev = t * t * (3 - 2 * t)
    lift = rng.random((rows, cols))[r % rows, c]
    tone = rng.random((rows, cols))[r % rows, c]
    grain, big = noise(n, 0.35, 60), noise(n, 1.7, 2)
    h = bev * (0.75 + 0.25 * lift) + grain * 0.10 + big * 0.25
    col = 0.30 + 0.16 * tone + 0.16 * (grain - 0.5) + 0.12 * (big - 0.5)
    col = col * (0.35 + 0.65 * bev)
    rgb = np.dstack([col * 0.98, col * 0.97, col * 1.06])
    save(rgb, "pave_col")
    save(normal(h, 5.0), "pave_nrm", 90)
    save(np.dstack([np.clip(bev * 0.6 + big * 0.4, 0, 1), 0.42 + 0.3 * grain + 0.12 * tone, np.zeros_like(h)]), "pave_orm")


def plates(n=512):
    """4 x 4 m of riveted copper plate for the tunnels."""
    y, x = np.mgrid[0:n, 0:n] / n
    fx, fy = (x * 2) % 1, (y * 2 + 0.5 * (np.floor(x * 2) % 2)) % 1
    d = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy)) * 2
    seam = np.clip(d / 0.03, 0, 1)
    riv = np.zeros_like(x)
    for u in (0.055, 0.945):
        for q in range(8):
            v = (q + 0.5) / 8
            for px, py in ((u, v), (v, u)):
                rr = np.hypot(fx - px, fy - py) / 0.016
                riv = np.maximum(riv, np.sqrt(np.clip(1 - rr * rr, 0, 1)))
    st, big = noise(n, 1.0, 6), noise(n, 1.6, 2)
    h = seam * 0.8 + riv * 0.9 + big * 0.3
    col = (0.5 + 0.35 * (big - 0.5) + 0.25 * (st - 0.5)) * (0.4 + 0.6 * seam)
    save(np.dstack([col, col, col]), "plate_col")
    save(normal(h, 3.0), "plate_nrm", 90)
    save(np.dstack([seam, 0.36 + 0.35 * st, np.full_like(h, 0.75)]), "plate_orm")


def track_data():
    """Copies the first track's layout, hills and tunnels out of the Godot game."""
    src = open(os.path.join(os.path.dirname(ROOT), "scripts", "tracks.gd")).read()
    out = {}
    for key in ("layout", "heights", "indoor"):
        i = src.index('"%s": [' % key) + len(key) + 4
        depth, j = 0, i
        while True:
            depth += {"[": 1, "]": -1}.get(src[j], 0)
            j += 1
            if depth == 0:
                break
        out[key] = json.loads(re.sub(r"\s+", " ", src[i:j]))
    with open(os.path.join(ROOT, "src", "track1.json"), "w") as f:
        json.dump(out, f)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    track_data()
    paving()
    plates()
    for t in ("facade_a", "facade_b", "shop"):
        for k in ("col", "nrm", "orm"):
            Image.open(os.path.join(RAW, f"{t}_{k}.png")).save(os.path.join(OUT, f"{t}_{k}.webp"), quality=88 if k == "nrm" else 84, method=5)
