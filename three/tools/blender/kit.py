"""Shared helpers for the Blender asset scripts (run with plain python3 and `pip install bpy`).

Models are written in the game's coordinates (x right, y up, the car's nose towards -z) and
converted to Blender's (z up) on the way in; the glTF exporter turns them back.
"""
import math

import bpy  # must come first: it provides bmesh and mathutils
import bmesh
from mathutils import Matrix, Vector


def G(x, y, z):
    """Game coordinates -> Blender coordinates."""
    return Vector((x, -z, y))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 24
    return sc


def material(name, color=(0.8, 0.8, 0.8), metallic=0.0, rough=0.5, emit=None, strength=1.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    m.diffuse_color = (*color, 1)
    return m


def obj_from_bm(bm, name, mats=()):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    for m in mats:
        me.materials.append(m)
    return ob


def active(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear()
    ob.data = me
    return ob


def join(obs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def smooth(ob, deg=35):
    active(ob)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(deg))


class Kit:
    """Collects simple bevelled parts into one bmesh, each with a material slot."""

    def __init__(self, mats):
        self.mats = list(mats)
        self.idx = {m.name: i for i, m in enumerate(self.mats)}
        self.bm = bmesh.new()

    def _add(self, bm, mat):
        if all(e.is_manifold for e in bm.edges) and bm.calc_volume(signed=True) < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        for f in bm.faces:
            f.material_index = self.idx[mat]
            f.smooth = True
        me = bpy.data.meshes.new("tmp")
        bm.to_mesh(me)
        bm.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)

    def box(self, c, size, mat, bevel=0.01, rot=(0, 0, 0), taper=1.0, segs=2):
        """Box at c (game coords); taper scales the top face; rot = degrees about game x, y, z."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        sx, sy, sz = size
        for v in bm.verts:
            x, y, z = v.co.x, v.co.z, -v.co.y
            k = taper if y > 0 else 1.0
            v.co = Vector((x * sx * k, y * sy, z * sz * k))
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size) * 0.45), segments=segs, affect="EDGES", profile=0.6)
        self._place(bm, c, rot)
        self._add(bm, mat)

    def _place(self, bm, c, rot):
        r = (Matrix.Rotation(math.radians(rot[1]), 3, "Y") @ Matrix.Rotation(math.radians(rot[0]), 3, "X")
             @ Matrix.Rotation(math.radians(rot[2]), 3, "Z"))
        for v in bm.verts:
            p = r @ v.co
            v.co = G(p.x + c[0], p.y + c[1], p.z + c[2])

    def lathe(self, c, axis, prof, mat, segs=32, rot=(0, 0, 0), closed=False, arc=360.0):
        """Turns the profile [(radius, along axis)] round `axis` ('x', 'y', 'z')."""
        bm = bmesh.new()
        rings = []
        full = arc >= 359.9
        n = segs if full else segs + 1
        for r, a in prof:
            ring = []
            for i in range(n):
                t = math.radians(arc) * i / segs
                u, w = math.cos(t) * r, math.sin(t) * r
                p = {"x": (a, u, w), "y": (u, a, w), "z": (u, w, a)}[axis]
                ring.append(bm.verts.new(p))
            rings.append(ring)
        m = len(rings)
        for j in range(m if closed else m - 1):
            a, b = rings[j], rings[(j + 1) % m]
            for i in range(segs):
                k = (i + 1) % n
                bm.faces.new((a[i], a[k], b[k], b[i]))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bm.normal_update()
        self._place(bm, c, rot)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._add(bm, mat)

    def tube(self, pts, r, mat, segs=10, closed=False):
        """Round tube through game-space points; r is a number or one radius per point."""
        bm = bmesh.new()
        P = [Vector(p) for p in pts]
        n = len(P)
        rings = []
        up = None
        for i, p in enumerate(P):
            a = P[(i - 1) % n] if closed or i > 0 else p
            b = P[(i + 1) % n] if closed or i < n - 1 else p
            t = (b - a).normalized()
            if up is None:
                up = Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))
            s = t.cross(up).normalized()
            up = s.cross(t).normalized()
            rr = r[i] if isinstance(r, (list, tuple)) else r
            rings.append([bm.verts.new(p + (s * math.cos(q) + up * math.sin(q)) * rr)
                          for q in (math.tau * k / segs for k in range(segs))])
        for i in range(n if closed else n - 1):
            a, b = rings[i], rings[(i + 1) % n]
            for k in range(segs):
                bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
        if not closed:
            bm.faces.new(rings[0])
            bm.faces.new(rings[-1])
        self._place(bm, (0, 0, 0), (0, 0, 0))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._add(bm, mat)

    def poly(self, pts, thick, mat, axis="x", c=(0, 0, 0), bevel=0.008, rot=(0, 0, 0)):
        """Flat plate: outline points extruded along `axis`. For 'x' the points are (z, y)."""
        bm = bmesh.new()
        h = thick / 2

        def at(p, o):
            return {"x": (o, p[1], p[0]), "y": (p[0], o, p[1]), "z": (p[0], p[1], o)}[axis]
        a = [bm.verts.new(at(p, -h)) for p in pts]
        b = [bm.verts.new(at(p, h)) for p in pts]
        n = len(pts)
        bm.faces.new(a)
        bm.faces.new(b)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, thick * 0.4), segments=2, affect="EDGES")
        self._place(bm, c, rot)
        self._add(bm, mat)

    def finish(self, name, deg=38):
        ob = obj_from_bm(self.bm, name, self.mats)
        smooth(ob, deg)
        return ob


def bake_ao(ob, samples=48, distance=1.0, name="Color"):
    """Bakes ambient occlusion into the vertex colours."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = distance
    me = ob.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    ca = me.color_attributes.new(name, "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = 0
    active(ob)
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")


def export(path, obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                              export_apply=False, export_animations=False, export_vertex_color="ACTIVE",
                              export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True)
