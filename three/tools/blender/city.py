"""Models Ghirapur's street in Blender: python3 tools/blender/city.py [facades|props|buildings ...]

facades: detailed wall sections (four bays by four floors, 12 x 14 m, and a shop-front strip of
12 x 4.6 m) baked onto flat tiles: <name>_col.png, <name>_nrm.png and <name>_orm.png (red marks the
window glass, green roughness, blue metal). Occlusion is multiplied into the colour.
buildings and props: city.glb, light models that wear those tiles, with baked vertex occlusion.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402  (first: it provides bmesh and mathutils)
import bmesh  # noqa: E402
import numpy as np  # noqa: E402

from kit import G, Kit, active, apply_mods, bake_ao, export, material, obj_from_bm, reset, smooth  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "build", "raw")
BAY, FLOOR, SHOP_H = 3.0, 3.5, 4.6
TILE_W, TILE_H = BAY * 4, FLOOR * 4


# --- facades ------------------------------------------------------------------------

def stone(name, a, b, rough=0.75):
    """Weathered masonry: two tones mixed by noise, streaked downwards."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.6, 1.6, 0.35)
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 1.3
    nz.inputs["Detail"].default_value = 9
    nz.inputs["Roughness"].default_value = 0.68
    rp = nt.nodes.new("ShaderNodeValToRGB")
    rp.color_ramp.elements[0].position = 0.33
    rp.color_ramp.elements[1].position = 0.68
    rp.color_ramp.elements[0].color = (*a, 1)
    rp.color_ramp.elements[1].color = (*b, 1)
    nt.links.new(geo.outputs["Position"], mp.inputs[0])
    nt.links.new(mp.outputs[0], nz.inputs["Vector"])
    nt.links.new(nz.outputs[0], rp.inputs[0])
    nt.links.new(rp.outputs[0], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = rough
    return m


def fmats():
    return [stone("wall", (0.20, 0.155, 0.15), (0.42, 0.34, 0.30)), stone("trimstone", (0.36, 0.30, 0.26), (0.58, 0.50, 0.42), 0.65),
            stone("brick", (0.16, 0.07, 0.05), (0.34, 0.16, 0.11), 0.8), material("copper", (0.66, 0.30, 0.14), 0.9, 0.34),
            material("brass", (0.80, 0.56, 0.22), 0.95, 0.28), material("verdigris", (0.10, 0.34, 0.30), 0.5, 0.55),
            material("iron", (0.03, 0.03, 0.04), 0.7, 0.45), material("window", (0.02, 0.025, 0.035), 0.0, 0.06, (1, 1, 1), 1.0)]


def wall_box(k, x, y, w, h, z, d, mat, bevel=0.02):
    """A block on the wall: centred at x, y, front face at depth z (towards the viewer), d thick."""
    k.box((x, y, z - d / 2), (w, h, d), mat, bevel)


def arch_pts(w, h, spring, kind, n=14):
    """Outline of a window: foot left -> up -> over the arch -> foot right."""
    pts = [(-w / 2, 0.0), (-w / 2, spring)]
    r = h - spring
    for i in range(1, n):
        t = i / n
        a = math.pi * (1 - t)
        x, y = math.cos(a) * w / 2, math.sin(a)
        if kind == "ogee":      # pointed, with a slight reverse curve
            y = (1 - abs(2 * t - 1) ** 1.35) ** 0.8 * (0.82 + 0.18 * (1 - abs(2 * t - 1)) ** 3)
        pts.append((x, spring + y * r))
    pts += [(w / 2, spring), (w / 2, 0.0)]
    return pts


def window(k, x, y, w, h, spring, kind, frame, z_wall=0.0, mull=(1, 2)):
    """A recessed window: glass, reveal, moulded frame, mullions, sill."""
    pts = arch_pts(w, h, spring, kind)
    gl = [(px + x, py + y) for px, py in pts]
    k.poly(gl, 0.02, "window", "z", (0, 0, z_wall - 0.24), 0)
    ring = [(px + x, py + y, z_wall + 0.02) for px, py in pts]
    k.tube(ring, 0.085, frame, 8)
    k.tube([(p[0] * 1.0 + (p[0] - x) * 0.13, p[1] + (0.08 if p[1] > y + spring else 0), z_wall + 0.03) for p in ring], 0.05, "trimstone", 6)
    k.tube([(p[0] - (p[0] - x) * 0.07, p[1] - 0.03, z_wall - 0.12) for p in ring], 0.05, frame, 6)
    for i in range(1, mull[0] + 1):
        mx = x - w / 2 + w * i / (mull[0] + 1)
        k.box((mx, y + h * 0.48, z_wall - 0.19), (0.05, h * 0.96, 0.06), frame, 0.008)
    for i in range(1, mull[1] + 1):
        k.box((x, y + spring * i / mull[1], z_wall - 0.19), (w, 0.045, 0.05), frame, 0.008)
    k.box((x, y - 0.07, z_wall + 0.10), (w + 0.42, 0.14, 0.34), "trimstone", 0.03)


def wall_with_holes(k, holes, w, h, mat, z=0.0, rows=7, rng=None):
    """Masonry blocks everywhere except behind the window openings (each x0, x1, y0, y1)."""
    bh = FLOOR / rows
    y = 0.0
    r = 0
    while y < h - 1e-4:
        xs = [0.0]
        off = 0.375 if r % 2 else 0.0
        xs += [off + q * 0.75 for q in range(0, int(w / 0.75) + 1) if 0.01 < off + q * 0.75 < w - 0.01] + [w]
        for a, b in zip(xs, xs[1:]):
            cy = y + bh / 2
            segs = [(a, b)]
            for hx0, hx1, hy0, hy1 in holes:
                if hy0 < cy < hy1:
                    ns = []
                    for s0, s1 in segs:
                        if hx1 <= s0 or hx0 >= s1:
                            ns.append((s0, s1))
                        else:
                            if hx0 > s0:
                                ns.append((s0, hx0))
                            if hx1 < s1:
                                ns.append((hx1, s1))
                    segs = ns
            for s0, s1 in segs:
                if s1 - s0 > 0.03:
                    d = rng.uniform(0.0, 0.018)
                    k.box(((s0 + s1) / 2, cy, z - 0.2 + d), (s1 - s0 - 0.012, bh - 0.012, 0.4), mat, 0.014, segs=1)
        y += bh
        r += 1
    k.box((w / 2, h / 2, z - 0.55), (w, h, 0.3), mat, 0)


def ring_ornament(k, x, y, r, z, mat):
    k.tube([(x + math.cos(a) * r, y + math.sin(a) * r, z) for a in (math.tau * i / 28 for i in range(28))], 0.032, mat, 6, True)
    k.tube([(x + math.cos(a) * r * 0.62, y + math.sin(a) * r * 0.62, z) for a in (math.tau * i / 22 for i in range(22))], 0.022, mat, 6, True)
    for i in range(8):
        a = math.tau * i / 8
        k.box((x + math.cos(a) * r * 0.8, y + math.sin(a) * r * 0.8, z), (r * 0.36, 0.025, 0.03), mat, 0.004, (0, 0, math.degrees(a)))
    k.lathe((x, y, z), "z", [(0, 0.06), (0.06, 0.04), (0.08, 0.0)], mat, 12)


def facade_a(k, rng):
    """Pointed copper windows between fluted pilasters, filigree spandrels."""
    holes = []
    for f in range(4):
        for b in range(4):
            x, y = BAY * (b + 0.5), FLOOR * f + 0.85
            holes.append((x - 0.75, x + 0.75, y - 0.02, y + 2.1))
            window(k, x, y, 1.5, 2.25, 1.35, "ogee", "copper", 0.0, (2, 3))
    wall_with_holes(k, holes, TILE_W, TILE_H, "wall", rng=rng)
    for b in range(4):   # the copy beside it brings the last pilaster
        x = BAY * b
        wall_box(k, x, TILE_H / 2, 0.52, TILE_H, 0.16, 0.3, "trimstone", 0.03)
        for q in (-0.13, 0.0, 0.13):
            k.tube([(x + q, 0, 0.17), (x + q, TILE_H, 0.17)], 0.045, "trimstone", 8)
        for f in range(4):
            wall_box(k, x, FLOOR * f + 0.12, 0.66, 0.22, 0.26, 0.4, "trimstone", 0.04)
            k.lathe((x, FLOOR * f + 3.0, 0.2), "z", [(0, 0.08), (0.10, 0.07), (0.15, 0.03), (0.17, 0)], "copper", 16)
    for f in range(4):
        wall_box(k, TILE_W / 2, FLOOR * f + 0.05, TILE_W, 0.16, 0.2, 0.4, "trimstone", 0.03)
        k.tube([(0, FLOOR * f + 0.18, 0.18), (TILE_W, FLOOR * f + 0.18, 0.18)], 0.04, "copper", 8)
        for b in range(4):
            x = BAY * (b + 0.5)
            for s in (-1, 1):
                ring_ornament(k, x + s * 0.95, FLOOR * f + 3.02, 0.17, 0.05, "brass")


def facade_b(k, rng):
    """Brick with paired round-headed windows and iron balconies on every other floor."""
    holes = []
    for f in range(4):
        for b in range(4):
            for s in (-1, 1):
                x, y = BAY * (b + 0.5) + s * 0.58, FLOOR * f + 0.7
                holes.append((x - 0.42, x + 0.42, y - 0.02, y + 2.05))
                window(k, x, y, 0.84, 2.3, 1.85, "round", "iron" if f % 2 else "verdigris", 0.0, (1, 3))
            if f % 2 == 0:
                x, y = BAY * (b + 0.5), FLOOR * f + 0.55
                k.box((x, y, 0.32), (2.4, 0.12, 0.7), "trimstone", 0.03)
                for q in range(17):
                    bx = x - 1.12 + q * 0.14
                    k.tube([(bx, y, 0.62), (bx + 0.05 * math.sin(q * 2.2), y + 0.4, 0.66), (bx, y + 0.8, 0.62)], 0.016, "iron", 5)
                k.tube([(x - 1.18, y + 0.82, 0.1), (x - 1.15, y + 0.82, 0.62), (x + 1.15, y + 0.82, 0.62), (x + 1.18, y + 0.82, 0.1)], 0.03, "brass", 6)
                for s in (-1, 1):
                    k.poly([(0.0, 0.0), (0.0, -0.42), (0.5, 0.0)], 0.12, "trimstone", "x", (x + s * 0.95, y - 0.06, 0.0), 0.02)
    wall_with_holes(k, holes, TILE_W, TILE_H, "brick", rows=14, rng=rng)
    for b in range(4):   # the copy beside it brings the last pilaster
        wall_box(k, BAY * b, TILE_H / 2, 0.34, TILE_H, 0.12, 0.3, "trimstone", 0.03)
    for f in range(4):
        wall_box(k, TILE_W / 2, FLOOR * f + 0.08, TILE_W, 0.24, 0.18, 0.4, "trimstone", 0.04)
        wall_box(k, TILE_W / 2, FLOOR * f + 0.26, TILE_W, 0.07, 0.26, 0.4, "copper", 0.02)


def shop(k, rng):
    """Street level: wide arched shop windows, doors, copper fascia."""
    holes = []
    for b in range(4):
        x = BAY * (b + 0.5)
        if b == 2:       # a door with a round lunette
            window(k, x, 0.1, 1.5, 3.1, 2.4, "round", "copper", 0.0, (1, 1))
            holes.append((x - 0.75, x + 0.75, 0.0, 2.9))
            k.box((x, 0.8, -0.18), (1.4, 1.35, 0.1), "verdigris", 0.03)
        else:
            window(k, x, 0.75, 2.2, 2.6, 1.9, "round", "copper", 0.0, (3, 2))
            holes.append((x - 1.1, x + 1.1, 0.72, 3.1))
            wall_box(k, x, 0.36, 2.3, 0.6, 0.12, 0.3, "verdigris", 0.04)
    wall_with_holes(k, holes, TILE_W, SHOP_H, "wall", rng=rng)
    for b in range(4):   # the copy beside it brings the last pilaster
        x = BAY * b
        wall_box(k, x, SHOP_H / 2, 0.5, SHOP_H, 0.24, 0.4, "trimstone", 0.05)
        wall_box(k, x, 0.25, 0.64, 0.5, 0.32, 0.4, "trimstone", 0.05)
        k.lathe((x, 3.45, 0.26), "z", [(0, 0.1), (0.12, 0.08), (0.17, 0.0)], "brass", 18)
    wall_box(k, TILE_W / 2, 3.92, TILE_W, 0.5, 0.2, 0.4, "verdigris", 0.03)
    wall_box(k, TILE_W / 2, 4.28, TILE_W, 0.16, 0.42, 0.6, "trimstone", 0.05)
    wall_box(k, TILE_W / 2, 4.5, TILE_W, 0.2, 0.34, 0.6, "copper", 0.04)
    for q in range(24):
        ring_ornament(k, 0.25 + q * 0.5, 3.92, 0.17, 0.22, "brass")


def bake_tile(name, fn, w, h, res):
    sc = reset()
    ms = fmats()
    k = Kit(ms)
    fn(k, random.Random(7))
    hi = k.finish("hi", 40)
    # repeat a sliver on each side, so occlusion and overhanging parts match across the seam
    for dx in (-w, w):
        o = bpy.data.objects.new("side", hi.data)
        o.location = G(dx, 0, 0)
        bpy.context.collection.objects.link(o)
    if h == TILE_H:
        for dy in (-h, h):
            o = bpy.data.objects.new("side", hi.data)
            o.location = G(0, dy, 0)
            bpy.context.collection.objects.link(o)
    bm = bmesh.new()
    vs = [bm.verts.new(G(x, y, 0.0)) for x, y in ((0, 0), (w, 0), (w, h), (0, h))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new("uv")
    for lp, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        lp[uv].uv = c
    tm = bpy.data.materials.new("tile")
    tm.use_nodes = True
    low = obj_from_bm(bm, "low", [tm])
    node = tm.node_tree.nodes.new("ShaderNodeTexImage")
    tm.node_tree.nodes.active = node
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = 1.2
    rx, ry = res
    got = {}

    def bake(kind, samples, **kw):
        img = bpy.data.images.new(kind + str(kw), rx, ry, float_buffer=True, is_data=True)
        node.image = img
        sc.cycles.samples = samples
        bpy.ops.object.select_all(action="DESELECT")
        for o in bpy.data.objects:
            if o is not low:
                o.select_set(True)
        low.select_set(True)
        bpy.context.view_layer.objects.active = low
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=1.0, max_ray_distance=2.0, margin=0, **kw)
        a = np.empty(rx * ry * 4, np.float32)
        img.pixels.foreach_get(a)
        return a.reshape(ry, rx, 4)[::-1, :, :3]
    got["nrm"] = bake("NORMAL", 4)
    got["ao"] = bake("AO", 24)
    # metal has no diffuse colour, so colour and metal are read through emission instead
    want = {}
    for m in ms:
        bs = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        want[m.name] = (bs.inputs["Metallic"].default_value, bs.inputs["Roughness"].default_value)
        bs.inputs["Emission Strength"].default_value = 1.0
        if bs.inputs["Base Color"].is_linked:
            m.node_tree.links.new(bs.inputs["Base Color"].links[0].from_socket, bs.inputs["Emission Color"])
        else:
            bs.inputs["Emission Color"].default_value = bs.inputs["Base Color"].default_value
    got["col"] = bake("EMIT", 4)
    for m in ms:
        bs = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        for ln in list(bs.inputs["Emission Color"].links):
            m.node_tree.links.remove(ln)
        me, ro = want[m.name]
        bs.inputs["Emission Color"].default_value = (1.0 if m.name == "window" else 0.0, ro, me, 1)
    got["orm"] = bake("EMIT", 4)
    from PIL import Image

    def save(a, tag, srgb=False):
        a = np.clip(a, 0, 1)
        if srgb:
            a = np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)
        Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, f"{name}_{tag}.png"))
    save(got["col"] * (0.25 + 0.75 * got["ao"]), "col", True)
    save(got["nrm"], "nrm")
    save(got["orm"], "orm")
    print("baked", name)


# --- buildings ------------------------------------------------------------------------

BMATS = [("facade_a", (0.5, 0.4, 0.36), 0, 0.7), ("facade_b", (0.4, 0.2, 0.15), 0, 0.7), ("shop", (0.5, 0.4, 0.36), 0, 0.7),
         ("stone", (0.42, 0.35, 0.31), 0, 0.72), ("copper", (0.60, 0.27, 0.13), 0.85, 0.38), ("verdigris", (0.09, 0.30, 0.27), 0.45, 0.5),
         ("roof", (0.05, 0.045, 0.055), 0.1, 0.6), ("brass", (0.80, 0.55, 0.22), 0.95, 0.3), ("iron", (0.03, 0.03, 0.04), 0.7, 0.45)]


def bmats():
    ms = [material(n, c, m, r) for n, c, m, r in BMATS]
    return ms + [material("lamp", (1, 0.8, 0.5), 0, 0.4, (1.0, 0.62, 0.28), 8), material("aether", (0.2, 0.8, 1), 0, 0.4, (0.25, 0.85, 1.0), 8)]


class Building:
    def __init__(self, ms):
        self.k = Kit(ms)
        self.ms = ms
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.idx = {m.name: i for i, m in enumerate(ms)}

    def outline(self, w, d, cut):
        """Footprint with cut corners, anticlockwise seen from above."""
        a, b = w / 2, d / 2
        if cut <= 0:
            return [(-a, b), (a, b), (a, -b), (-a, -b)]
        return [(-a + cut, b), (a - cut, b), (a, b - cut), (a, -b + cut), (a - cut, -b), (-a + cut, -b), (-a, -b + cut), (-a, b - cut)]

    def walls(self, pts, y0, y1, mat, v0=0.0, th=TILE_H):
        """Tiled walls: whole bays on every side, floors counted from v0."""
        n = len(pts)
        for i in range(n):
            (x0, z0), (x1, z1) = pts[i], pts[(i + 1) % n]
            ln = math.hypot(x1 - x0, z1 - z0)
            bays = max(1, round(ln / BAY))
            u0 = (i * 5 % 4) / 4
            f = self.bm.faces.new([self.bm.verts.new(G(*p)) for p in ((x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0))])
            f.material_index = self.idx[mat]
            for lp, c in zip(f.loops, ((u0, v0), (u0 + bays / 4, v0), (u0 + bays / 4, v0 + (y1 - y0) / th), (u0, v0 + (y1 - y0) / th))):
                lp[self.uv].uv = c

    def slab(self, w, d, cut, y0, y1, out0, out1, mat):
        """A cornice: the footprint swept up from overhang out0 to out1, capped on top."""
        a = self.outline(w + out0 * 2, d + out0 * 2, cut)
        b = self.outline(w + out1 * 2, d + out1 * 2, cut)
        va = [self.bm.verts.new(G(x, y0, z)) for x, z in a]
        vb = [self.bm.verts.new(G(x, y1, z)) for x, z in b]
        n = len(a)
        fs = [self.bm.faces.new((va[i], va[(i + 1) % n], vb[(i + 1) % n], vb[i])) for i in range(n)]
        fs += [self.bm.faces.new(vb), self.bm.faces.new(va[::-1])]
        for f in fs:
            f.material_index = self.idx[mat]

    def cornice(self, w, d, cut, y, k=1.0):
        self.slab(w, d, cut, y - 0.5 * k, y - 0.15 * k, 0.05, 0.45 * k, "stone")
        self.slab(w, d, cut, y - 0.15 * k, y + 0.12 * k, 0.55 * k, 0.6 * k, "copper")
        self.slab(w, d, cut, y + 0.12 * k, y + 0.7 * k, 0.12, 0.12, "stone")

    def tier(self, w, d, cut, y0, floors, mat, ground=False):
        y = y0
        if ground:
            self.slab(w, d, cut, y0 - 9, y0 + 0.02, 0.5, 0.35, "stone")
            self.walls(self.outline(w, d, cut), y, y + SHOP_H, "shop", 0.0, SHOP_H)
            y += SHOP_H
            self.slab(w, d, cut, y - 0.15, y + 0.1, 0.5, 0.42, "copper")
        self.walls(self.outline(w, d, cut), y, y + floors * FLOOR, mat, 0.0)
        y += floors * FLOOR
        self.cornice(w, d, cut, y)
        return y + 0.12

    def finish(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        # the walls are single open faces: turn each one to look away from the building's middle
        walls = {self.idx[n] for n in ("facade_a", "facade_b", "shop")}
        for f in self.bm.faces:
            c = f.calc_center_median()
            if f.material_index in walls and f.normal.x * c.x + f.normal.y * c.y < 0:
                f.normal_flip()
        me = bpy.data.meshes.new("t")
        self.bm.to_mesh(me)
        self.bm.free()
        self.k.bm.loops.layers.uv.new("UVMap")
        self.k.bm.from_mesh(me)
        ob = self.k.finish(name, 40)
        return ob


def dome(k, y, r, mat="copper", ribs=12, lantern=True):
    k.lathe((0, y, 0), "y", [(r * 1.02, 0), (r * 1.02, r * 0.28), (r * 0.94, r * 0.34)], "stone", 28)
    prof = [(math.cos(t) ** 0.85 * r * 0.95, r * 0.32 + math.sin(t) * r * 1.02) for t in (math.pi / 2 * i / 11 for i in range(11))] + [(0.06 * r, r * 1.37)]
    k.lathe((0, y, 0), "y", prof, mat, 32)
    for i in range(ribs):
        a = math.tau * i / ribs
        k.tube([(math.cos(a) * p[0] * 1.01, y + p[1], math.sin(a) * p[0] * 1.01) for p in prof[:-1]], 0.035 * r, "brass", 5)
    if lantern:
        t = y + r * 1.3
        k.lathe((0, t, 0), "y", [(r * 0.2, 0), (r * 0.2, r * 0.05), (r * 0.13, r * 0.08)], "brass", 16)
        k.lathe((0, t, 0), "y", [(r * 0.11, r * 0.08), (r * 0.11, r * 0.34)], "aether", 12)
        k.lathe((0, t, 0), "y", [(r * 0.17, r * 0.34), (r * 0.12, r * 0.44), (r * 0.03, r * 0.62), (0, r * 1.15)], "brass", 16)


def roof_bits(b, w, d, y, rng, kind):
    k = b.k
    if kind == "dome":
        dome(k, y, min(w, d) * 0.33, rng.choice(["copper", "verdigris"]))
    elif kind == "turrets":
        for sx in (-1, 1):
            for sz in (-1, 1):
                x, z = sx * (w / 2 - 1.2), sz * (d / 2 - 1.2)
                k.lathe((x, y, z), "y", [(1.05, -0.4), (1.05, 2.6), (1.3, 2.8), (1.3, 3.0), (1.0, 3.3), (0.62, 4.4), (0.2, 5.4), (0.05, 7.2), (0, 7.2)], "verdigris", 14)
                k.lathe((x, y, z), "y", [(1.07, 1.1), (1.07, 2.0)], "lamp", 14)
        dome(k, y, min(w, d) * 0.22, "copper")
    elif kind == "spire":
        r = min(w, d) * 0.3
        k.lathe((0, y, 0), "y", [(r, 0), (r, 1.4), (r * 1.15, 1.8), (r * 0.8, 3.2), (r * 0.42, 7), (r * 0.2, 12), (0.1, 19), (0, 22)], "copper", 18)
        for q, (yy, rr) in enumerate(((5.5, r * 1.25), (8.5, r * 0.95), (11, r * 0.7))):
            k.tube([(math.cos(a) * rr, y + yy, math.sin(a) * rr) for a in (math.tau * i / 36 for i in range(36))], 0.09, "aether", 6, True)
    else:   # workshops: skylight, tanks, stacks
        k.box((0, y + 0.9, 0), (w * 0.5, 1.8, d * 0.36), "roof", 0.1)
        k.box((0, y + 1.85, 0), (w * 0.44, 0.12, d * 0.3), "lamp", 0.02)
        for i in range(3):
            x = -w * 0.35 + i * w * 0.12
            k.lathe((x, y, d * 0.33), "y", [(0.45, 0), (0.42, 4.2 - i * 0.6), (0.58, 4.3 - i * 0.6), (0.58, 4.7 - i * 0.6), (0.35, 4.7 - i * 0.6)], "copper", 14)
        k.lathe((w * 0.3, y + 1.6, -d * 0.24), "x", [(0, -2.0), (0.9, -1.8), (1.05, -1.4), (1.05, 1.4), (0.9, 1.8), (0, 2.0)], "copper", 18)
        for s in (-1, 1):
            k.lathe((w * 0.3, y + 1.6, -d * 0.24), "x", [(1.05, s * 0.9 - 0.07), (1.13, s * 0.9), (1.05, s * 0.9 + 0.07)], "brass", 18)


# name: list of tiers (width, depth, cut corners, floors, facade), roof
TOWERS = {
    "b0": ([(18, 15, 1.8, 5, "facade_a"), (13, 11, 1.5, 3, "facade_a")], "dome"),
    "b1": ([(24, 15, 0, 4, "facade_b")], "works"),
    "b2": ([(15, 15, 3.0, 8, "facade_a"), (11, 11, 2.2, 4, "facade_a"), (7, 7, 1.4, 2, "facade_a")], "spire"),
    "b3": ([(21, 16, 1.5, 6, "facade_b"), (15, 11, 1.5, 2, "facade_a")], "turrets"),
    "b4": ([(18, 18, 0, 3, "facade_a")], "dome"),
    "b5": ([(15, 13, 1.5, 11, "facade_b"), (11, 9, 1.5, 3, "facade_b")], "works"),
    "b6": ([(27, 17, 3.0, 7, "facade_a"), (18, 12, 2.0, 5, "facade_b"), (11, 9, 1.5, 4, "facade_a")], "turrets"),
}


def building(name, ms, lite):
    tiers, roof = TOWERS[name]
    b = Building(ms)
    y = 0.0
    rng = random.Random(name)
    for i, (w, d, cut, fl, mat) in enumerate(tiers):
        y = b.tier(w, d, cut, y, fl, mat, i == 0)
        if not lite and i == 0:
            # awnings over the shop windows and bracket lamps on the street side (+z)
            n = round(w / BAY)
            for q in range(n):
                x = -w / 2 + (q + 0.5) * w / n
                if abs(x) > w / 2 - cut - 0.6:
                    continue
                if q % 2 == 0:
                    k = b.k
                    k.poly([(0.0, 0.0), (1.5, -0.62), (1.5, -0.86), (1.46, -0.86), (1.46, -0.64), (0, -0.06)], 2.5, "verdigris" if q % 4 else "copper", "x", (x, 3.55, d / 2 + 0.12), 0.01)
                else:
                    b.k.tube([(x - 1.5, 3.7, d / 2 + 0.2), (x - 1.5, 3.95, d / 2 + 0.7), (x - 1.5, 3.7, d / 2 + 1.0)], 0.035, "iron", 6)
                    b.k.lathe((x - 1.5, 3.3, d / 2 + 1.0), "y", [(0, 0), (0.13, 0.05), (0.16, 0.3), (0.05, 0.4)], "lamp", 10)
    if lite:
        w, d = tiers[-1][:2]
        r = min(w, d) * 0.3
        b.k.lathe((0, y, 0), "y", {"dome": [(r, 0), (r, r * 0.3), (r * 0.7, r), (0, r * 1.5)], "spire": [(r, 0), (r, 2), (r * 0.4, 7), (0, 22)],
                                   "turrets": [(r, 0), (r, r * 0.3), (r * 0.7, r), (0, r * 1.5)], "works": [(r, 0), (r, 2), (0, 2)]}[roof], "copper", 10)
    else:
        w, d = tiers[-1][:2]
        roof_bits(b, w, d, y, rng, roof)
    return b.finish(name + ("_lo" if lite else "_hi"))


# --- street furniture -------------------------------------------------------------------

def lamp(ms):
    k = Kit(ms)
    k.lathe((0, 0, 0), "y", [(0.42, -1.0), (0.42, 0.12), (0.34, 0.2), (0.30, 0.6), (0.2, 0.8), (0.13, 1.1), (0.10, 3.0), (0.14, 3.1), (0.14, 3.25), (0.085, 3.35), (0.065, 7.2), (0.11, 7.3), (0.06, 7.5), (0.03, 8.3), (0, 8.5)], "iron", 14)
    for q in (0.7, 3.18, 7.3):
        k.lathe((0, q, 0), "y", [(0.19 if q < 1 else 0.13, -0.05), (0.24 if q < 1 else 0.17, 0), (0.19 if q < 1 else 0.13, 0.05)], "brass", 14)
    for s in (-1, 1):
        # a scrolled arm and a hanging lantern
        pts = [(0, 6.6, 0)] + [(s * (0.1 + 1.25 * t), 6.6 + 1.0 * math.sin(t * math.pi * 0.72), 0) for t in (i / 10 for i in range(1, 11))]
        k.tube(pts, 0.035, "iron", 6)
        sp = [(s * (0.55 + 0.26 * (1 - i / 16) * math.cos(i * 0.6)), 6.75 + 0.26 * (1 - i / 16) * math.sin(i * 0.6), 0) for i in range(15)]
        k.tube(sp, 0.02, "brass", 5)
        x = s * 1.35
        k.lathe((x, 6.55, 0), "y", [(0, 0.86), (0.05, 0.8), (0.08, 0.7), (0.30, 0.60), (0.32, 0.55), (0.24, 0.53)], "copper", 12)
        k.lathe((x, 6.55, 0), "y", [(0.13, 0.0), (0.22, 0.08), (0.24, 0.53)], "lamp", 12)
        k.lathe((x, 6.55, 0), "y", [(0, -0.16), (0.05, -0.1), (0.16, 0.0), (0.0, 0.02)], "copper", 12)
    return k.finish("lamp")


def pipe_arch(ms, half):
    """An aether main arching over the street on two masonry piers."""
    k = Kit(ms)
    r = half
    path = [(math.cos(t) * r, 5.0 + math.sin(t) * r * 0.86, 0) for t in (math.pi * i / 40 for i in range(41))]
    k.tube(path, 0.62, "copper", 18)
    for i in range(2, 40, 4):
        t = math.pi * i / 40
        ring = []
        c = path[i]
        for q in range(20):
            a = math.tau * q / 20
            ring.append((c[0] + math.cos(t) * math.cos(a) * 0.72, c[1] + math.sin(t) * math.cos(a) * 0.72, math.sin(a) * 0.72))
        k.tube(ring, 0.09, "brass", 6, True)
    for s in (-1, 1):
        k.tube([(p[0] * 0.945, 5.0 + (p[1] - 5.0) * 0.945, s * 0.62) for p in path], 0.075, "aether", 8)
        k.tube([(p[0] * 1.05, 5.0 + (p[1] - 5.0) * 1.05, s * 0.5) for p in path], 0.13, "verdigris", 8)
        x = s * r
        k.box((x, 0.4, 0), (3.0, 2.8, 3.0), "stone", 0.12)
        k.box((x, 2.0, 0), (2.4, 0.5, 2.4), "stone", 0.1)
        k.lathe((x, 2.2, 0), "y", [(1.05, 0), (0.95, 0.5), (0.86, 2.2), (1.0, 2.5), (1.0, 2.9), (0.75, 3.1)], "copper", 24)
        for q in range(4):
            k.box((x, 0.7, 1.52 if q == 0 else -1.52) if q < 2 else (x + (1.52 if q == 2 else -1.52), 0.7, 0), (1.3, 1.3, 0.06) if q < 2 else (0.06, 1.3, 1.3), "copper", 0.02)
        # gauge towards the traffic
        k.lathe((x - s * 0.0, 3.5, 0.95), "z", [(0, 0.0), (0.46, 0.0), (0.46, 0.12), (0.54, 0.14), (0.54, -0.1)], "brass", 24)
        k.lathe((x - s * 0.0, 3.5, 0.97), "z", [(0, 0.03), (0.42, 0.03)], "aether", 20)
    return k.finish("arch")


def gantry(ms, half):
    """The start line: two filigree towers and a banner truss with the Grand Prix sun."""
    k = Kit(ms)
    for s in (-1, 1):
        x = s * half
        k.box((x, 0.3, 0), (3.4, 2.6, 3.4), "stone", 0.14)
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.tube([(x + sx * 1.2, 1.4, sz * 1.2), (x + sx * 0.8, 11.5, sz * 0.8)], 0.16, "copper", 10)
        for i in range(5):
            y0, y1 = 1.6 + i * 2.0, 3.6 + i * 2.0
            a, b = 1.2 - i * 0.08, 1.12 - i * 0.08
            for sz in (-1, 1):
                k.tube([(x - a, y0, sz * a), (x + b, y1, sz * b)], 0.06, "brass", 6)
                k.tube([(x + a, y0, sz * a), (x - b, y1, sz * b)], 0.06, "brass", 6)
                k.tube([(x + sz * a, y0, -a), (x + sz * b, y1, b)], 0.06, "brass", 6)
            k.box((x, y1, 0), (b * 2.1, 0.14, b * 2.1), "copper", 0.03)
            k.box((x, y0 + 1.0, 0), (0.3, 1.5, 0.3), "lamp", 0.05)
        k.lathe((x, 11.6, 0), "y", [(1.4, 0), (1.5, 0.3), (1.0, 0.9), (0.95, 1.3), (0.6, 2.3), (0.1, 4.4), (0, 6)], "verdigris", 18)
    for sz in (-0.6, 0.6):
        for y in (9.0, 11.2):
            k.tube([(-half, y, sz), (half, y, sz)], 0.13, "copper", 10)
    n = 12
    for i in range(n):
        x0, x1 = -half + 2 * half * i / n, -half + 2 * half * (i + 1) / n
        for sz in (-0.6, 0.6):
            k.tube([(x0, 9.0 if i % 2 else 11.2, sz), (x1, 11.2 if i % 2 else 9.0, sz)], 0.06, "brass", 6)
    for sz in (-1, 1):
        k.lathe((0, 10.4, sz * 0.75), "z", [(0, 0.0), (1.5, 0.0), (1.5, sz * 0.12), (1.75, sz * 0.14), (1.75, -sz * 0.1)], "brass", 40)
        k.lathe((0, 10.4, sz * 0.8), "z", [(0.0, sz * 0.05), (0.75, sz * 0.05)], "lamp", 32)
        k.tube([(math.cos(a) * 1.2, 10.4 + math.sin(a) * 1.2, sz * 0.88) for a in (math.tau * i / 40 for i in range(40))], 0.06, "aether", 8, True)
    for i in range(16):
        a = math.tau * i / 16
        k.poly([(1.8, -0.22), (3.0 if i % 2 == 0 else 2.45, 0.0), (1.8, 0.22)], 0.12, "brass", "z", (0, 10.4, 0), 0.02, (0, 0, math.degrees(a)))
    for i in range(9):
        x = -half + 2.2 + i * (2 * half - 4.4) / 8
        if abs(x) > 2.4:
            k.box((x, 8.75, 0), (0.7, 0.16, 0.5), "lamp", 0.03)
    return k.finish("gantry")


def spire(ms):
    """An aether spire, about 130 m: a fluted shaft held in floating rings."""
    b = Building(ms)
    k = b.k
    y = b.tier(26, 26, 7.6, 0, 4, "facade_a", True)
    y = b.tier(20, 20, 5.9, y, 5, "facade_a")
    y = b.tier(14, 14, 4.1, y, 6, "facade_a")
    prof = [(6.4, 0), (6.2, 3), (5.0, 8), (4.0, 20), (3.2, 36), (3.6, 38), (3.6, 40), (2.6, 42), (1.5, 56), (0.5, 72), (0, 80)]
    k.lathe((0, y, 0), "y", prof, "copper", 24)
    for i in range(12):
        a = math.tau * i / 12
        k.tube([(math.cos(a) * r * 1.02, y + h, math.sin(a) * r * 1.02) for r, h in prof[1:10]], 0.16, "brass", 5)
    for i in range(6):
        a = math.tau * (i + 0.5) / 6
        k.tube([(math.cos(a) * r * 1.03, y + h, math.sin(a) * r * 1.03) for r, h in prof[2:5]], 0.22, "aether", 6)
    for yy, r, t in ((26, 13, 0.5), (34, 10, 0.4), (46, 7.5, 0.32), (57, 5, 0.24)):
        c = [(math.cos(a) * r, y + yy + math.sin(a * 2) * 0.6, math.sin(a) * r) for a in (math.tau * i / 60 for i in range(60))]
        k.tube(c, t, "copper", 10, True)
        k.tube([(p[0] * (1 - t * 1.05 / r), p[1], p[2] * (1 - t * 1.05 / r)) for p in c], t * 0.3, "aether", 6, True)
    return b.finish("spire")


def thopter(ms):
    k = Kit(ms)
    k.lathe((0, 0, 0), "z", [(0, -1.5), (0.16, -1.42), (0.36, -1.0), (0.42, -0.4), (0.34, 0.4), (0.14, 1.4), (0.05, 2.1), (0, 2.1)], "copper", 18)
    k.lathe((0, 0.12, -1.02), "z", [(0, -0.42), (0.2, -0.3), (0.27, 0.0), (0.2, 0.3)], "aether", 14)
    for z in (-0.55, 0.05, 0.6):
        r = 0.44 - abs(z + 0.3) * 0.08
        k.lathe((0, 0, z), "z", [(r - 0.03, -0.05), (r + 0.02, 0), (r - 0.03, 0.05)], "brass", 18)
    for s in (-1, 1):
        k.poly([(0, 1.7), (s * 0.9, 2.5), (s * 0.75, 2.05), (s * 0.1, 1.3)], 0.03, "verdigris", "y", (0, 0.02, 0), 0.005)
    body = k.finish("thopter")
    k = Kit(ms)
    k.poly([(0, -0.4), (1.2, -0.62), (2.7, -0.42), (3.5, 0.05), (2.8, 0.18), (2.2, 0.5), (1.5, 0.42), (0.9, 0.72), (0, 0.55)], 0.02, "verdigris", "y", (0, 0, 0), 0)
    for a in ((3.5, 0.05), (2.8, 0.18), (2.2, 0.5), (0.9, 0.7)):
        k.tube([(0, 0.02, -0.3), (a[0] * 0.55, 0.05, a[1] * 0.5 - 0.42), (a[0], 0.02, a[1])], 0.022, "brass", 5)
    k.tube([(0, 0.02, -0.4), (1.2, 0.03, -0.62), (2.7, 0.03, -0.42), (3.5, 0.02, 0.05)], 0.04, "copper", 6)
    return [body, k.finish("thopter_wing")]


def build_models():
    reset()
    ms = bmats()
    out = []
    for n in TOWERS:
        out += [building(n, ms, False), building(n, ms, True)]
    out += [lamp(ms), pipe_arch(ms, 13.2), gantry(ms, 13.0), spire(ms), *thopter(ms)]
    for ob in out:
        for o in out:
            o.hide_render = o is not ob
        bake_ao(ob, 12, 3.0)
        print(ob.name, sum(len(p.vertices) - 2 for p in ob.data.polygons), "tris")
    for o in out:
        o.hide_render = False
    export(os.path.join(OUT, "city.glb"), out)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    what = sys.argv[1:] or ["facade_a", "facade_b", "shop", "models"]
    for w in what:
        if w == "facade_a":
            bake_tile("facade_a", facade_a, TILE_W, TILE_H, (1024, 1024))
        elif w == "facade_b":
            bake_tile("facade_b", facade_b, TILE_W, TILE_H, (1024, 1024))
        elif w == "shop":
            bake_tile("shop", shop, TILE_W, SHOP_H, (1024, 512))
        elif w == "models":
            build_models()
