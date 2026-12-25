"""Scenery of the daytime tracks in Blender: python3 tools/blender/wilds.py [common|outskirts|amonkhet|jungle ...]

Each word makes one <name>.glb. A material called "<name>_d<k>" gets tile k of land_col.webp laid
over it from three sides by the game (2 rock, 5 slabs, 6 planks, 7 bark, 8 masonry). Objects named
"<model>_leaf" are foliage cards that wear leaves.webp; the game shades and sways them.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402  (first: it provides bmesh and mathutils)
import bmesh  # noqa: E402
from mathutils import Euler, Vector, noise  # noqa: E402

from kit import G, Kit, active, apply_mods, bake_ao, export, material, obj_from_bm, reset, smooth  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "build", "raw")
TAU = math.tau


def mats():
    return [material("rock_d2", (0.36, 0.33, 0.30), 0, 0.9), material("redrock_d2", (0.62, 0.34, 0.19), 0, 0.9), material("lava", (0.05, 0.02, 0.02), 0, 0.6, (1.0, 0.25, 0.04), 6),
            material("basalt_d2", (0.13, 0.11, 0.10), 0, 0.9), material("moon_d2", (0.62, 0.58, 0.55), 0, 0.85),
            material("sand_d8", (0.74, 0.58, 0.38), 0, 0.85), material("slab_d5", (0.70, 0.56, 0.38), 0, 0.8), material("sandsm_d2", (0.72, 0.57, 0.38), 0, 0.8),
            material("wood_d6", (0.30, 0.20, 0.12), 0, 0.8), material("bark_d7", (0.27, 0.20, 0.14), 0, 0.9), material("palmbark_d7", (0.42, 0.33, 0.23), 0, 0.9), material("palebark_d7", (0.44, 0.36, 0.28), 0, 0.85),
            material("plaster_d2", (0.80, 0.70, 0.56), 0, 0.85), material("hide_d2", (0.30, 0.34, 0.20), 0, 0.7), material("hide2_d2", (0.42, 0.24, 0.13), 0, 0.7),
            material("copper", (0.66, 0.30, 0.14), 0.9, 0.34), material("brass", (0.80, 0.56, 0.22), 0.95, 0.28), material("verdigris", (0.10, 0.34, 0.30), 0.5, 0.55),
            material("iron", (0.05, 0.05, 0.06), 0.7, 0.45), material("gold", (0.92, 0.62, 0.18), 1.0, 0.25), material("lapis", (0.04, 0.12, 0.45), 0.1, 0.35),
            material("red", (0.55, 0.05, 0.03), 0, 0.7), material("cream", (0.80, 0.74, 0.60), 0, 0.8), material("blue", (0.05, 0.16, 0.50), 0, 0.7), material("orange", (0.85, 0.35, 0.06), 0, 0.7),
            material("dark", (0.02, 0.018, 0.016), 0, 0.9), material("aether", (0.05, 0.3, 0.4), 0, 0.3, (0.15, 0.75, 1.0), 6), material("lamp", (1, 0.6, 0.3), 0, 0.4, (1.0, 0.55, 0.22), 6),
            material("moss", (0.14, 0.24, 0.05), 0, 0.95), material("shell", (0.02, 0.10, 0.09), 0.7, 0.25), material("mush", (0.70, 0.30, 0.12), 0, 0.5), material("sporeglow", (0.2, 0.5, 0.2), 0, 0.5, (0.35, 1.0, 0.4), 3),
            material("skin1", (0.30, 0.17, 0.10), 0, 0.8), material("ice", (0.75, 0.8, 0.9), 0.2, 0.1)]


class Wild(Kit):
    """The kit plus rough stones, foliage cards and grown shapes."""

    def __init__(self, ms):
        super().__init__(ms)
        self.cards = []
        self.grown = []

    def blob(self, c, r, mat, seed=0, amp=0.18, freq=1.4, sub=3, flat=None, strata=0.0, rot=0.0, facet=0.0):
        """A noisy ball: radii r (3), pushed in and out by noise, cut off below `flat`."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
        off = Vector((seed * 7.3, seed * 3.1, seed * 5.7))
        cs, sn = math.cos(rot), math.sin(rot)
        for v in bm.verts:
            n = v.co.normalized()
            d = 1 + amp * (noise.noise(n * freq + off) * 1.2 + 0.5 * noise.noise(n * freq * 2.3 + off) + 0.25 * noise.noise(n * freq * 5 + off))
            if facet:      # broken faces: cells of noise push flat sides in
                d -= facet * noise.cell(n * 1.7 + off)
            x, y, z = n.x * r[0] * d, n.z * r[1] * d, n.y * r[2] * d
            if strata:
                k = y / strata
                q = 1 + 0.10 * (math.floor(k) % 2) + 0.06 * math.sin(math.floor(k) * 12.9)
                x, z = x * q, z * q
            if flat is not None:
                y = max(y, flat)
            v.co = G(c[0] + x * cs + z * sn, c[1] + y, c[2] - x * sn + z * cs)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._add(bm, mat)

    def heap(self, prof, mat, seed=0, segs=40, amp=0.12, freq=1.2, c=(0, 0, 0), sq=1.0, sub=1):
        """A lathe with noise: hills, mesas, volcanoes. prof = [(radius, height)]."""
        bm = bmesh.new()
        off, rows = Vector((seed * 9.1, seed * 2.3, 0)), []
        for r, y in prof:
            ring = []
            for i in range(segs):
                a = TAU * i / segs
                p = Vector((math.cos(a) * freq, math.sin(a) * freq, y / max(prof[0][0], 1) * 3))
                k = 1 + amp * (noise.noise(p + off) * 1.5 + 0.6 * noise.noise(p * 2.7 + off) + 0.3 * noise.noise(p * 6 + off))
                ring.append(bm.verts.new(G(c[0] + math.cos(a) * r * k, c[1] + y * (1 + amp * 0.25 * noise.noise(p * 2 + off)), c[2] + math.sin(a) * r * k * sq)))
            rows.append(ring)
        for a, b in zip(rows, rows[1:]):
            for i in range(segs):
                j = (i + 1) % segs
                bm.faces.new((a[i], a[j], b[j], b[i]))
        bm.faces.new(rows[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._add(bm, mat)

    def card(self, tile, c, w, h, rot=(0, 0, 0), bend=0.0, anchor=(0.5, 0.0), n=4, tint=1.0, along=False):
        """A foliage card. Its picture stands up from c; along=True lays the stalk outwards from c and droops by `bend`."""
        self.cards.append((tile, c, w, h, rot, bend, anchor, n, tint, along))

    def leaves(self, name):
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new("UVMap")
        for tile, c, w, h, rot, bend, anchor, n, tint, along in self.cards:
            e = Euler((math.radians(rot[0]), math.radians(rot[1]), math.radians(rot[2])), "ZXY").to_matrix()
            u0, v0 = (tile % 4) / 4, 0.5 - (tile // 4) * 0.5
            rows = []
            for i in range(n + 1):
                t, row = i / n, []
                for s in ((0, 0.5, 1) if along else (0, 1)):
                    if along:       # u runs outwards, v across; a shallow V section
                        a = t * bend
                        x = h * (math.sin(a) / bend if abs(bend) > 1e-3 else t)
                        y = -h * ((1 - math.cos(a)) / bend if abs(bend) > 1e-3 else 0)
                        p = Vector((x, y + (0.09 * w if s != 0.5 else 0) * -1, (s - 0.5) * w))
                        q = (u0 + (0.004 + t * 0.992) / 4, v0 + (0.01 + s * 0.98) / 2)
                    else:
                        p = Vector(((s - anchor[0]) * w, (t - anchor[1]) * h, bend * t * t * h))
                        q = (u0 + (0.004 + s * 0.992) / 4, v0 + (0.004 + t * 0.992) / 2)
                    p = e @ p
                    row.append((bm.verts.new(G(p.x + c[0], p.y + c[1], p.z + c[2])), q))
                rows.append(row)
            for a, b in zip(rows, rows[1:]):
                for j in range(len(a) - 1):
                    f = bm.faces.new((a[j][0], a[j + 1][0], b[j + 1][0], b[j][0]))
                    for lp, z in zip(f.loops, (a[j], a[j + 1], b[j + 1], b[j])):
                        lp[uv].uv = z[1]
        return obj_from_bm(bm, name + "_leaf", [material("leaf", (1, 1, 1), 0, 0.6)])

    def grow(self, parts, mat, voxel, ratio=0.5, passes=6, rough=0.0, seed=0):
        """Melts tubes and balls into one smooth skin: parts = [("tube", pts, radii) | ("ball", c, r3)]."""
        k = Wild([self.mats[self.idx[mat]]])
        for p in parts:
            if p[0] == "tube":
                k.tube(p[1], p[2], mat, 14)
            else:
                k.blob(p[1], p[2], mat, 0, 0.0, 1, 3)
        ob = obj_from_bm(k.bm, "grow", [self.mats[self.idx[mat]]])
        m = ob.modifiers.new("r", "REMESH")
        m.mode, m.voxel_size = "VOXEL", voxel
        s = ob.modifiers.new("s", "SMOOTH")
        s.iterations, s.factor = passes, 0.6
        apply_mods(ob)
        if rough:
            for v in ob.data.vertices:
                q = v.co / rough
                v.co += v.normal * voxel * 1.3 * noise.noise(q + Vector((seed, 0, 0)))
        d = ob.modifiers.new("d", "DECIMATE")
        d.ratio = ratio
        apply_mods(ob)
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bpy.data.objects.remove(ob)
        bm.normal_update()
        for f in bm.faces:
            f.material_index = self.idx[mat]
            f.smooth = True
        me = bpy.data.meshes.new("tmp")
        bm.to_mesh(me)
        bm.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)

    def done(self, name, deg=50):
        out = [self.finish(name, deg)]
        if self.cards:
            out.append(self.leaves(name))
        return out


def spiral(c, r0, r1, turns, n, y=0.0, a0=0.0, s=1):
    return [(c[0] + s * math.cos(a0 + TAU * turns * i / n) * (r0 + (r1 - r0) * i / n), c[1] + math.sin(a0 + TAU * turns * i / n) * (r0 + (r1 - r0) * i / n), c[2] + y * i / n) for i in range(n + 1)]


# --- on several tracks ----------------------------------------------------------------

def rock(ms, v, mat="rock_d2"):
    k, r = Wild(ms), random.Random(v + 3)
    for q in range(3 if v < 3 else 1):
        s = 1.6 * (1 - q * 0.33)
        k.blob((r.uniform(-1.2, 1.2) * q, 0.25 * s, r.uniform(-1.2, 1.2) * q), (s * r.uniform(0.9, 1.3), s * r.uniform(0.7, 1.05), s * r.uniform(0.9, 1.2)), mat, v * 5 + q, 0.26, 1.5, 3, -0.5, 0, r.random() * 6, 0.16)
    return k.done(f"rock{v}", 32)


def stands(ms):
    """A grandstand with awnings, flags and a full house: 24 m wide, facing +z."""
    k, r = Wild(ms), random.Random(8)
    for q in range(8):
        y, z = 1.6 + q * 0.75, 3.4 - q * 1.15
        k.box((0, y - 0.45, z), (24, 0.9, 1.2), "cream", 0.03)
        k.box((0, y + 0.22, z - 0.18), (23.6, 0.10, 0.5), "wood_d6", 0.02)
        for i in range(34):
            if r.random() < 0.86:
                x = -11.4 + i * 0.69 + r.uniform(-0.1, 0.1)
                c = r.choice(["red", "blue", "orange", "cream", "verdigris", "lapis"])
                h = r.uniform(0.0, 0.28)
                k.lathe((x, y + 0.28 + h, z - 0.1), "y", [(0.0, 0.0), (0.21, 0.0), (0.25, 0.42), (0.10, 0.62), (0, 0.64)], c, 6)
                k.lathe((x, y + 0.96 + h, z - 0.1), "y", [(0, -0.13), (0.12, -0.05), (0.12, 0.06), (0, 0.14)], "skin1", 6)
                if r.random() < 0.3:
                    s = r.choice((-1, 1))
                    k.tube([(x + s * 0.2, y + 0.75 + h, z), (x + s * 0.34, y + 1.35 + h, z + 0.05)], 0.05, c, 5)
    k.box((0, 0.6, 4.05), (24.4, 2.2, 0.16), "blue", 0.03)
    for i in range(8):
        k.lathe((-10.5 + i * 3, 0.8, 4.12), "z", [(0, 0.06), (0.62, 0.05), (0.7, 0.0)], "brass", 20)
    k.box((0, 3.2, -6.3), (24.4, 8.4, 0.3), "cream", 0.05)
    for s in (-1, 1):
        k.poly([(4.1, -0.4), (4.1, 1.6), (-6.3, 7.4), (-6.3, -0.4)], 0.3, "cream", "x", (s * 12.1, 0, 0), 0.03)
    for i in range(7):
        x = -12 + i * 4
        k.tube([(x, 6, -6.2), (x, 11.0, -6.0)], 0.11, "brass", 8)
        k.tube([(x, 11.0, -6.0), (x, 10.2, 1.8)], 0.07, "brass", 6)
        if i < 6:
            for q in range(4):
                k.poly([(x + q * 1.0, -6.1), (x + q * 1.0 + 1.0, -6.1), (x + q * 1.0 + 1.0, 2.0), (x + q + 0.5, 2.5), (x + q * 1.0, 2.0)], 0.05, "red" if (q + i) % 2 else "cream", "y", (0, 10.62, 0.0), 0, (5.6, 0, 0))
        k.tube([(x, 11, -6), (x, 14.2, -6)], 0.05, "brass", 6)
        k.poly([(0, 0), (1.9, 0.5), (0, 1.0)], 0.03, ["red", "orange", "blue"][i % 3], "z", (x, 13.1, -6), 0)
    return k.done("stands", 40)


def omen(ms):
    """The portal between the planes: a broken stone ring with brass clamps, 24 m across inside."""
    k, r = Wild(ms), random.Random(2)
    n = 22
    for i in range(n):
        a = TAU * (i + 0.5) / n
        if 3.95 < a < 5.48:
            continue
        w = r.uniform(2.0, 2.7)
        k.box((math.cos(a) * 14.2, 10.5 + math.sin(a) * 14.2, r.uniform(-0.25, 0.25)), (w, 3.75, 2.6 + r.uniform(-0.3, 0.3)), "slab_d5", 0.22, (0, 0, math.degrees(a) + r.uniform(-3, 3)))
        for s in (-1, 1):
            k.box((math.cos(a) * 14.2, 10.5 + math.sin(a) * 14.2, s * 1.5), (0.5, 1.7, 0.14), "aether", 0.04, (0, 0, math.degrees(a)))
        if i % 3 == 0:
            k.lathe((math.cos(a + 0.14) * 14.2, 10.5 + math.sin(a + 0.14) * 14.2, 0), "y", [(1.75, -0.3), (1.95, 0), (1.75, 0.3)], "brass", 20, (0, 0, math.degrees(a + 0.14)))
    for s in (-1, 1):
        k.box((s * 11.8, 0.2, 0), (6.5, 3.4, 6.0), "slab_d5", 0.25)
        k.box((s * 11.8, 2.2, 0), (5.0, 0.9, 4.6), "slab_d5", 0.18)
    for q in range(7):
        a = r.uniform(0.2, 2.9)
        k.box((math.cos(a) * 18.5, 10.5 + math.sin(a) * 18, r.uniform(-2, 2)), (r.uniform(0.8, 1.8), r.uniform(0.7, 1.4), 1.2), "slab_d5", 0.15, (r.uniform(0, 90), r.uniform(0, 90), 20))
    return k.done("omen", 40)


def trophy(ms):
    """The Aetherspark on its plinth, 16 m tall."""
    k = Wild(ms)
    for q, (w, y, h) in enumerate(((9, 0, 1.2), (7.4, 1.2, 0.9), (5.8, 2.1, 0.9))):
        k.lathe((0, y, 0), "y", [(w / 2, -1 if q == 0 else 0), (w / 2, h - 0.12), (w / 2 - 0.12, h), (0, h)], "cream", 40)
        k.lathe((0, y + h * 0.6, 0), "y", [(w / 2, -0.12), (w / 2 + 0.08, 0), (w / 2, 0.12)], "brass", 40)
    k.lathe((0, 3.0, 0), "y", [(1.9, 0), (1.7, 0.4), (0.7, 1.0), (0.45, 2.4), (0.7, 3.0), (0.5, 3.4), (1.6, 4.8), (2.6, 6.8), (2.9, 8.6), (2.75, 8.6), (2.4, 6.9), (1.4, 5.1), (0, 4.6)], "gold", 48)
    for s in range(6):
        a = TAU * s / 6
        c, n = math.cos(a), math.sin(a)
        k.tube([(c * 0.6, 6.2, n * 0.6), (c * 2.4, 7.0, n * 2.4), (c * 3.8, 8.8, n * 3.8), (c * 3.4, 10.9, n * 3.4), (c * 2.2, 11.9, n * 2.2), (c * 2.0, 11.2, n * 2.0)], [0.16, 0.2, 0.2, 0.16, 0.1, 0.05], "gold", 10)
    k.blob((0, 11.6, 0), (1.25, 1.7, 1.25), "aether", 4, 0.0, 1, 2, facet=0.25)
    for t, r in ((0.35, 2.4), (-0.5, 2.8)):
        k.tube([(math.cos(a) * r, 11.6 + math.sin(a) * r * t, math.sin(a) * r) for a in (TAU * i / 48 for i in range(48))], 0.08, "gold", 8, True)
    return k.done("trophy", 40)


def banner(ms):
    k = Wild(ms)
    k.lathe((0, 0, 0), "y", [(0.4, -0.6), (0.35, 0.3), (0.14, 0.5), (0.09, 9.0), (0.16, 9.1), (0, 9.7)], "brass", 12)
    k.tube([(0, 8.7, 0), (0, 8.7, 1.7)], 0.05, "brass", 6)
    k.poly([(0.1, 8.65), (1.6, 8.65), (1.6, 3.6), (0.85, 2.7), (0.1, 3.6)], 0.04, "red", "x", (0, 0, 0), 0)
    for s in (-1, 1):
        k.lathe((s * 0.03, 6.6, 0.85), "x", [(0.42, 0), (0.5, s * 0.02), (0.58, 0)], "gold", 24)
        k.poly([(0.1, 3.9), (1.6, 3.9), (1.6, 3.6), (0.85, 2.7), (0.1, 3.6)], 0.02, "gold", "x", (s * 0.025, 0, 0), 0)
    return k.done("banner")


# --- the Inventors' Outskirts ----------------------------------------------------------

def curl_tree(ms, v):
    """A tree the aether has grown into curls: a leaning trunk whose limbs end in spirals."""
    k, r = Wild(ms), random.Random(v * 13 + 1)
    s0 = r.choice((-1, 1))
    H = (7.5, 9.5, 6.2)[v]
    trunk = [(0, -0.8, 0), (s0 * 0.15, 0.6, 0), (s0 * 0.7, H * 0.3, 0.1), (s0 * 0.5, H * 0.6, 0.2), (-s0 * 0.3, H * 0.85, 0)]
    limbs = []
    for q, (hy, s, rad) in enumerate(((0.85, -s0, 1.7), (0.62, s0, 1.35), (0.48, -s0, 1.0))):
        b = (s0 * 0.4 * (1 - q * 0.2), H * hy, 0.15)
        zz = r.uniform(-1.0, 1.0)
        c = (b[0] + s * (rad + 1.1), b[1] + rad * 0.9, zz)
        sp = [(c[0] - s * math.cos(a) * rr, c[1] + math.sin(a) * rr, c[2] + 0.25 * t) for t, a, rr in ((i / 26, -1.2 + 1.45 * TAU * i / 26, rad * (1 - 0.82 * i / 26)) for i in range(27))]
        path = [b] + sp
        limbs.append((path, c, rad))
        k.tube(path, [0.30 * (1 - 0.85 * i / 27) * (1 - q * 0.12) + 0.03 for i in range(28)], "palebark_d7", 9)
        for i in range(15):       # leaf clouds follow the outer turn of each curl
            p = path[2 + i]
            sc = rad * r.uniform(1.15, 1.7)
            for z in range(2):
                k.card(2, (p[0] + r.uniform(-0.35, 0.35), p[1] + 0.25 + r.uniform(-0.2, 0.5), p[2] + r.uniform(-0.7, 0.7)), sc, sc, (r.uniform(-60, 60), r.uniform(0, 360), r.uniform(0, 360)), 0, (0.5, 0.5), 1)
    k.tube(trunk, [0.75, 0.5, 0.36, 0.32, 0.28], "palebark_d7", 12)
    for q in range(5):
        a = TAU * q / 5 + r.random()
        k.tube([(0, 0.7, 0), (math.cos(a) * 0.6, 0.15, math.sin(a) * 0.6), (math.cos(a) * 1.3, -0.5, math.sin(a) * 1.3)], [0.25, 0.2, 0.08], "palebark_d7", 7)
    return k.done(f"curl_tree{v}")


def windmill(ms):
    k = Wild(ms)
    k.lathe((0, 0, 0), "y", [(4.6, -2), (4.5, 0.4), (4.2, 0.8), (3.5, 6), (2.7, 14), (2.9, 14.3), (2.9, 14.8), (2.5, 15)], "plaster_d2", 28)
    for y, rr in ((5.2, 3.75), (10, 3.25)):
        k.lathe((0, y, 0), "y", [(rr - 0.1, -0.22), (rr + 0.08, 0), (rr - 0.1, 0.22)], "copper", 28)
    for i in range(6):
        a = TAU * (i + 0.5) / 6
        for y, rr in ((3.4, 3.88), (8.2, 3.34), (12.2, 2.94)):
            k.box((math.cos(a) * rr, y, math.sin(a) * rr), (0.16, 1.5, 0.8), "copper", 0.05, (0, -math.degrees(a), 0))
            k.box((math.cos(a) * (rr + 0.05), y, math.sin(a) * (rr + 0.05)), (0.14, 1.15, 0.5), "lamp", 0.03, (0, -math.degrees(a), 0))
    k.lathe((0, 15, 0), "y", [(3.0, 0), (3.05, 0.3), (2.9, 1.4), (2.2, 2.9), (1.0, 4.0), (0.35, 4.5), (0.12, 5.4), (0, 6.6)], "verdigris", 24)
    for i in range(12):
        a = TAU * i / 12
        k.tube([(math.cos(a) * rr * 1.01, 15 + y, math.sin(a) * rr * 1.01) for rr, y in ((3.05, 0.3), (2.9, 1.4), (2.2, 2.9), (1.0, 4.0), (0.35, 4.5))], 0.07, "brass", 5)
    k.lathe((0, 15.6, 0), "z", [(0.5, 0), (0.55, 3.2), (0.3, 3.5), (0.3, 4.0)], "copper", 16)
    k.box((4.3, 1.2, 0), (0.5, 3.2, 2.0), "wood_d6", 0.05)
    out = k.done("windmill")
    # the rotor: eight filigree sails, turning about z
    k = Wild(ms)
    k.lathe((0, 0, 0), "z", [(0, 0.6), (0.4, 0.5), (0.7, 0.15), (0.7, -0.2), (0, -0.3)], "brass", 20)
    for i in range(8):
        a = math.degrees(TAU * i / 8)
        k.poly([(0.6, -0.10), (9.4, -0.16), (10.2, 0.4), (9.6, 1.6), (6, 1.9), (2.4, 1.0)], 0.05, "cream" if i % 2 else "orange", "z", (0, 0, 0), 0, (0, 0, a))
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        k.tube([(0, 0, 0.05), (c * 10.2, s * 10.2, 0.05)], 0.09, "brass", 6)
        pts = [(9.4, 1.6), (6, 1.9), (2.4, 1.0), (0.6, 0)]
        k.tube([(x * c - y * s, x * s + y * c, 0.04) for x, y in pts], 0.05, "brass", 5)
        k.tube([(x * c - y * s, x * s + y * c, 0.06) for x, y, _ in spiral((8.1, 0.85, 0), 0.62, 0.1, 1.6, 20)], 0.035, "copper", 4)
    for rr in (3.5, 7.0):
        k.tube([(math.cos(t) * rr, math.sin(t) * rr, 0.08) for t in (TAU * i / 48 for i in range(48))], 0.05, "copper", 5, True)
    return out + k.done("rotor")


def dome_house(ms, v):
    """A workshop with a copper dome, round windows and a lean-to."""
    k = Wild(ms)
    w = (8, 11)[v]
    k.lathe((0, 0, 0), "y", [(w / 2 + 0.3, -2), (w / 2 + 0.3, 0.7), (w / 2, 0.9), (w / 2, 5.0), (w / 2 + 0.5, 5.2), (w / 2 + 0.5, 5.6), (w / 2, 5.7)], "plaster_d2", 32)
    prof = [(w * 0.5 * math.cos(t) + 0.02, 5.6 + w * 0.46 * math.sin(t)) for t in (math.pi / 2 * i / 10 for i in range(10))] + [(0.5, 5.6 + w * 0.47), (0.4, 6.4 + w * 0.47), (0.7, 6.5 + w * 0.47), (0.1, 7.4 + w * 0.47), (0, 8.6 + w * 0.47)]
    k.lathe((0, 0, 0), "y", prof, "copper" if v == 0 else "verdigris", 32)
    for i in range(10):
        a = TAU * i / 10
        k.tube([(math.cos(a) * q * 1.01, y, math.sin(a) * q * 1.01) for q, y in prof[:10]], 0.08, "brass", 5)
        b = a + TAU / 20
        cx, cz = math.cos(b) * w / 2, math.sin(b) * w / 2
        if i == 2:
            k.box((cx, 1.7, cz), (0.4, 3.2, 1.9), "wood_d6", 0.06, (0, -math.degrees(b), 0))
            k.lathe((cx * 1.03, 3.3, cz * 1.03), "y", [(0.0, 0.5), (1.3, 0), (1.2, 0)], "copper", 14)
        else:
            k.lathe((cx, 3.0, cz), "x", [(0, 0.12), (0.66, 0.10), (0.66, 0.2), (0.86, 0.16), (0.9, -0.1)], "copper", 18, (0, -math.degrees(b), 0))
            k.lathe((cx, 3.0, cz), "x", [(0, 0.14), (0.62, 0.14)], "lamp", 14, (0, -math.degrees(b), 0))
    k.box((w * 0.62, 1.5, -w * 0.3), (4.2, 3.4, 5), "plaster_d2", 0.1)
    k.poly([(-0.4, 0), (4.9, 1.4), (4.9, 1.6), (-0.4, 0.25)], 5.6, "copper", "z", (w * 0.62 + 2.4, 3.1, -w * 0.3), 0.03, (0, 180, 0))
    k.tube([(w * 0.7, 3.4, -w * 0.45), (w * 0.7, 7.4, -w * 0.45), (w * 0.62, 7.9, -w * 0.45)], 0.28, "copper", 12)
    k.lathe((-w * 0.62, 0, w * 0.2), "y", [(1.2, -1), (1.2, 2.6), (0.9, 3.2), (0, 3.4)], "copper", 20)
    k.lathe((-w * 0.62, 1.5, w * 0.2), "y", [(1.2, -0.3), (1.24, 0), (1.2, 0.3)], "aether", 20)
    return k.done(f"dome{v}")


def pipeline(ms):
    """Sixteen metres of aether main on a trestle, running along z."""
    k = Wild(ms)
    k.lathe((0, 9, 0), "z", [(1.1, -8.05), (1.1, 8.05)], "copper", 20)
    k.lathe((0, 9, 0), "z", [(1.12, -1.3), (1.2, -1.2), (1.2, 1.2), (1.12, 1.3)], "aether", 20)
    for z in (-1.4, 1.4, -8, 8):
        k.lathe((0, 9, z), "z", [(1.1, -0.2), (1.38, -0.14), (1.38, 0.14), (1.1, 0.2)], "brass", 20)
    for s in (-1, 1):
        k.tube([(s * 2.6, -4, -4.6), (s * 0.95, 8.4, -4.6)], 0.24, "iron", 8)
        k.box((s * 2.4, -0.3, -4.6), (1.4, 1.6, 1.4), "plaster_d2", 0.1)
    for y0, y1 in ((0.5, 4.2), (4.2, 7.8)):
        a, b = 2.0 - y0 * 0.13, 2.0 - y1 * 0.13
        k.tube([(-a, y0, -4.6), (b, y1, -4.6)], 0.10, "brass", 6)
        k.tube([(a, y0, -4.6), (-b, y1, -4.6)], 0.10, "brass", 6)
    k.box((0, 7.9, -4.6), (3.0, 0.4, 1.0), "brass", 0.05)
    return k.done("pipeline")


def harvester(ms):
    """A farming automaton gone wrong: four legs, a grain drum and two scythe arms. Walks along +z."""
    k = Wild(ms)
    k.lathe((0, 4.2, 0), "z", [(0, -2.6), (1.1, -2.5), (1.8, -1.8), (1.95, 0), (1.8, 1.6), (1.2, 2.4), (0, 2.6)], "copper", 28)
    for z in (-1.7, -0.6, 0.6, 1.6):
        k.lathe((0, 4.2, z), "z", [(1.86, -0.12), (2.06, 0), (1.86, 0.12)], "brass", 28)
    k.lathe((0, 5.0, 2.5), "z", [(0, 0.9), (0.6, 0.7), (0.85, 0.2), (0.8, -0.4)], "brass", 20)
    for s in (-1, 1):
        k.lathe((s * 0.38, 5.15, 3.15), "z", [(0, 0.12), (0.24, 0.08), (0.26, -0.1)], "lamp", 14)
        for z in (-1.5, 1.4):
            k.lathe((s * 1.75, 4.2, z), "x", [(0, -0.4), (0.6, -0.35), (0.6, 0.35), (0, 0.4)], "iron", 16)
            k.tube([(s * 1.9, 4.2, z), (s * 3.4, 5.1, z * 1.5), (s * 3.9, 0.2, z * 1.9)], [0.28, 0.24, 0.15], "copper", 10)
            k.lathe((s * 3.4, 5.1, z * 1.5), "z", [(0, -0.4), (0.42, -0.3), (0.42, 0.3), (0, 0.4)], "brass", 14)
            k.lathe((s * 3.9, 0.1, z * 1.9), "y", [(0.6, -0.1), (0.5, 0.15), (0.15, 0.5)], "iron", 12)
        k.tube([(s * 1.4, 4.6, 2.0), (s * 2.6, 4.2, 3.6), (s * 1.9, 2.2, 4.9)], [0.22, 0.2, 0.14], "iron", 10)
        k.poly([(0, 0), (1.3, 0.35), (2.5, 1.3), (2.9, 2.5), (2.2, 1.6), (1.1, 0.9), (0, 0.4)], 0.07, "brass", "y", (s * 1.9, 2.0, 4.7), 0.02, (0, 0 if s < 0 else 180, 0 if s < 0 else 180))
    k.tube([(0, 6.0, -1.0), (0, 7.8, -1.2), (0, 8.4, -1.5)], [0.35, 0.3, 0.42], "iron", 14)
    k.lathe((0, 4.2, -2.62), "z", [(0, 0), (0.7, 0.0)], "aether", 20)
    return k.done("harvester")


def hay(ms):
    k, r = Wild(ms), random.Random(3)
    for q in range(3):
        k.lathe((q * 2.3 - 2, 0.85, r.uniform(-0.5, 0.5)), "z", [(0, -0.8), (0.95, -0.8), (1.0, 0), (0.95, 0.8), (0, 0.8)], "straw", 18, (0, r.uniform(-20, 20), 0))
    return k.done("hay")


def fence(ms):
    k = Wild(ms)
    for z in (-3, 0, 3):
        k.box((0, 0.35, z), (0.2, 2.0, 0.2), "wood_d6", 0.03)
        k.lathe((0, 1.36, z), "y", [(0.13, 0), (0.15, 0.06), (0, 0.2)], "copper", 8)
    for y in (0.55, 1.0):
        k.box((0.08, y, 0), (0.07, 0.16, 6.2), "wood_d6", 0.02)
    return k.done("fence")


# --- Amonkhet --------------------------------------------------------------------------

def palm(ms, v):
    k, r = Wild(ms), random.Random(v * 7 + 5)
    H, lean = (8.5, 11, 6.5)[v], (1.6, 2.8, 0.7)[v]
    pts = [(lean * (i / 10) ** 1.7, -0.6 + (H + 0.6) * i / 10, 0) for i in range(11)]
    k.tube(pts, [0.42 - 0.20 * (i / 10) ** 0.6 for i in range(11)], "palmbark_d7", 10)
    for i in range(1, 22):
        t = i / 22
        x, y = lean * t ** 1.7, -0.6 + (H + 0.6) * t
        q = 0.42 - 0.20 * t ** 0.6
        k.lathe((x, y, 0), "y", [(q, -0.12), (q + 0.055, 0.03), (q - 0.01, 0.10)], "palmbark_d7", 9)
    top = (lean, H, 0)
    for i in range(6):
        a = TAU * i / 6
        k.blob((lean + math.cos(a) * 0.35, H - 0.35, math.sin(a) * 0.35), (0.19, 0.22, 0.19), "bark_d7", i, 0.05, 1, 1)
    for ring, (n, up, bend, ln) in enumerate(((8, 62, 1.5, 3.7), (10, 32, 1.35, 4.4), (9, 2, 1.0, 4.2))):
        for i in range(n):
            a = 360 * (i + ring * 0.4) / n + r.uniform(-9, 9)
            k.card(0, top, 1.75, ln * r.uniform(0.88, 1.12), (r.uniform(-14, 14), a, up + r.uniform(-9, 9)), bend, n=6, along=True)
    return k.done(f"palm{v}")


def reeds(ms):
    k, r = Wild(ms), random.Random(4)
    k.box((0, -0.5, 0), (0.1, 0.1, 0.1), "moss", 0)
    for q in range(9):
        k.card(5, (r.uniform(-1.6, 1.6), -0.25, r.uniform(-1.6, 1.6)), 2.1, r.uniform(2.3, 3.3), (0, r.uniform(0, 360), r.uniform(-6, 6)), 0.05, n=2)
    return k.done("reeds")


def obelisk(ms):
    k = Wild(ms)
    k.box((0, 0.3, 0), (4.2, 1.8, 4.2), "slab_d5", 0.12)
    k.box((0, 1.6, 0), (3.2, 0.9, 3.2), "slab_d5", 0.1)
    k.box((0, 8.4, 0), (2.1, 12.8, 2.1), "sandsm_d2", 0.07, taper=0.68)
    k.box((0, 15.5, 0), (1.44, 1.5, 1.44), "gold", 0.03, taper=0.03)
    glyph(k, 0, 2.6, 14.2, lambda y: 1.05 - (y - 2.0) / 12.8 * 0.336, 4)
    return k.done("obelisk")


def glyph(k, x0, y0, y1, half, sides, seed=1, w=0.5, mat="lapis"):
    """Columns of made-up signs cut into the faces: bars, discs, eyes and steps."""
    r = random.Random(seed)
    for f in range(sides):
        a = TAU * f / sides
        c, s = math.cos(a), math.sin(a)
        y = y0
        while y < y1:
            h, d = r.uniform(0.35, 0.7), half(y) + 0.015
            kind, m = r.randrange(4), "gold" if r.random() < 0.3 else mat
            ry = -math.degrees(a)
            if kind == 0:
                k.box((x0 + c * d, y, s * d), (0.05, 0.09, w), m, 0, (0, ry, 0))
                k.box((x0 + c * d, y + 0.2, s * d), (0.05, 0.09, w * 0.6), m, 0, (0, ry, 0))
            elif kind == 1:
                k.lathe((x0 + c * d, y + 0.1, s * d), "x", [(w * 0.2, 0.02), (w * 0.38, 0.03), (w * 0.4, 0)], m, 10, (0, ry, 0))
            elif kind == 2:
                k.box((x0 + c * d, y + 0.1, s * d), (0.05, 0.34, 0.09), m, 0, (0, ry, 0))
                k.box((x0 + c * d, y + 0.22, s * d), (0.05, 0.08, w * 0.7), m, 0, (0, ry, 0))
            else:
                for q in range(3):
                    k.box((x0 + c * d - s * (q - 1) * w * 0.28, y + q * 0.1, s * d + c * (q - 1) * w * 0.28), (0.05, 0.16, w * 0.22), m, 0, (0, ry, 0))
            y += h + 0.25


def column(ms, v):
    """0 whole, with a papyrus capital; 1 broken off; 2 fallen."""
    k, r = Wild(ms), random.Random(v)
    if v < 2:
        k.box((0, 0.2, 0), (3.0, 1.6, 3.0), "slab_d5", 0.1)
        h = 9.4 if v == 0 else 5.2
        k.lathe((0, 1.0, 0), "y", [(1.2, 0), (1.25, 0.25), (1.0, 0.45), (0.92, 0.6), (0.98, 2), (0.86, h - 1)] + ([(0.8, h - 0.6)] if v == 0 else [(0.7, h - 0.7), (0.3, h - 0.9), (0, h - 0.8)]), "sandsm_d2", 20)
        for y in (2.2, 2.6, 7.6, 8.0):
            if y < h - 1:
                k.lathe((0, 1 + y, 0), "y", [(0.93, -0.12), (1.0, 0), (0.93, 0.12)], "lapis" if y in (2.2, 8.0) else "gold", 20)
        if v == 0:
            k.lathe((0, 9.8, 0), "y", [(0.82, 0), (0.95, 0.3), (1.0, 0.8), (1.3, 1.5), (1.85, 2.0), (1.8, 2.15), (0, 2.15)], "sandsm_d2", 24)
            for i in range(12):
                a = TAU * i / 12
                k.tube([(math.cos(a) * 0.98, 10.2, math.sin(a) * 0.98), (math.cos(a) * 1.34, 11.3, math.sin(a) * 1.34), (math.cos(a) * 1.84, 11.82, math.sin(a) * 1.84)], 0.07, "lapis" if i % 2 else "gold", 5)
            k.box((0, 12.35, 0), (2.3, 0.8, 2.3), "slab_d5", 0.08)
        glyph(k, 0, 4.2, 6.6 if v == 0 else 4.8, lambda y: 0.92, 6, v, 0.4)
    else:
        for q, (x, l, a) in enumerate(((-2.6, 3.0, 8), (0.8, 2.6, -12), (3.8, 1.8, 25))):
            k.lathe((x, 0.55, r.uniform(-0.6, 0.6)), "x", [(0, -l / 2), (0.92, -l / 2), (0.95, 0), (0.9, l / 2), (0, l / 2)], "sandsm_d2", 20, (0, a, 0))
        k.blob((5.6, 0, 0.6), (0.7, 0.5, 0.6), "sandsm_d2", 3, 0.2, 1.5, 2, facet=0.2)
    return k.done(f"column{v}")


def figure(k, mat, broken=False):
    """A seated guardian with a jackal-like mask, hands on its knees; about 14 m tall."""
    def ball(c, r3):
        return ("ball", c, r3)
    parts = [ball((0, 6.0, -0.4), (1.9, 2.3, 1.2)), ball((0, 7.9, -0.3), (2.3, 1.1, 1.1)), ball((0, 4.2, -0.2), (1.8, 1.0, 1.4)), ("tube", [(0, 8.2, -0.3), (0, 9.7, -0.2)], [0.85, 0.75])]
    for s in (-1, 1):
        parts += [("tube", [(s * 0.95, 4.1, 0.0), (s * 1.0, 4.2, 2.0), (s * 1.0, 4.1, 3.4)], [0.95, 0.9, 0.75]), ("tube", [(s * 1.0, 4.0, 3.4), (s * 1.0, 2.4, 3.4), (s * 1.0, 0.8, 3.3)], [0.74, 0.7, 0.55]),
                  ("tube", [(s * 1.0, 0.7, 3.2), (s * 1.0, 0.6, 4.6)], [0.55, 0.45])]
        if not (broken and s > 0):
            parts += [ball((s * 2.2, 7.9, -0.3), (0.85, 0.85, 0.85)), ("tube", [(s * 2.3, 7.8, -0.3), (s * 2.35, 5.9, 0.1), (s * 1.6, 4.9, 1.8), (s * 1.1, 4.95, 2.9)], [0.7, 0.6, 0.5, 0.42])]
    if not broken:
        parts += [ball((0, 10.5, -0.1), (1.05, 1.15, 1.15)), ("tube", [(0, 10.5, 0.3), (0, 10.2, 1.7), (0, 10.05, 2.3)], [0.8, 0.5, 0.36])]
        for s in (-1, 1):
            parts.append(("tube", [(s * 0.55, 11.2, -0.2), (s * 0.75, 12.6, -0.3), (s * 0.78, 13.6, -0.3)], [0.45, 0.34, 0.10]))
    k.grow(parts, mat, 0.16, 0.16, 5)
    k.box((0, 2.0, -0.9), (5.2, 4.6, 4.2), "slab_d5", 0.12)
    k.box((0, 6.0, -2.7), (5.2, 6.4, 1.0), "slab_d5", 0.12)
    k.box((0, -0.3, 1.2), (6.6, 1.6, 9.6), "slab_d5", 0.15)
    if not broken:
        k.lathe((0, 9.0, -0.25), "y", [(1.75, -0.95), (2.0, -0.7), (1.4, 0.2), (1.1, 0.4)], "gold", 28)
        k.lathe((0, 8.75, -0.25), "y", [(1.86, -0.3), (1.95, -0.15), (1.76, 0.1)], "lapis", 28)
        for s in (-1, 1):
            k.blob((s * 0.55, 10.7, 1.0), (0.16, 0.12, 0.2), "lapis", 0, 0, 1, 2)
            k.lathe((s * 2.33, 6.5, 0.0), "y", [(0.66, -0.25), (0.74, 0), (0.66, 0.25)], "gold", 16)


def statue(ms):
    k = Wild(ms)
    figure(k, "sandsm_d2")
    return k.done("statue", 60)


def broken_statue(ms):
    k = Wild(ms)
    figure(k, "sandsm_d2", True)
    # the head lies half buried beside it
    k.grow([("ball", (5.4, 0.7, 2.6), (1.15, 1.2, 1.25)), ("tube", [(5.5, 0.8, 3.0), (6.2, 0.55, 4.3), (6.5, 0.45, 4.9)], [0.85, 0.52, 0.36]), ("tube", [(5.0, 1.5, 2.2), (4.4, 2.7, 1.8), (4.1, 3.4, 1.6)], [0.45, 0.32, 0.1])], "sandsm_d2", 0.15, 0.2, 5)
    return k.done("broken_statue", 60)


def pyramid(ms):
    """120 m across, stepped courses with a smooth gilded cap."""
    k = Wild(ms)
    n = 26
    for i in range(n):
        w = 122 * (1 - i / 30)
        k.box((0, i * 2.75, 0), (w, 2.85, w), "sand_d8", 0)
    k.box((0, n * 2.75 + 6.6, 0), (17.5, 16, 17.5), "gold", 0.2, taper=0.02)
    k.box((0, 6, 61), (15, 15, 6), "slab_d5", 0.3)
    k.box((0, 5, 64.1), (6, 10, 0.4), "dark", 0)
    return k.done("pyramid", 20)


def gate(ms, half, ruined):
    """A temple gate over the road: battered pylons and a lintel with a winged disc."""
    k, r = Wild(ms), random.Random(6)
    for s in (-1, 1):
        x = s * (half + 3.0)
        h = 15.5 if not (ruined and s > 0) else 11.5
        k.box((x, h / 2 - 1, 0), (6.0, h + 2, 5.4), "sand_d8", 0.2, taper=0.80)
        if not (ruined and s > 0):
            k.box((x, h + 0.35, 0), (5.7, 0.9, 5.2), "slab_d5", 0.15)
            k.box((x, h - 0.5, 0), (5.2, 0.35, 4.7), "gold" if not ruined else "slab_d5", 0.05)
        else:
            for q in range(6):
                k.box((x + r.uniform(-1.5, 1.5), h + 0.2 + r.uniform(-0.2, 0.7), r.uniform(-1.3, 1.3)), (1.5, 1.2, 1.4), "slab_d5", 0.12, (r.uniform(-14, 14), r.uniform(0, 90), 0))
                k.box((x + r.uniform(1.5, 6), 0.1, r.uniform(-4, 4)), (1.5, 1.2, 1.7), "slab_d5", 0.12, (r.uniform(-20, 20), r.uniform(0, 90), 0))
        for f in (-1, 1):
            for q in range(2):
                glyph_wall(k, x + (q - 0.5) * 2.0, 2.4, h - 2.2, f, 2.62, h, s * 10 + q + f, "lapis" if not ruined else "redrock_d2")
    y = 10.4
    if not ruined:
        k.box((0, y + 1.1, 0), (half * 2 + 1.6, 2.5, 3.8), "slab_d5", 0.12)
        k.box((0, y + 2.7, 0), (half * 2 + 1.0, 0.8, 4.5), "slab_d5", 0.15)
        for f in (-1, 1):
            k.lathe((0, y + 1.1, f * 1.95), "z", [(0, f * 0.35), (0.8, f * 0.25), (1.0, 0)], "gold", 32)
            for s in (-1, 1):
                for q in range(4):
                    k.poly([(1.0, 0.75 - q * 0.42), (6.4 - q * 0.9, 0.95 - q * 0.5), (6.0 - q * 0.9, 0.62 - q * 0.5), (1.0, 0.40 - q * 0.42)], 0.16, "lapis" if q % 2 else "gold", "z", (0, y + 0.95, f * 1.95), 0.02, (0, 0 if s > 0 else 180, 0))
    else:
        k.box((-half * 0.52, y + 1.0, 0), (half * 1.25, 2.3, 3.4), "slab_d5", 0.2, (0, 0, -2))
    return k.done("gate" if not ruined else "ruin_gate", 30)


def glyph_wall(k, x, y0, y1, f, z0, h, seed, mat):
    r = random.Random(seed)
    y = y0
    while y < y1:
        z = f * (2.70 * (1 - 0.2 * (y + 2) / (h + 2)) + 0.02)
        kind = r.randrange(3)
        if kind == 0:
            for q in range(3):
                k.box((x, y + q * 0.24, z), (0.9 - q * 0.2, 0.11, 0.08), mat, 0)
        elif kind == 1:
            k.lathe((x, y + 0.25, z), "z", [(0.2, f * 0.04), (0.38, f * 0.05), (0.42, 0)], mat, 12)
        else:
            k.box((x, y + 0.25, z), (0.13, 0.8, 0.08), mat, 0)
            k.box((x, y + 0.45, z), (0.7, 0.13, 0.08), mat, 0)
        y += r.uniform(1.0, 1.4)


def ruin_wall(ms, v):
    k, r = Wild(ms), random.Random(v + 20)
    w = (10, 7)[v]
    for row in range(6):
        x = -w / 2 + (0.6 if row % 2 else 0)
        while x < w / 2:
            top = 5.2 * (0.45 + 0.55 * noise.noise(Vector((x * 0.35 + v * 9, 0.3, 0)))) + 1.6
            if row * 0.95 < top:
                k.box((x + 0.75, -0.2 + row * 0.95, r.uniform(-0.06, 0.06)), (1.46, 0.92, 1.25), "slab_d5", 0.09, (0, r.uniform(-1.5, 1.5), 0))
            x += 1.5
    for q in range(7):
        k.box((r.uniform(-w / 2, w / 2), 0.0, r.choice((-1, 1)) * r.uniform(1.4, 3.4)), (r.uniform(0.8, 1.5), 0.85, 1.0), "slab_d5", 0.09, (r.uniform(-25, 25), r.uniform(0, 90), 0))
    return k.done(f"ruin_wall{v}", 30)


def mesa(ms):
    k = Wild(ms)
    prof, r = [(100, -14), (92, 0), (80, 9), (70, 17)], random.Random(5)
    y, rad = 17, 62
    for q in range(6):
        prof += [(rad, y + 0.5), (rad * 0.985, y + 9)]
        y += 10.5
        rad *= r.uniform(0.93, 0.985)
    prof += [(rad * 0.95, y), (rad * 0.6, y + 2.2), (rad * 0.2, y + 2.6)]
    k.heap(prof, "redrock_d2", 3, 84, 0.24, 1.7, sq=0.72)
    k.heap([(26, -10), (20, 6), (12, 16), (11, 44), (9, 47), (3, 49)], "redrock_d2", 8, 36, 0.22, 1.4, (96, 0, 18))
    return k.done("mesa", 34)


def tomb(ms):
    """A rock-cut tomb front, 40 m wide, facing +z."""
    k = Wild(ms)
    k.blob((0, 4, -24), (44, 30, 24), "redrock_d2", 6, 0.24, 1.6, 4, -10, 5.0)
    k.box((0, 9, -3), (30, 22, 6), "sand_d8", 0.3, taper=0.94)
    k.box((0, 20.6, -2.6), (31, 1.6, 7), "slab_d5", 0.2)
    for i in range(6):
        x = -11.5 + i * 4.6
        k.lathe((x, 0, 2.0), "y", [(1.3, -1), (1.3, 0.8), (1.0, 1.1), (0.92, 14), (1.5, 15.6), (1.5, 16.4), (0, 16.4)], "sandsm_d2", 20)
        for y in (3, 12.8):
            k.lathe((x, y, 2.0), "y", [(0.98, -0.2), (1.08, 0), (0.98, 0.2)], "lapis", 20)
    k.box((0, 17.4, 1.6), (28, 2.0, 4.2), "slab_d5", 0.15)
    k.box((0, 6, 0.1), (5.5, 13, 0.5), "dark", 0)
    for f in range(4):
        k.box((0, -0.4, 5 + f * 1.4), (30 - f * 2, 1.6 - f * 0.4, 1.6), "slab_d5", 0.08)
    k.lathe((0, 17.4, 3.8), "z", [(0, 0.3), (1.1, 0.2), (1.3, 0)], "gold", 28)
    return k.done("tomb", 34)


def beetle(ms):
    """A scarab, nose to -z, one unit long."""
    k = Wild(ms)
    k.blob((0, 0.24, 0.10), (0.27, 0.20, 0.36), "shell", 0, 0, 1, 3, -0.06)
    k.blob((0, 0.22, -0.27), (0.21, 0.14, 0.15), "gold", 0, 0, 1, 2, -0.05)
    k.box((0, 0.44, 0.12), (0.012, 0.02, 0.6), "dark", 0)
    for s in (-1, 1):
        k.tube([(s * 0.08, 0.2, -0.38), (s * 0.12, 0.24, -0.52)], [0.03, 0.01], "shell", 5)
        for z, d in ((-0.2, -0.16), (0.05, 0.02), (0.26, 0.2)):
            k.tube([(s * 0.2, 0.2, z), (s * 0.40, 0.28, z + d * 0.6), (s * 0.48, 0.0, z + d)], [0.035, 0.03, 0.012], "shell", 5)
    return k.done("beetle")


def boat(ms):
    """A river barge with a striped sail."""
    k = Wild(ms)
    rows = [(-7.5, 0.2, 2.6), (-6, 1.0, 1.4), (-3, 1.7, 0.75), (0, 1.9, 0.6), (3, 1.7, 0.75), (6, 1.0, 1.5), (7.8, 0.2, 3.2)]
    bm = bmesh.new()
    rr = []
    for z, w, h in rows:
        rr.append([bm.verts.new(G(x * w, y, z)) for x, y in ((-1, h), (-0.85, h - 0.9), (-0.4, h - 1.5 if abs(z) < 7 else h - 0.6), (0.4, h - 1.5 if abs(z) < 7 else h - 0.6), (0.85, h - 0.9), (1, h), (0.86, h - 0.02), (0.6, h - 0.55), (-0.6, h - 0.55), (-0.86, h - 0.02))])
    for a, b in zip(rr, rr[1:]):
        for i in range(10):
            bm.faces.new((a[i], a[(i + 1) % 10], b[(i + 1) % 10], b[i]))
    bm.faces.new(rr[0])
    bm.faces.new(rr[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    k._add(bm, "wood_d6")
    k.tube([(0, 0, -0.6), (0, 9.5, -0.6)], [0.16, 0.08], "wood_d6", 8)
    for q in range(6):
        k.box((-2.6 + q * 1.04, 5.6, -0.95 - 0.10 * (2.5 - abs(q - 2.5))), (1.05, 5.4, 0.05), "red" if q % 2 else "cream", 0)
    for y in (2.9, 8.3):
        k.tube([(-3.3, y, -0.75), (3.3, y, -0.75)], 0.08, "wood_d6", 6)
    k.box((0, 1.5, 3.2), (2.2, 1.6, 2.6), "cream", 0.05)
    k.lathe((0, 3.4, 7.9), "z", [(0, 0.1), (0.4, 0.06), (0.4, -0.06), (0, -0.1)], "gold", 16)
    return k.done("boat", 30)


# --- Muraganda -------------------------------------------------------------------------

def giant_tree(ms, v):
    """Fifty metres and more: flared roots, a mossy trunk and layered crowns hung with vines."""
    k, r = Wild(ms), random.Random(v * 11 + 2)
    H, R = (46, 58, 38)[v], (2.6, 3.4, 2.0)[v]
    lean = r.uniform(-2, 2)
    pts = [(0, -5, 0), (0, 2, 0), (lean * 0.3, H * 0.3, 0.8), (lean * 0.7, H * 0.62, -0.5), (lean, H * 0.92, 0)]
    parts = [("tube", pts, [R * 1.3, R, R * 0.8, R * 0.62, R * 0.3])]
    for q in range(7):
        a = TAU * q / 7 + r.uniform(-0.3, 0.3)
        c, s, l = math.cos(a), math.sin(a), R * r.uniform(2.2, 3.4)
        parts.append(("tube", [(c * R * 0.5, 7, s * R * 0.5), (c * R * 1.15, 2.2, s * R * 1.15), (c * l, -3.0, s * l)], [R * 0.25, R * 0.38, R * 0.22]))
    crowns = []
    for q in range((6, 7, 5)[v]):
        a, f = TAU * q * 0.38 + r.random(), 0.46 + 0.50 * q / 7
        l = R * r.uniform(3.4, 5.2) * (1.25 - f * 0.5)
        b = (lean * f, H * f, 0)
        e = (b[0] + math.cos(a) * l, b[1] + l * 0.42, b[2] + math.sin(a) * l)
        parts.append(("tube", [b, ((b[0] + e[0]) / 2, b[1] + l * 0.12, (b[2] + e[2]) / 2), e], [R * 0.36, R * 0.26, R * 0.12]))
        crowns.append((e, l * 0.95))
    crowns.append(((lean, H, 0), R * 3.6))
    k.grow(parts, "bark_d7", 0.42 if v != 1 else 0.5, 0.22, 3, 1.6, v)
    for c, l in crowns:
        for q in range(13):
            a, d = r.random() * TAU, l * math.sqrt(r.random())
            sc = l * r.uniform(0.62, 0.95)
            k.card(3, (c[0] + math.cos(a) * d, c[1] + l * 0.32 * (1 - (d / l) ** 2) + r.uniform(-0.6, 0.6), c[2] + math.sin(a) * d), sc, sc, (r.uniform(-75, -20), r.uniform(0, 360), r.uniform(0, 360)), 0, (0.5, 0.5), 1)
        for q in range(2):
            a = r.random() * TAU
            k.card(6, (c[0] + math.cos(a) * l * 0.6, c[1] - l * 0.72, c[2] + math.sin(a) * l * 0.6), l * 0.55, l * 0.9, (0, r.uniform(0, 360), 0), 0, n=1)
    for q in range(5):
        a, y = r.random() * TAU, r.uniform(5, H * 0.4)
        k.lathe((math.cos(a) * R * 0.95, y, math.sin(a) * R * 0.95), "y", [(0, 0.35), (R * 0.42, 0.18), (R * 0.5, 0), (R * 0.3, -0.12)], "mush", 14)
    return k.done(f"giant_tree{v}", 70)


def fern(ms, v):
    k, r = Wild(ms), random.Random(v + 40)
    k.box((0, -0.4, 0), (0.1, 0.1, 0.1), "moss", 0)
    for ring, (n, up, bend, ln) in enumerate(((7, 64, 1.5, 2.4), (9, 36, 1.3, 2.9))):
        for i in range(n):
            k.card(1, (0, 0.05, 0), 1.7, ln * r.uniform(0.85, 1.15) * (1 + v * 0.35), (r.uniform(-12, 12), 360 * (i + ring * 0.5) / n + r.uniform(-10, 10), up + r.uniform(-8, 8)), bend, n=5, along=True)
    return k.done(f"fern{v}")


def bush(ms):
    k, r = Wild(ms), random.Random(9)
    k.box((0, -0.4, 0), (0.1, 0.1, 0.1), "moss", 0)
    for q in range(16):
        a, d = r.random() * TAU, 1.5 * math.sqrt(r.random())
        k.card(3 if q % 3 else 2, (math.cos(a) * d, 0.7 + (1.3 - d * 0.6) * r.random(), math.sin(a) * d), 2.2, 2.2, (r.uniform(-60, 30), r.uniform(0, 360), r.uniform(0, 360)), 0, (0.5, 0.5), 1)
    return k.done("bush")


def grass(ms, v):
    k, r = Wild(ms), random.Random(v + 60)
    k.box((0, -0.4, 0), (0.05, 0.05, 0.05), "moss", 0)
    for q in range(5):
        k.card(4 if v == 0 or q % 2 else 7, (r.uniform(-0.6, 0.6), -0.08, r.uniform(-0.6, 0.6)), 1.5, r.uniform(0.7, 1.1), (r.uniform(-10, 10), q * 72 + r.uniform(-20, 20), 0), 0.15, n=2)
    return k.done(f"grass{v}")


def geyser(ms):
    k, r = Wild(ms), random.Random(3)
    k.heap([(9, -3), (7.5, 0.2), (5.2, 1.2), (3.8, 2.6), (3.0, 3.6), (2.2, 3.8), (1.5, 2.6), (0.8, 1.4)], "moon_d2", 2, 36, 0.14, 2.0)
    k.lathe((0, 2.5, 0), "y", [(0, 0), (1.55, 0)], "sporeglow", 20)
    for q in range(4):
        a = TAU * q / 4 + 0.6
        k.heap([(3, -1), (2.4, 0.3), (1.6, 0.9), (1.1, 0.95), (0.7, 0.5)], "moon_d2", q + 5, 20, 0.12, 2.0, (math.cos(a) * 7, 0, math.sin(a) * 7))
    return k.done("geyser")


def volcano(ms):
    k = Wild(ms)
    k.heap([(260, -20), (215, 8), (165, 42), (120, 88), (84, 138), (58, 182), (46, 200), (38, 202), (28, 190), (12, 182)], "basalt_d2", 4, 110, 0.13, 2.2)
    r = random.Random(4)
    for q in range(5):
        a = TAU * q / 5 + 0.3
        pts, w = [], []
        for i, (rad, y) in enumerate(((36, 199), (47, 199), (60, 180), (86, 137), (122, 87), (150, 57))):
            a += r.uniform(-0.09, 0.09)
            off = Vector((4 * 9.1, 4 * 2.3, 0))
            p = Vector((math.cos(a) * 2.2, math.sin(a) * 2.2, y / 260 * 3))
            kk = 1 + 0.13 * (noise.noise(p + off) * 1.5 + 0.6 * noise.noise(p * 2.7 + off) + 0.3 * noise.noise(p * 6 + off))
            pts.append((math.cos(a) * rad * kk, y + 1.0, math.sin(a) * rad * kk))
            w.append(4.2 - i * 0.55)
        k.tube(pts, w, "lava", 7)
    k.lathe((0, 188, 0), "y", [(0, 0), (30, 0)], "lava", 24)
    return k.done("volcano", 45)


def longneck(ms):
    """A long-necked giant, 26 m from nose to tail, nose to +z."""
    k = Wild(ms)
    parts = [("ball", (0, 7.0, 0), (2.6, 2.7, 4.4)), ("tube", [(0, 8.0, 3.0), (0, 10.5, 6.2), (0, 14.4, 8.4), (0, 17.2, 9.6), (0, 17.6, 11.0)], [2.0, 1.35, 0.95, 0.75, 0.7]), ("tube", [(0, 17.7, 10.4), (0, 17.4, 12.4)], [0.85, 0.5]),
             ("tube", [(0, 7.4, -3.2), (0.4, 6.8, -7), (1.4, 5.0, -11.5), (3.0, 3.6, -16), (4.6, 3.2, -19)], [2.0, 1.2, 0.7, 0.35, 0.12])]
    for s in (-1, 1):
        for z, f in ((2.4, 0.9), (-2.5, -0.6)):
            parts.append(("tube", [(s * 1.5, 6.4, z), (s * 1.9, 3.6, z + f * s * 0.6), (s * 1.9, -0.6, z + f * s * 0.9)], [1.45, 1.0, 0.95]))
    k.grow(parts, "hide_d2", 0.24, 0.16, 5, 1.2, 1)
    for s in (-1, 1):
        k.blob((s * 0.68, 17.95, 11.2), (0.14, 0.16, 0.16), "dark", 0, 0, 1, 1)
    for i in range(16):
        t = i / 15
        z = 8.0 - t * 18
        y = 9.3 + (z - 3) * 0.95 if z > 3 else 9.75 if z > -3 else 9.4 + (z + 3) * 0.42
        k.poly([(-0.55, 0), (0.55, 0), (0.1, 1.15 - 0.5 * t)], 0.16, "hide2_d2", "x", (0, y, z), 0.03)
    return k.done("longneck", 70)


def hunter(ms):
    """A two-legged predator, 15 m long, nose to +z, roaring."""
    k = Wild(ms)
    parts = [("ball", (0, 5.4, 0.4), (1.5, 1.7, 2.6)), ("tube", [(0, 6.0, 2.0), (0, 7.6, 3.6), (0, 8.4, 4.6)], [1.3, 1.0, 0.95]), ("ball", (0, 8.6, 5.2), (0.95, 0.95, 1.1)), ("tube", [(0, 8.9, 5.4), (0, 8.95, 7.6)], [0.85, 0.5]), ("tube", [(0, 8.0, 5.2), (0, 7.2, 6.9)], [0.6, 0.34]),
             ("tube", [(0, 5.6, -1.4), (0, 5.7, -4), (0.7, 5.2, -7), (1.8, 5.0, -10)], [1.35, 0.85, 0.45, 0.1])]
    for s in (-1, 1):
        z = 0.7 * s
        parts += [("tube", [(s * 1.0, 5.0, -0.2), (s * 1.3, 3.4, 1.0 + z), (s * 1.3, 1.6, -0.6 + z), (s * 1.3, 0.2, 0.2 + z), (s * 1.3, 0.1, 1.5 + z)], [1.05, 0.8, 0.42, 0.36, 0.28]), ("tube", [(s * 1.1, 5.6, 2.2), (s * 1.4, 4.7, 3.0), (s * 1.2, 4.6, 3.8)], [0.34, 0.22, 0.12])]
    k.grow(parts, "hide2_d2", 0.15, 0.16, 4, 0.8, 2)
    for s in (-1, 1):
        k.blob((s * 0.78, 9.15, 5.6), (0.12, 0.15, 0.15), "lamp", 0, 0, 1, 1)
        for i in range(6):
            k.lathe((s * (0.62 - i * 0.05), 8.42, 5.9 + i * 0.3), "y", [(0.09, 0.1), (0, -0.34)], "cream", 5)
            k.lathe((s * (0.42 - i * 0.03), 7.8 - i * 0.13, 5.8 + i * 0.22), "y", [(0.07, -0.1), (0, 0.24)], "cream", 5)
    return k.done("hunter", 70)


def vine_arch(ms, half):
    k, r = Wild(ms), random.Random(5)
    path = lambda off, w: [(math.cos(t) * (half + 2 + w), -7 + math.sin(t) * 20.5 + w * 0.4, off + math.sin(t * 5 + off) * 0.7) for t in (math.pi * i / 30 for i in range(31))]
    k.tube(path(0, 0), [1.1 - 0.5 * math.sin(math.pi * i / 30) for i in range(31)], "bark_d7", 12)
    k.tube(path(0.9, 0.5), 0.36, "bark_d7", 8)
    k.tube(path(-0.9, -0.4), 0.42, "bark_d7", 8)
    for i in range(4, 28):
        t = math.pi * i / 30
        x, y = math.cos(t) * (half + 2), -7 + math.sin(t) * 20.5
        if y > 1:
            for q in range(3):
                k.card(3 if q else 2, (x + r.uniform(-0.8, 0.8), y + r.uniform(0, 1.2), r.uniform(-1.2, 1.2)), 3.0, 3.0, (r.uniform(-80, 0), r.uniform(0, 360), r.uniform(0, 360)), 0, (0.5, 0.5), 1)
        if y > 9.5 and i % 2 == 0:
            ln = r.uniform(1.8, 3.6)
            k.card(6, (x, y - ln, r.uniform(-0.6, 0.6)), 2.4, ln, (0, r.uniform(-30, 30), 0), 0, n=1)
    return k.done("vine_arch")


def moonrock(ms, v):
    k = Wild(ms)
    k.blob((0, 0, 0), (9, 7, 8), "moon_d2", v + 9, 0.32, 1.3, 4, None, 0, v, 0.25)
    return k.done(f"moonrock{v}", 34)


def log(ms):
    """A fallen limb, six metres along x."""
    k = Wild(ms)
    k.tube([(-3.2, 0, 0.1), (-1.2, 0.08, -0.1), (1.0, -0.05, 0.1), (3.2, 0.05, 0)], [0.62, 0.72, 0.68, 0.55], "bark_d7", 14)
    k.tube([(0.9, 0.2, 0), (1.5, 1.1, 0.4), (1.7, 1.7, 0.9)], [0.3, 0.2, 0.08], "bark_d7", 8)
    for s in (-1, 1):
        k.lathe((s * 3.215, 0.03, 0.05), "x", [(0, 0.02 * s), (0.5, 0.0)], "plaster_d2", 14)
    k.card(3, (1.7, 1.6, 0.8), 1.8, 1.8, (20, 40, 0), 0, (0.5, 0.5), 1)
    k.card(6, (-0.8, -0.9, 0.7), 1.8, 1.6, (0, 0, 0), 0, n=1)
    return k.done("log")


def pillar(ms):
    """Carries the raised road: 40 m of root-wrapped stone, its head at y = 0."""
    k, r = Wild(ms), random.Random(2)
    k.lathe((0, 0, 0), "y", [(2.0, -40), (1.5, -30), (1.15, -8), (1.1, -2), (1.7, -0.9), (1.9, -0.4), (1.9, 0)], "rock_d2", 18)
    for y in (-2.4, -14):
        k.lathe((0, y, 0), "y", [(1.2, -0.4), (1.45, -0.2), (1.45, 0.2), (1.2, 0.4)], "brass", 18)
    for q in range(4):
        a = TAU * q / 4
        k.tube([(math.cos(a + i * 0.33) * (1.35 + i * 0.012), -1.2 - i * 1.7, math.sin(a + i * 0.33) * (1.35 + i * 0.012)) for i in range(24)], [0.14 + i * 0.012 for i in range(24)], "bark_d7", 6)
    k.lathe((0, -5, 0), "y", [(1.2, -0.12), (1.3, 0), (1.2, 0.12)], "sporeglow", 18)
    return k.done("pillar")


SETS = {
    "common": lambda ms: [rock(ms, 0), rock(ms, 1), rock(ms, 2), rock(ms, 3), stands(ms), omen(ms), trophy(ms), banner(ms), grass(ms, 0), grass(ms, 1), bush(ms)],
    "outskirts": lambda ms: [*(curl_tree(ms, v) for v in range(3)), windmill(ms), dome_house(ms, 0), dome_house(ms, 1), pipeline(ms), harvester(ms), hay(ms), fence(ms)],
    "amonkhet": lambda ms: [*(palm(ms, v) for v in range(3)), reeds(ms), obelisk(ms), *(column(ms, v) for v in range(3)), statue(ms), broken_statue(ms), pyramid(ms), gate(ms, 11.0, False), gate(ms, 12.5, True),
                            ruin_wall(ms, 0), ruin_wall(ms, 1), mesa(ms), tomb(ms), beetle(ms), boat(ms)],
    "jungle": lambda ms: [*(giant_tree(ms, v) for v in range(3)), fern(ms, 0), fern(ms, 1), geyser(ms), volcano(ms), longneck(ms), hunter(ms), vine_arch(ms, 9.0), moonrock(ms, 0), moonrock(ms, 1), log(ms), pillar(ms)],
}


def build(name):
    reset()
    ms = mats() + [material("straw", (0.70, 0.52, 0.20), 0, 0.95)]
    out = [o for group in SETS[name](ms) for o in group]
    for ob in out:
        if not ob.name.endswith("_leaf"):
            for o in out:
                o.hide_render = o is not ob
            size = max(ob.dimensions)
            bake_ao(ob, 10, min(6.0, max(0.8, size * 0.12)))
        print(ob.name, sum(len(p.vertices) - 2 for p in ob.data.polygons), "tris", flush=True)
    for o in out:
        o.hide_render = False
    export(os.path.join(OUT, name + ".glb"), out)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for w in sys.argv[1:] or SETS:
        build(w)
