"""Models the racing cars in Blender: python3 tools/blender/cars.py [--render] [name ...]

Each body is a control cage (stations along the car, eight points from the floor round to the roof
line) smoothed by subdivision, with cut wheel arches, recessed glass and grilles, panel gaps, and
the team's own parts on top. Ambient occlusion is baked into the vertex colours. Writes
build/raw/car_<name>.glb with nodes body_hi, body_lo and wheel; --render saves a studio picture.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402  (first: it provides bmesh and mathutils)
import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402

from kit import G, Kit, active, apply_mods, bake_ao, export, join, material, obj_from_bm, reset, smooth  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "build", "raw")
WHEEL_R = 0.42

# stations: z, floor y, then (x, y) of: sill, lower side, shoulder, fender top, glass base, roof rail; roof centre y
WEDGE = [
    (-2.34, 0.25, (0.55, 0.24), (0.78, 0.30), (0.84, 0.42), (0.76, 0.50), (0.52, 0.53), (0.26, 0.545), 0.55),
    (-2.08, 0.15, (0.80, 0.15), (0.95, 0.28), (0.985, 0.50), (0.86, 0.64), (0.60, 0.61), (0.30, 0.61), 0.615),
    (-1.78, 0.13, (0.86, 0.13), (0.99, 0.30), (1.02, 0.62), (0.88, 0.79), (0.64, 0.68), (0.34, 0.665), 0.67),
    (-1.40, 0.13, (0.88, 0.13), (1.00, 0.32), (1.03, 0.68), (0.88, 0.86), (0.66, 0.74), (0.38, 0.72), 0.725),
    (-1.02, 0.13, (0.88, 0.13), (0.97, 0.30), (1.01, 0.64), (0.88, 0.82), (0.72, 0.78), (0.46, 0.775), 0.785),
    (-0.72, 0.13, (0.88, 0.13), (0.90, 0.30), (0.97, 0.63), (0.88, 0.81), (0.78, 0.82), (0.66, 0.835), 0.87),
    (0.10, 0.13, (0.88, 0.13), (0.88, 0.30), (0.96, 0.66), (0.89, 0.83), (0.78, 0.86), (0.56, 1.13), 1.175),
    (0.58, 0.13, (0.90, 0.13), (0.91, 0.32), (1.00, 0.70), (0.93, 0.88), (0.78, 0.89), (0.55, 1.135), 1.18),
    (1.00, 0.13, (0.92, 0.13), (1.00, 0.34), (1.06, 0.74), (0.97, 0.96), (0.75, 0.95), (0.50, 1.06), 1.10),
    (1.42, 0.14, (0.93, 0.14), (1.05, 0.36), (1.09, 0.76), (0.98, 0.99), (0.72, 0.96), (0.46, 0.99), 1.01),
    (1.90, 0.20, (0.92, 0.20), (1.04, 0.38), (1.08, 0.74), (0.96, 0.93), (0.70, 0.94), (0.42, 0.95), 0.955),
    (2.26, 0.34, (0.84, 0.34), (0.98, 0.46), (1.03, 0.70), (0.93, 0.85), (0.68, 0.895), (0.40, 0.91), 0.915),
]

# a boxy war rig and a flat-decked buggy, in the same layout
RIG = [
    (-2.30, 0.34, (0.74, 0.34), (0.88, 0.40), (0.92, 0.62), (0.90, 0.80), (0.62, 0.86), (0.32, 0.875), 0.88),
    (-2.12, 0.28, (0.86, 0.28), (0.98, 0.36), (1.02, 0.66), (0.97, 0.90), (0.66, 0.955), (0.34, 0.965), 0.97),
    (-1.80, 0.26, (0.90, 0.26), (1.02, 0.38), (1.06, 0.72), (1.00, 0.98), (0.68, 0.99), (0.36, 1.00), 1.005),
    (-1.40, 0.26, (0.90, 0.26), (1.02, 0.40), (1.07, 0.74), (1.01, 1.00), (0.70, 1.01), (0.38, 1.02), 1.025),
    (-1.00, 0.26, (0.90, 0.26), (0.99, 0.40), (1.04, 0.72), (0.98, 0.98), (0.76, 1.03), (0.50, 1.045), 1.05),
    (-0.78, 0.26, (0.90, 0.26), (0.94, 0.40), (1.00, 0.72), (0.96, 0.98), (0.86, 1.04), (0.74, 1.07), 1.08),
    (-0.30, 0.26, (0.90, 0.26), (0.93, 0.40), (0.99, 0.74), (0.96, 1.00), (0.87, 1.05), (0.72, 1.55), 1.59),
    (0.62, 0.26, (0.92, 0.26), (0.94, 0.42), (1.01, 0.76), (0.97, 1.02), (0.87, 1.06), (0.72, 1.58), 1.62),
    (1.02, 0.26, (0.92, 0.26), (1.01, 0.42), (1.06, 0.78), (1.00, 1.04), (0.85, 1.08), (0.70, 1.45), 1.48),
    (1.42, 0.27, (0.92, 0.27), (1.04, 0.42), (1.09, 0.78), (1.02, 1.05), (0.80, 1.07), (0.62, 1.10), 1.11),
    (1.90, 0.30, (0.92, 0.30), (1.03, 0.44), (1.08, 0.78), (1.00, 1.03), (0.78, 1.05), (0.60, 1.07), 1.075),
    (2.24, 0.38, (0.88, 0.38), (1.00, 0.50), (1.05, 0.76), (0.97, 0.98), (0.76, 1.01), (0.58, 1.03), 1.035),
]
BUGGY = [(s[0], s[1], *[(x * 0.96, min(y, 0.74 + (y - 0.74) * 0.12)) for x, y in s[2:8]], min(s[8], 0.74 + (s[8] - 0.74) * 0.12)) for s in WEDGE]


def shape(st, w=1.0, h=1.0, nose=0.0, roof=1.0, cabin=1.0):
    """A variation of a station table: narrower, lower, longer nose, lower or narrower cabin."""
    out = []
    for s in st:
        z = s[0] - (nose * max(0.0, (-1.4 - s[0]) / 0.94))
        pts = []
        for i, (x, y) in enumerate(s[2:8]):
            yy = y if y < 0.8 else 0.8 + (y - 0.8) * roof
            pts.append((x * w * (cabin if i == 5 else 1.0), 0.13 + (yy - 0.13) * h))
        yc = s[8] if s[8] < 0.8 else 0.8 + (s[8] - 0.8) * roof
        out.append((z, s[1], *pts, 0.13 + (yc - 0.13) * h))
    return out


CARS = {
    "wedge": {"st": WEDGE, "paint": (0.62, 0.02, 0.01), "trim": (0.8, 0.78, 0.72), "glow": (1.0, 0.4, 0.08)},
    "spike": {"st": shape(WEDGE, 0.98, 0.93, 0.2, 0.86, 0.94), "paint": (0.02, 0.012, 0.035), "trim": (0.25, 0.03, 0.4), "glow": (0.65, 0.15, 1.0)},
    "ramjet": {"st": shape(WEDGE, 0.84, 0.95, 0.12, 0.98, 0.92), "paint": (0.012, 0.03, 0.32), "trim": (0.75, 0.3, 0.1), "glow": (0.15, 0.75, 1.0)},
    "chariot": {"st": shape(WEDGE, 0.97, 1.02, 0.05, 0.92, 0.9), "paint": (0.72, 0.42, 0.05), "trim": (0.02, 0.06, 0.35), "glow": (1.0, 0.7, 0.25)},
    "pod": {"st": shape(WEDGE, 0.95, 1.08, 0.0, 1.12, 1.05), "paint": (0.42, 0.25, 0.08), "trim": (0.03, 0.2, 0.18), "glow": (0.2, 1.0, 0.6)},
    "rocket": {"st": BUGGY, "paint": (0.06, 0.25, 0.02), "trim": (0.6, 0.04, 0.02), "glow": (1.0, 0.35, 0.06), "open": True},
    "fin": {"st": shape(WEDGE, 0.97, 0.98, 0.16, 0.94, 0.96), "paint": (0.01, 0.16, 0.36), "trim": (0.75, 0.85, 0.9), "glow": (0.15, 0.9, 1.0)},
    "rig": {"st": RIG, "paint": (0.3, 0.08, 0.025), "trim": (0.6, 0.45, 0.2), "glow": (1.0, 0.45, 0.1)},
}
WHEELS = {
    "wedge": [(0.86, -1.40, 0.35), (0.90, 1.42, 0.395)],
    "spike": [(0.85, -1.40, 0.36), (0.89, 1.42, 0.385)],
    "ramjet": [(0.71, -1.40, 0.36), (0.74, 1.42, 0.385)],
    "chariot": [(0.84, -1.40, 0.36), (0.88, 1.42, 0.40)],
    "pod": [(0.83, -1.40, 0.36), (0.86, 1.42, 0.39)],
    "rocket": [(0.84, -1.40, 0.36), (0.88, 1.42, 0.42)],
    "fin": [(0.84, -1.40, 0.35), (0.88, 1.42, 0.39)],
    "rig": [(0.87, -1.40, 0.44), (0.89, 1.42, 0.45)],
}
NAMES = ["paint", "trim", "glass", "black", "gap", "headlight", "taillight", "metal", "glow", "carbon", "tyre", "skin", "bone"]


def mats(spec):
    return [material("paint", spec["paint"], 0.4, 0.25), material("trim", spec["trim"], 0.6, 0.3),
            material("glass", (0.01, 0.012, 0.018), 0.0, 0.03), material("black", (0.008, 0.008, 0.01), 0.0, 0.6),
            material("gap", (0.003, 0.003, 0.003), 0.0, 0.9), material("headlight", (1, 1, 1), 0, 0.2, (1.0, 0.93, 0.8), 14),
            material("taillight", (0.5, 0, 0), 0, 0.2, (1.0, 0.03, 0.015), 9), material("metal", (0.55, 0.55, 0.58), 1.0, 0.25),
            material("glow", (0.1, 0.1, 0.1), 0, 0.3, spec["glow"], 12), material("carbon", (0.015, 0.015, 0.018), 0.2, 0.35),
            material("tyre", (0.012, 0.012, 0.013), 0.0, 0.8),
            material("skin", (0.12, 0.26, 0.05), 0.0, 0.55), material("bone", (0.78, 0.74, 0.62), 0.0, 0.4)]


def cage(st):
    """The control mesh: material and crease per face and edge. Station letters: 0 nose .. 11 tail."""
    M = {n: i for i, n in enumerate(NAMES)}
    bm = bmesh.new()
    crease = bm.edges.layers.float.new("crease_edge")
    seam = bm.edges.layers.float.new("gapline")
    grid = {}
    for side in (1, -1):
        for i, s in enumerate(st):
            for j in range(8):
                x, y = (0, s[1]) if j == 0 else ((0, s[8]) if j == 7 else s[j + 1])
                if x == 0 and side == -1:
                    grid[side, i, j] = grid[1, i, j]
                else:
                    grid[side, i, j] = bm.verts.new(G(x * side, y, s[0]))
    n = len(st)

    def face(vs, mat, side):
        f = bm.faces.new(vs if side == 1 else vs[::-1])
        f.material_index = M[mat]
        return f

    for side in (1, -1):
        g = lambda i, j: grid[side, i, j]  # noqa: E731
        for i in range(n - 1):
            for j in range(7):
                mat = "paint"
                if j == 0:
                    mat = "black"
                elif i == 5 and j in (5, 6):
                    mat = "glass"           # windscreen and front quarter light
                elif i == 6 and j == 5:
                    mat = "glass"           # side window
                elif i in (7, 8) and j == 6:
                    mat = "glass"           # rear window over the engine
                elif i == 7 and j == 3:
                    mat = "black"           # intake behind the door
                elif i == 0 and j == 3:
                    mat = "headlight"
                elif j == 1 and 4 <= i <= 7:
                    mat = "carbon"          # side skirt
                face((g(i, j), g(i + 1, j), g(i + 1, j + 1), g(i, j + 1)), mat, side)
        # nose and tail caps: rows from the floor to the deck
        for i, table in ((0, {1: "black", 2: "black", 3: "paint", 4: "paint", 5: "paint"}),
                         (n - 1, {1: "black", 2: "black", 3: "black", 4: "paint", 5: "paint"})):
            c = {}
            for j in range(1, 7):
                key = (0, i, j)
                if key not in grid:
                    grid[key] = bm.verts.new(G(0, g(i, j).co.z, st[i][0] - (0.05 if i == 0 else -0.03)))
                c[j] = grid[key]
            c[0], c[7] = g(i, 0), g(i, 7)
            flip = side if i == 0 else -side
            for j in range(7):
                mat = table.get(j, "paint" if j == 6 else "black")
                if j == 0:
                    vs = (g(i, 0), g(i, 1), c[1])
                elif j == 6:
                    vs = (g(i, 6), g(i, 7), c[6])
                else:
                    vs = (g(i, j), g(i, j + 1), c[j + 1], c[j])
                face(vs, mat, flip)
    bm.edges.ensure_lookup_table()

    def edge(a, b, cr=None, gap=False):
        e = bm.edges.get((a, b))
        if e is None:
            return
        if cr is not None:
            e[crease] = cr
        if gap:
            e[seam] = 1.0

    for side in (1, -1):
        g = lambda i, j: grid[side, i, j]  # noqa: E731
        for i in range(n - 1):
            edge(g(i, 1), g(i + 1, 1), 0.7)
            edge(g(i, 3), g(i + 1, 3), 0.55)
            edge(g(i, 4), g(i + 1, 4), 0.25)
            if 4 <= i <= 8:
                edge(g(i, 5), g(i + 1, 5), 0.8)
                edge(g(i, 6), g(i + 1, 6), 0.45)
        for j in range(7):
            edge(g(n - 1, j), g(n - 1, j + 1), 0.75)
            edge(g(0, j), g(0, j + 1), 0.35)
            if j >= 5:
                edge(g(5, j), g(5, j + 1), 0.8)
                edge(g(6, j), g(6, j + 1), 0.4)
                edge(g(7, j), g(7, j + 1), 0.4)
        # panel gaps: door, bonnet, engine cover
        for j in (2, 3, 4):
            edge(g(5, j), g(5, j + 1), gap=True)
            edge(g(7, j), g(7, j + 1), gap=True)
        for i in (5, 6):
            edge(g(i, 2), g(i + 1, 2), gap=True)
        for i in (1, 2, 3, 4):
            edge(g(i, 5), g(i + 1, 5), gap=True)
        for j in (5, 6):
            edge(g(1, j), g(1, j + 1), gap=True)
        for i in (9, 10):
            edge(g(i, 5), g(i + 1, 5), gap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def body(spec, wheels, level, ms):
    M = {n: i for i, n in enumerate(NAMES)}
    ob = obj_from_bm(cage(spec["st"]), "body", ms)
    if spec.get("open"):
        for p in ob.data.polygons:
            if p.material_index == M["glass"]:
                p.material_index = M["paint"]
    md = ob.modifiers.new("s", "SUBSURF")
    md.levels = md.render_levels = level
    apply_mods(ob)
    # wheel arches, cut while the shell is still one closed surface
    cb = Kit(ms)
    for x, z, r in wheels:
        for s in (1, -1):
            cb.lathe((s * 0.92, r + 0.01, z), "x", [(0, -0.34), (r + 0.05, -0.34), (r + 0.05, 0.5), (0, 0.5)], "black", 48 if level >= 3 else 28)
    cut = cb.finish("cut")
    md = ob.modifiers.new("b", "BOOLEAN")
    md.object = cut
    md.operation = "DIFFERENCE"
    md.solver = "EXACT"
    apply_mods(ob)
    bpy.data.objects.remove(cut)
    if not any(abs(p.center.x) < 0.75 and p.material_index == M["black"] and p.normal.z < 0.2 and p.center.z > 0.6 for p in ob.data.polygons):
        print("WARNING: the wheel arches of this car were not cut")
    # the gap marks do not survive as whole edges: find them again from the layer's values
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    lay = bm.edges.layers.float.get("gapline")
    if lay and level >= 3:
        es = [e for e in bm.edges if e[lay] > 0.99]
        r = bmesh.ops.bevel(bm, geom=es, offset=0.0065, segments=2, affect="EDGES", material=M["gap"], profile=0.5)
        inner = [v for v in r["verts"] if v.is_valid and all(f.material_index == M["gap"] for f in v.link_faces)]
        bm.normal_update()
        for v in inner:
            v.co -= v.normal * 0.014
    # recess the glass, grilles and lamps, with a dark seal round each
    for mat, thick, depth in (("glass", 0.014, -0.006), ("black", 0.012, -0.03), ("headlight", 0.012, -0.012)):
        fs = [f for f in bm.faces if f.material_index == M[mat] and (mat != "black" or f.normal.z > -0.3)]
        if not fs:
            continue
        r = bmesh.ops.inset_region(bm, faces=fs, thickness=thick, depth=depth, use_boundary=True, use_even_offset=True)
        for f in r["faces"]:
            f.material_index = M["black"]
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(ob.data)
    bm.free()
    smooth(ob, 40)
    return ob


def wheel(ms, hi):
    """One wheel round the x axis, outer face towards +x."""
    k = Kit(ms)
    seg = 56 if hi else 28
    r = WHEEL_R
    k.lathe((0, 0, 0), "x", [(0.285, -0.135), (0.33, -0.155), (r - 0.035, -0.158), (r - 0.008, -0.135), (r, -0.10), (r, -0.05), (r - 0.008, -0.047), (r - 0.008, -0.037),
                             (r, -0.034), (r, 0.034), (r - 0.008, 0.037), (r - 0.008, 0.047), (r, 0.05), (r, 0.10), (r - 0.008, 0.135), (r - 0.035, 0.158),
                             (0.33, 0.155), (0.30, 0.142), (0.285, 0.135)], "tyre", seg)
    # rim barrel and lip
    k.lathe((0, 0, 0), "x", [(0.30, 0.140), (0.305, 0.150), (0.295, 0.153), (0.282, 0.14), (0.27, 0.10), (0.255, 0.02), (0.255, -0.13), (0.285, -0.136)], "trim", seg)
    k.lathe((0, 0, 0), "x", [(0, 0.03), (0.2, 0.03), (0.2, 0.012), (0, 0.012)], "metal", seg)   # brake disc
    k.lathe((0, 0, 0), "x", [(0, -0.02), (0.256, -0.02)], "black", seg)
    k.lathe((0, 0, 0), "x", [(0, 0.128), (0.032, 0.126), (0.045, 0.115), (0.062, 0.09), (0.062, 0.04)], "metal", 24 if hi else 12)
    n = 10
    for i in range(n):
        a = math.tau * i / n + (0.12 if i % 2 else -0.12)   # paired spokes
        rm = 0.165
        k.box((0.105, math.cos(a) * rm, math.sin(a) * rm), (0.028, 0.225, 0.03), "trim", 0.006 if hi else 0, (math.degrees(a), 0, 9))
    k.box((0.02, 0.15, 0.10), (0.07, 0.1, 0.13), "glow" if False else "paint", 0.015, (-35, 0, 0))   # caliper
    return k.finish("wheel_hi" if hi else "wheel_lo")


def spoiler(k, y, z, span, chord, mat, posts):
    """Rear wing with a curved section, end plates and swan-neck posts."""
    sec = []
    for i in range(9):
        t = i / 8
        sec.append(((t - 0.5) * chord, 0.05 * math.sin(math.pi * min(1, t * 1.15)) - t * -0.09 + 0.012))
    for i in range(8, -1, -1):
        t = i / 8
        sec.append(((t - 0.5) * chord, 0.028 * math.sin(math.pi * min(1, t * 1.15)) - t * -0.09 - 0.012))
    k.poly(sec, span, mat, "x", (0, y, z), 0.004)
    for s in (1, -1):
        k.poly([(-chord * 0.6, 0.12), (chord * 0.62, 0.17), (chord * 0.62, -0.1), (-chord * 0.3, -0.13)], 0.018, "carbon", "x", (s * span / 2, y, z), 0.005)
        k.poly([(-0.34, -posts), (-0.12, -posts), (0.02, 0.05), (-0.08, 0.10), (-0.22, 0.03)], 0.025, "carbon", "x", (s * span * 0.3, y, z), 0.006)


def rear(k, hw, zr, y0, ylamp, lamp_h=0.028, jets=True, mat_jet="glow"):
    """Tail: light bar with inner blades, mesh, diffuser with fins, twin aether exhausts."""
    k.box((0, ylamp, zr + 0.012), (hw * 1.86, lamp_h, 0.05), "taillight", 0.01)
    for s in (1, -1):
        for q in range(3):
            k.box((s * (hw * 0.72), ylamp - 0.052 - q * 0.034, zr + 0.004 - q * 0.004), (hw * (0.42 - q * 0.07), 0.013, 0.045), "taillight", 0.004, (0, 0, s * 5))
    for q in range(5):
        k.box((0, y0 + 0.17 + q * 0.035, zr - 0.008), (hw * 1.05, 0.009, 0.03), "metal" if q in (0, 4) else "carbon", 0.003)
    k.poly([(-0.55, 0.0), (0.08, 0.13), (0.08, 0.155), (-0.55, 0.02)], hw * 1.55, "carbon", "x", (0, y0 - 0.16, zr - 0.02), 0.004)
    for q in range(7):
        x = (q - 3) * hw * 0.235
        k.poly([(-0.42, 0.02), (0.1, 0.16), (0.1, 0.0), (-0.36, -0.05)], 0.014, "carbon", "x", (x, y0 - 0.16, zr - 0.02), 0.003)
    if jets:
        for s in (1, -1):
            c = (s * hw * 0.40, y0 + 0.085, zr - 0.02)
            k.lathe(c, "z", [(0.052, -0.12), (0.052, 0.05), (0.066, 0.065), (0.072, 0.055), (0.072, -0.12)], "metal", 28)
            k.lathe(c, "z", [(0, -0.02), (0.05, -0.02)], mat_jet, 20)


def common(k, hw, zf, w=1.0):
    """Splitter, skirts and mirrors."""
    k.poly([(-hw * 0.93, 0.12), (-hw * 0.7, -0.10), (-hw * 0.3, -0.16), (hw * 0.3, -0.16), (hw * 0.7, -0.10), (hw * 0.93, 0.12), (hw * 0.9, 0.3), (-hw * 0.9, 0.3)],
           0.022, "carbon", "y", (0, 0.115, zf), 0.006)
    for s in (1, -1):
        k.box((s * 0.915 * w, 0.115, 0.0), (0.12, 0.035, 1.75), "carbon", 0.012)
        k.poly([(-0.10, 0.0), (0.12, 0.0), (0.18, 0.15), (0.10, 0.16)], 0.014, "carbon", "x", (s * hw * 0.99, 0.12, zf + 0.42), 0.003, (0, s * -8, s * -14))
        # mirrors
        k.tube([(s * 0.80 * w, 0.84, -0.50), (s * 0.93 * w, 0.92, -0.52), (s * 1.0 * w, 0.93, -0.50)], 0.012, "carbon", 8)
        k.box((s * 1.03 * w, 0.945, -0.49), (0.17, 0.085, 0.09), "paint", 0.03, (0, s * -10, 0), 1, 3)
        k.box((s * 1.03 * w, 0.945, -0.443), (0.135, 0.06, 0.012), "glass", 0.004, (0, s * -10, 0))


def parts(name, spec, ms):
    k = Kit(ms)
    if name == "wedge":
        common(k, 0.98, -2.26)
        rear(k, 1.0, 2.29, 0.34, 0.765)
        spoiler(k, 1.33, 2.12, 1.86, 0.40, "paint", 0.42)
        # roof scoop and twin trim stripes over the engine cover
        k.poly([(0.0, 0.0), (0.12, 0.075), (0.75, 0.02), (0.75, -0.06), (0, -0.05)], 0.34, "carbon", "x", (0, 1.165, 0.30), 0.02)
        k.box((0, 1.205, 0.36), (0.26, 0.045, 0.05), "gap", 0.008)
        for q in range(5):
            k.box((0, 1.055 - q * 0.018, 1.02 + q * 0.12), (0.62 - q * 0.03, 0.012, 0.075), "carbon", 0.004, (-16, 0, 0))
        k.box((0, 0.21, -2.42), (1.25, 0.012, 0.02), "glow", 0.004)
    elif name == "spike":
        common(k, 0.96, -2.46, 0.98)
        rear(k, 0.98, 2.29, 0.34, 0.72, 0.016)
        spoiler(k, 1.09, 2.2, 1.9, 0.30, "carbon", 0.30)
        # bone-like spines along the back and swept blades on the haunches
        for i in range(7):
            z = 0.35 + i * 0.27
            h = 0.30 * math.sin(math.pi * (i + 1.2) / 8.5) + 0.05
            y = 1.02 - i * 0.022
            k.poly([(-0.10, -0.06), (0.10, -0.06), (0.24, h), (0.05, h * 0.42)], 0.03, "trim", "x", (0, y, z), 0.008)
        for s in (1, -1):
            for i in range(4):
                z = 0.72 + i * 0.36
                k.poly([(-0.12, 0.0), (0.12, 0.0), (0.34, 0.26 - i * 0.02), (0.10, 0.13)], 0.028, "trim", "x", (s * 0.93, 0.86 - i * 0.005, z), 0.008, (0, s * 8, s * -28))
            k.box((s * 0.62, 0.36, -2.43), (0.44, 0.014, 0.05), "glow", 0.004, (0, s * -22, s * 12))
            k.box((s * 0.915, 0.142, 0.0), (0.13, 0.010, 1.7), "glow", 0.003)
    elif name == "ramjet":
        common(k, 0.84, -2.36, 0.86)
        rear(k, 0.84, 2.29, 0.34, 0.735, 0.022, False)
        for s in (1, -1):
            x = s * 1.12
            c = (x, 0.70, 0.18)
            # nacelle: turned skin, intake lip, spike and blades, nozzle petals
            k.lathe(c, "z", [(0.20, -1.42), (0.235, -1.50), (0.262, -1.44), (0.29, -1.2), (0.305, -0.6), (0.305, 0.9), (0.285, 1.5), (0.25, 1.86)], "trim", 48)
            for zz in (-0.95, 0.35, 1.28):
                k.lathe(c, "z", [(0.29, zz - 0.045), (0.322, zz - 0.035), (0.322, zz + 0.035), (0.29, zz + 0.045)], "metal", 48)
            k.lathe(c, "z", [(0.20, -1.42), (0.21, -1.1), (0.0, -1.1)], "gap", 32)
            k.lathe(c, "z", [(0, -1.62), (0.03, -1.55), (0.085, -1.32), (0.09, -1.1)], "metal", 24)
            k.lathe(c, "z", [(0.214, -1.475), (0.226, -1.487), (0.238, -1.475), (0.226, -1.463)], "glow", 40, closed=True)
            for q in range(12):
                a = math.tau * q / 12
                k.box((x + math.cos(a) * 0.14, 0.70 + math.sin(a) * 0.14, -1.06), (0.12, 0.012, 0.05), "metal", 0, (0, 0, math.degrees(a)))
            k.lathe(c, "z", [(0.25, 1.80), (0.262, 1.86), (0.215, 2.14), (0.20, 2.14), (0.235, 1.80)], "metal", 24)
            k.lathe(c, "z", [(0, 1.86), (0.21, 1.86)], "glow", 28)
            k.lathe(c, "z", [(0.13, 1.98), (0.15, 2.0), (0.13, 2.02)], "glow", 24)
            for z in (-0.55, 0.85):
                k.poly([(-0.20, -0.03), (0.20, -0.03), (0.14, 0.03), (-0.14, 0.03)], 0.34, "carbon", "x", (s * 0.90, 0.64, z), 0.01)
            k.poly([(-0.34, 0.0), (0.30, 0.0), (0.52, 0.42), (0.26, 0.42)], 0.03, "paint", "x", (x, 0.97, 1.5), 0.01, (0, 0, s * -12))
            k.poly([(0.20, 0.36), (0.50, 0.36), (0.52, 0.425), (0.26, 0.425)], 0.034, "trim", "x", (x, 0.97, 1.5), 0.005, (0, 0, s * -12))
            # copper filigree pipes from the engine cover to the jets
            k.tube([(s * 0.42, 0.93, 1.15), (s * 0.62, 1.03, 1.08), (s * 0.85, 1.02, 1.0), (s * 1.05, 0.97, 0.95)], 0.026, "trim", 10)
            k.tube([(s * 0.42, 0.91, 1.45), (s * 0.62, 1.02, 1.40), (s * 0.85, 1.02, 1.34), (s * 1.05, 0.97, 1.28)], 0.026, "trim", 10)
        for q in range(5):
            k.box((0, 1.01 - q * 0.016, 1.0 + q * 0.13), (0.5 - q * 0.02, 0.012, 0.08), "metal", 0.004, (-16, 0, 0))
        k.box((0, 0.885, 1.95), (0.08, 0.01, 0.55), "glow", 0.003)
        k.box((0, 0.2, -2.52), (0.95, 0.012, 0.02), "glow", 0.004)
    elif name == "chariot":
        # a sun disc over the tail, feathered wing plates along the flanks, a scarab on the nose
        common(k, 0.95, -2.30, 0.96)
        rear(k, 0.97, 2.29, 0.34, 0.80, 0.022, False)
        c = (0, 1.42, 1.95)
        k.lathe(c, "z", [(0, -0.05), (0.27, -0.045), (0.30, -0.02), (0.30, 0.02), (0.27, 0.045), (0, 0.05)], "paint", 48)
        k.lathe(c, "z", [(0.30, -0.028), (0.345, -0.032), (0.36, 0), (0.345, 0.032), (0.30, 0.028)], "trim", 48)
        k.lathe(c, "z", [(0.195, 0.052), (0.225, 0.062), (0.255, 0.052)], "glow", 48)
        k.lathe(c, "z", [(0.195, -0.052), (0.225, -0.062), (0.255, -0.052)], "glow", 48)
        for q in range(16):
            a = math.tau * q / 16
            ln = 0.21 if q % 2 == 0 else 0.13
            k.box((math.cos(a) * (0.36 + ln / 2), 1.42 + math.sin(a) * (0.36 + ln / 2), 1.95), (ln, 0.05, 0.03), "paint", 0.008, (0, 0, math.degrees(a)), 1.0)
        for s in (1, -1):
            k.tube([(s * 0.42, 0.95, 1.92), (s * 0.36, 1.12, 1.96), (s * 0.24, 1.22, 1.95)], 0.028, "trim", 10)
            for row in range(3):
                for q in range(5):
                    ln = 0.66 - row * 0.10 - q * 0.05
                    k.poly([(0, 0), (ln, 0.05), (ln + 0.08, 0.10), (ln - 0.05, 0.135), (0, 0.10)], 0.02, "trim" if (q + row) % 2 else "paint", "x",
                           (s * (1.01 + 0.012 * row), 0.42 + row * 0.115 + q * 0.012, -0.62 + q * 0.26), 0.006, (0, s * 3, s * -5))
            k.poly([(0, 0), (0.8, 0.16), (0.95, 0.42), (0.55, 0.32), (0, 0.10)], 0.028, "paint", "x", (s * 1.0, 0.92, 1.32), 0.008, (0, s * 6, s * -14))
            k.poly([(0.1, 0.05), (0.78, 0.19), (0.88, 0.36), (0.55, 0.28), (0.1, 0.09)], 0.034, "trim", "x", (s * 1.0, 0.92, 1.32), 0.006, (0, s * 6, s * -14))
            k.box((s * 0.16, 0.86, -1.1), (0.05, 0.02, 1.4), "trim", 0.006, (-6, 0, 0))
        k.lathe((0, 0.685, -1.86), "y", [(0.0, 0.055), (0.08, 0.045), (0.125, 0.015), (0.13, -0.02)], "trim", 28)
        k.box((0, 0.735, -1.86), (0.012, 0.02, 0.2), "glow", 0.004)
        k.lathe((0, 0.55, 2.30), "z", [(0.14, -0.1), (0.14, 0.04), (0.165, 0.07), (0.18, 0.05), (0.18, -0.1)], "metal", 36)
        k.lathe((0, 0.55, 2.30), "z", [(0, 0.0), (0.14, 0.0)], "glow", 32)
        for q in range(8):
            a = math.tau * q / 8
            k.box((math.cos(a) * 0.09, 0.55 + math.sin(a) * 0.09, 2.315), (0.12, 0.014, 0.03), "metal", 0, (0, 0, math.degrees(a)))
        k.box((0, 0.2, -2.42), (1.1, 0.012, 0.02), "glow", 0.004)
    elif name == "pod":
        # a lantern on wheels: brass hoops over the cabin, round lamps, boiler pipes and valves
        common(k, 0.93, -2.24, 0.95)
        rear(k, 0.95, 2.29, 0.34, 0.83, 0.020, False)
        for z, w, h in ((-0.62, 0.90, 0.99), (0.02, 0.90, 1.33), (0.62, 0.92, 1.36), (1.18, 0.94, 1.20), (1.72, 0.93, 1.07)):
            pts = []
            for q in range(25):
                a = math.pi * q / 24
                pts.append((math.cos(a) * (w + 0.10), 0.62 + abs(math.sin(a)) ** 0.8 * (h - 0.55), z))
            k.tube(pts, 0.026, "metal", 10)
            for s in (1, -1):
                k.lathe((s * (w + 0.10), 0.62, z), "x", [(0, 0.05), (0.05, 0.035), (0.06, 0), (0.05, -0.035), (0, -0.05)], "trim", 16)
        for s in (1, -1):
            k.tube([(s * 1.0, 0.62, -0.62), (s * 1.02, 0.62, 0.6), (s * 1.04, 0.62, 1.72)], 0.02, "metal", 8)
            k.lathe((s * 0.62, 0.72, -2.02), "z", [(0.0, -0.06), (0.125, -0.055), (0.13, 0.10)], "headlight", 32)
            k.lathe((s * 0.62, 0.72, -2.02), "z", [(0.125, -0.085), (0.15, -0.09), (0.165, -0.06), (0.16, 0.22), (0.10, 0.34)], "metal", 36)
            for q in range(3):
                x = s * (0.36 + q * 0.14)
                k.tube([(x, 1.08, 1.15), (x, 1.10, 1.45), (x, 0.98, 1.95), (x, 0.80, 2.26), (x, 0.60, 2.36)], 0.032, "metal" if q % 2 else "trim", 10)
            c = (s * 0.52, 0.55, 2.28)
            k.lathe(c, "z", [(0.085, -0.1), (0.085, 0.07), (0.105, 0.09), (0.115, 0.07), (0.115, -0.1)], "metal", 28)
            k.lathe(c, "z", [(0, 0.0), (0.085, 0.0)], "glow", 24)
        c = (0, 0.80, -1.72)
        k.lathe(c, "y", [(0.17, -0.03), (0.17, 0.03), (0.14, 0.05), (0.13, 0.05)], "metal", 36)
        k.lathe(c, "y", [(0, 0.13), (0.06, 0.12), (0.11, 0.085), (0.13, 0.04)], "glow", 28)
        for q in range(4):
            a = math.tau * (q + 0.5) / 4
            k.tube([(math.cos(a) * 0.15, 0.83, -1.72 + math.sin(a) * 0.15), (math.cos(a) * 0.12, 0.94, -1.72 + math.sin(a) * 0.12), (0, 0.985, -1.72)], 0.010, "metal", 6)
        # the gear that turns nothing in particular, but shines
        k.lathe((0, 1.08, 1.62), "y", [(0.10, -0.02), (0.20, -0.02), (0.20, 0.02), (0.10, 0.02)], "metal", 32, closed=True)
        for q in range(12):
            a = math.tau * q / 12
            k.box((math.cos(a) * 0.215, 1.08, 1.62 + math.sin(a) * 0.215), (0.05, 0.04, 0.045), "metal", 0.005, (0, -math.degrees(a), 0))
        k.box((0, 0.2, -2.38), (1.0, 0.012, 0.02), "glow", 0.004)
    elif name == "rocket":
        # a buggy that is mostly rocket, with its goblin hanging on
        common(k, 0.94, -2.26, 0.94)
        rear(k, 0.95, 2.29, 0.30, 0.70, 0.022, False)
        c = (0, 1.26, 0)
        k.lathe(c, "z", [(0.0, -2.62), (0.06, -2.56), (0.17, -2.38), (0.28, -2.14), (0.355, -1.86)], "bone", 48)
        k.lathe(c, "z", [(0.352, -1.86), (0.41, -1.5), (0.43, -1.0), (0.43, 1.5), (0.40, 1.9), (0.36, 2.05)], "trim", 48)
        k.lathe(c, "z", [(0.0, -2.72), (0.022, -2.70), (0.022, -2.55)], "metal", 12)
        for zz, mt in ((-1.86, "metal"), (-0.95, "metal"), (0.1, "metal"), (1.1, "metal"), (1.95, "metal")):
            r = 0.36 if zz < -1.5 else (0.385 if zz > 1.9 else 0.43)
            k.lathe(c, "z", [(r, zz - 0.045), (r + 0.024, zz - 0.035), (r + 0.024, zz + 0.035), (r, zz + 0.045)], mt, 48)
        for z0 in (-0.62, 0.44):
            k.lathe(c, "z", [(0.432, z0), (0.434, z0 + 0.01), (0.434, z0 + 0.20), (0.432, z0 + 0.21)], "bone", 48)
        k.lathe(c, "z", [(0.30, 2.0), (0.24, 2.10), (0.30, 2.28), (0.40, 2.50), (0.42, 2.50), (0.33, 2.28), (0.28, 2.10), (0.34, 2.0)], "metal", 40)
        k.lathe(c, "z", [(0, 2.20), (0.26, 2.20)], "glow", 32)
        for q in range(4):
            a = math.pi / 4 + math.pi / 2 * q
            k.poly([(0.0, 0.0), (0.72, 0.0), (0.98, 0.52), (0.60, 0.48)], 0.028, "paint", "x", (math.cos(a) * 0.41, 1.26 + math.sin(a) * 0.41, 1.12), 0.008, (0, 0, math.degrees(a) - 90))
        for z in (-1.35, -0.2, 0.95):
            for s in (1, -1):
                k.tube([(s * 0.70, 0.74, z - 0.12), (s * 0.52, 0.92, z), (s * 0.36, 1.03, z)], 0.032, "metal", 10)
                k.tube([(s * 0.70, 0.74, z + 0.14), (s * 0.52, 0.92, z)], 0.026, "metal", 10)
        for s in (1, -1):
            k.tube([(s * 0.8, 0.76, -0.8), (s * 0.86, 1.12, -0.6), (s * 0.86, 1.12, 0.5), (s * 0.8, 0.78, 0.9)], 0.028, "trim", 10)
            k.box((s * 0.62, 0.36, -2.40), (0.3, 0.014, 0.04), "glow", 0.004)
        # the rider: hood, long ears, goggles, both arms round the hull
        h = (0, 1.98, -0.30)
        k.lathe((0, 1.80, -0.12), "z", [(0.0, -0.22), (0.13, -0.18), (0.17, 0.0), (0.16, 0.2), (0.10, 0.34), (0, 0.38)], "carbon", 24, (16, 0, 0))
        k.lathe(h, "z", [(0, -0.17), (0.09, -0.15), (0.145, -0.06), (0.15, 0.04), (0.11, 0.13), (0, 0.17)], "skin", 24)
        k.lathe((0, 1.955, -0.49), "z", [(0, -0.10), (0.025, -0.07), (0.045, 0.04)], "skin", 12, (-14, 0, 0))
        for s in (1, -1):
            k.poly([(0, -0.045), (0.10, -0.02), (0.36, 0.10), (0.10, 0.075), (0, 0.05)], 0.03, "skin", "z", (s * 0.12, 2.0, -0.27), 0.008, (0, 0 if s > 0 else 180, 0))
            k.lathe((s * 0.062, 2.02, -0.44), "z", [(0, -0.018), (0.045, -0.012)], "glow", 16)
            k.lathe((s * 0.062, 2.02, -0.44), "z", [(0.044, -0.03), (0.06, -0.026), (0.062, 0.03)], "metal", 18)
            k.tube([(s * 0.13, 1.85, -0.22), (s * 0.32, 1.80, -0.36), (s * 0.40, 1.60, -0.48)], [0.05, 0.042, 0.036], "carbon", 10)
            k.lathe((s * 0.405, 1.57, -0.49), "y", [(0, -0.05), (0.045, -0.02), (0.045, 0.03), (0, 0.05)], "skin", 12)
            k.tube([(s * 0.08, 1.75, 0.15), (s * 0.34, 1.66, 0.22), (s * 0.44, 1.38, 0.42)], [0.06, 0.055, 0.05], "carbon", 10)
        k.lathe((0, 2.02, -0.30), "y", [(0.150, -0.02), (0.158, 0.0), (0.150, 0.02)], "carbon", 24)
        k.box((0, 0.2, -2.42), (1.1, 0.012, 0.02), "glow", 0.004)
    elif name == "fin":
        # shark: dorsal and tail fins, side fins, gills, teeth round the intake
        common(k, 0.95, -2.42, 0.97)
        rear(k, 0.97, 2.29, 0.34, 0.76, 0.020)
        k.poly([(0, 0), (0.95, -0.10), (1.02, 0.12), (1.10, 0.66), (0.92, 0.70), (0.62, 0.52), (0.28, 0.24)], 0.055, "paint", "x", (0, 1.08, 0.42), 0.022)
        k.poly([(0.80, 0.52), (1.07, 0.52), (1.10, 0.66), (0.92, 0.70)], 0.062, "trim", "x", (0, 1.08, 0.42), 0.012)
        for s in (1, -1):
            k.poly([(0, 0), (0.34, 0.0), (0.72, 0.62), (0.52, 0.60), (0.22, 0.34)], 0.045, "paint", "x", (s * 0.62, 0.88, 1.72), 0.016, (0, 0, s * -30))
            k.poly([(0.44, 0.44), (0.60, 0.44), (0.72, 0.62), (0.52, 0.60)], 0.052, "trim", "x", (s * 0.62, 0.88, 1.72), 0.008, (0, 0, s * -30))
            k.poly([(0, 0), (0.42, 0.0), (0.62, 0.36), (0.44, 0.34)], 0.035, "paint", "x", (s * 0.95, 0.42, -0.72), 0.012, (0, 0, s * -112))
            for q in range(4):
                k.poly([(0, 0), (0.035, 0.0), (0.10, 0.24), (0.065, 0.25)], 0.03, "gap", "x", (s * 0.975, 0.42, -0.86 + q * 0.105), 0.004, (0, 0, s * -4))
                k.poly([(0, 0), (0.014, 0.0), (0.08, 0.25), (0.065, 0.26)], 0.045, "trim", "x", (s * 0.978, 0.42, -0.825 + q * 0.105), 0.003, (0, 0, s * -4))
            k.box((s * 0.915, 0.142, 0.0), (0.12, 0.010, 1.6), "glow", 0.003)
        for q in range(11):
            x = (q - 5) * 0.118
            z = -2.50 + abs(x) * 0.22
            k.poly([(-0.05, 0.0), (0.05, 0.0), (0.0, -0.105)], 0.03, "bone", "z", (x, 0.445, z), 0.008)
            if q < 10:
                k.poly([(-0.045, 0.0), (0.045, 0.0), (0.0, 0.085)], 0.03, "bone", "z", (x + 0.059, 0.255, z - 0.01), 0.008)
        k.box((0, 0.2, -2.58), (0.9, 0.012, 0.02), "glow", 0.004)
    elif name == "rig":
        # war rig: spiked plough, roof cage and cargo, stacks, riveted plates
        k.poly([(-1.04, 0.0), (1.04, 0.0), (1.0, 0.42), (0.5, 0.50), (-0.5, 0.50), (-1.0, 0.42)], 0.07, "trim", "z", (0, 0.20, -2.46), 0.02, (-12, 0, 0))
        for q in range(7):
            x = (q - 3) * 0.30
            k.lathe((x, 0.44, -2.52), "z", [(0, -0.30), (0.022, -0.2), (0.058, 0.0)], "metal", 14)
        for s in (1, -1):
            k.tube([(s * 0.6, 0.42, -2.42), (s * 0.66, 0.40, -2.1)], 0.045, "carbon", 10)
            k.tube([(s * 0.78, 1.02, 1.62), (s * 0.80, 1.40, 1.70), (s * 0.80, 2.02, 1.80), (s * 0.80, 2.14, 1.92)], [0.075, 0.075, 0.075, 0.085], "metal", 18)
            k.lathe((s * 0.80, 1.62, 1.735), "y", [(0.10, -0.22), (0.112, -0.2), (0.112, 0.2), (0.10, 0.22)], "carbon", 24, (6, 0, 0))
            k.lathe((s * 0.80, 2.145, 1.925), "y", [(0, 0), (0.07, 0)], "glow", 18, (40, 0, 0))
            for q in range(4):
                k.box((s * 1.045, 0.56 + q * 0.11, 0.0), (0.045, 0.075, 1.65), "carbon" if q % 2 else "trim", 0.01, (0, 0, s * 3))
            for q in range(9):
                k.lathe((s * 1.075, 0.90, -0.76 + q * 0.19), "x", [(0, 0.02 * s), (0.018, 0.012 * s), (0.022, -0.01 * s)], "metal", 8)
            k.tube([(s * 0.70, 1.56, -0.35), (s * 0.78, 1.78, -0.28), (s * 0.78, 1.78, 0.98), (s * 0.70, 1.52, 1.02)], 0.028, "metal", 10)
            k.tube([(s * 0.92, 0.98, -0.72), (s * 0.80, 1.60, -0.28)], 0.026, "metal", 8)
            k.box((s * 0.915, 0.255, 0.0), (0.16, 0.05, 1.75), "carbon", 0.012)
            k.tube([(s * 0.96, 1.02, -0.62), (s * 1.10, 1.12, -0.66)], 0.014, "carbon", 8)
            k.box((s * 1.14, 1.16, -0.66), (0.05, 0.22, 0.14), "paint", 0.02)
            k.lathe((s * 0.42, 1.80, -0.36), "z", [(0, -0.05), (0.075, -0.045)], "headlight", 20)
            k.lathe((s * 0.42, 1.80, -0.36), "z", [(0.074, -0.07), (0.092, -0.06), (0.08, 0.05), (0, 0.07)], "carbon", 20)
        for z in (-0.28, 0.14, 0.56, 0.98):
            k.tube([(-0.78, 1.78, z), (0.78, 1.78, z)], 0.022, "metal", 8)
        k.box((0.22, 1.90, 0.40), (0.62, 0.22, 0.52), "carbon", 0.02)
        k.box((-0.36, 1.88, 0.30), (0.40, 0.18, 0.34), "trim", 0.03)
        k.lathe((-0.34, 1.90, 0.78), "x", [(0, -0.22), (0.10, -0.2), (0.10, 0.2), (0, 0.22)], "paint", 18)
        rear(k, 0.98, 2.28, 0.42, 0.90, 0.030, False)
        # the spare wheel on the tail
        k.lathe((0, 0.98, 2.40), "z", [(0.20, -0.09), (0.30, -0.10), (0.36, -0.06), (0.37, 0.0), (0.36, 0.06), (0.30, 0.10), (0.20, 0.09)], "tyre", 32)
        k.lathe((0, 0.98, 2.40), "z", [(0, 0.05), (0.08, 0.06), (0.20, 0.03)], "trim", 24)
        k.box((0, 0.235, -2.40), (1.2, 0.014, 0.02), "glow", 0.004)
    return k.finish("parts")


def build(name, render):
    reset()
    spec = CARS[name]
    ms = mats(spec)
    out = []
    for level, tag in ((3, "body_hi"), (2, "body_lo")):
        b = body(spec, WHEELS[name], level, ms)
        ob = join([b, parts(name, spec, ms)], tag)
        if tag == "body_lo":
            md = ob.modifiers.new("d", "DECIMATE")
            md.ratio = 0.45
            apply_mods(ob)
        out.append(ob)
    for hi in (True, False):
        out.append(wheel(ms, hi))
    # ambient occlusion against the ground and the car itself, one object at a time
    bpy.ops.mesh.primitive_plane_add(size=30)
    ground = bpy.context.object
    for ob in out:
        for o in out:
            o.hide_render = o is not ob
        ground.hide_render = ob.name.startswith("wheel")
        bake_ao(ob, 40, 0.9)
    for o in out:
        o.hide_render = False
        print(name, o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), "tris")
    export(os.path.join(OUT, f"car_{name}.glb"), out)
    if render:
        studio(name, out, ground, ms)


def studio(name, out, ground, ms):
    """A quick look at the model: soft boxes on a dark floor, front and rear three-quarter views."""
    sc = bpy.context.scene
    hi, lo, wh, whl = out
    lo.hide_render = whl.hide_render = wh.hide_render = True
    for x, z, r in WHEELS[name]:
        for s in (1, -1):
            w = bpy.data.objects.new("w", wh.data)
            bpy.context.collection.objects.link(w)
            w.location = G(s * x, r, z)
            w.scale = [r / WHEEL_R] * 3
            w.rotation_euler = (0, 0, 0 if s == 1 else math.pi)
    ground.data.materials.append(material("floor", (0.03, 0.03, 0.04), 0.0, 0.18))
    sc.world.use_nodes = True
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.05, 0.07, 0.14, 1)
    for loc, size, e, col in (((0, 0, 5), 4, 260, (1, 1, 1)), ((-5, 3, 2.5), 3, 260, (1, 0.6, 0.3)), ((5, -3, 2.5), 3, 260, (0.4, 0.7, 1)), ((0, -7, 2), 3, 160, (0.8, 0.9, 1))):
        ld = bpy.data.lights.new("l", "AREA")
        ld.size, ld.energy, ld.color = size, e, col
        lo_ = bpy.data.objects.new("l", ld)
        lo_.location = loc
        lo_.rotation_euler = (Vector((0, 0, 0.5)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        bpy.context.collection.objects.link(lo_)
    cd = bpy.data.cameras.new("c")
    cam = bpy.data.objects.new("c", cd)
    bpy.context.collection.objects.link(cam)
    sc.camera = cam
    cd.lens = 42
    sc.render.resolution_x, sc.render.resolution_y = 800, 450
    sc.cycles.samples = 32
    sc.cycles.use_denoising = False
    sc.view_settings.view_transform = "AgX"
    for tag, loc in (("front", G(-3.9, 1.6, -5.2)), ("rear", G(3.4, 1.9, 6.4)), ("side", G(5.6, 0.7, -2.4))):
        cam.location = loc
        cam.rotation_euler = (G(0, 0.5, 0) - loc).to_track_quat("-Z", "Y").to_euler()
        if "--side" in sys.argv and tag != "side":
            continue
        sc.render.filepath = os.path.join(OUT, f"{name}_{tag}.png")
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    for nm in args or CARS:
        build(nm, "--render" in sys.argv)
