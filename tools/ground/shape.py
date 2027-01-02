"""What the kits are built with: solid parts gathered into things, scans cut down to size, and the packing of both for the game.

Every object is named for what it is, and its materials for the surface the game gives them. Blender's z is up and the front of a thing is -y,
which is +z in the game. Corner colours: red is how worn an edge is, green a shade of its own for each part."""
import math, os, random, subprocess, tempfile
from pathlib import Path
import bpy
import bmesh  # bpy has to come first
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parents[1] / "apps/web/src/assets/battlefield"
RISE, T = 2.6, 1.5
bpy.ops.wm.read_factory_settings(use_empty=True)
rnd = random.Random(5)
MATS = {}


def mat(n):
    return MATS.setdefault(n, bpy.data.materials.get(n) or bpy.data.materials.new(n))


class Thing:
    """Parts gathered into one mesh."""
    def __init__(self, name):
        self.name, self.slots = name, []
        self.bm = bmesh.new()
        self.uv, self.col = self.bm.loops.layers.uv.new("UVMap"), self.bm.loops.layers.float_color.new("Col")
        THINGS.append(self)

    def take(self, b, m, move=Matrix(), worn=(), smooth=True, along=None):
        """Add a part. UVs are metres on whichever side a face looks to, unless it brings its `own`, as it may its colours."""
        if m not in self.slots:
            self.slots.append(m)
        k, shade, off, at = self.slots.index(m), rnd.random(), (rnd.random() * 3, rnd.random() * 3), {}
        worn, own = set(worn), b.loops.layers.uv.get("own")
        dye = b.loops.layers.float_color.get("own")
        for v in b.verts:
            at[v] = self.bm.verts.new(move @ v.co)
        for f in b.faces:
            try:
                g = self.bm.faces.new([at[v] for v in f.verts])
            except ValueError:
                continue
            g.material_index, g.smooth = k, smooth
            n = (move.to_3x3() @ f.normal).normalized()
            a = [abs(x) for x in n]
            for l, was in zip(g.loops, f.loops):
                p = l.vert.co
                u = (p.y, p.z) if a[0] > a[1] and a[0] > a[2] else (p.x, p.y) if a[2] > a[1] else (p.x, p.z)
                l[self.uv].uv = was[own].uv if own else (u[0] + off[0], u[1] + off[1])
                l[self.col] = was[dye] if dye else (1.0 if f in worn else 0.0, shade, 1, 1)
        b.free()
        return self

    def box(self, m, size, at=(0, 0, 0), bevel=0.012, rot=(0, 0, 0), taper=1.0):
        b = bmesh.new()
        bmesh.ops.create_cube(b, size=1)
        for v in b.verts:
            k = taper if v.co.z > 0 else 1
            v.co = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2]))
        worn = []
        if bevel:
            r = bmesh.ops.bevel(b, geom=b.edges[:], offset=min(bevel, min(size) * 0.45), segments=1, affect="EDGES", profile=0.6)
            worn = r["faces"]
        b.normal_update()
        R = Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
        return self.take(b, m, Matrix.Translation(at) @ R, worn)

    def cyl(self, m, r, h, at=(0, 0, 0), seg=20, axis="Z", bevel=0.008, top=None):
        b = bmesh.new()
        bmesh.ops.create_cone(b, cap_ends=True, segments=seg, radius1=r, radius2=r if top is None else top, depth=h)
        worn = []
        if bevel:
            rim = [e for e in b.edges if len(e.link_faces) == 2 and any(len(f.verts) > 4 for f in e.link_faces)]
            worn = bmesh.ops.bevel(b, geom=rim, offset=bevel, segments=1, affect="EDGES", profile=0.6)["faces"]
        b.normal_update()
        R = {"Z": Matrix(), "X": Matrix.Rotation(math.pi / 2, 4, "Y"), "Y": Matrix.Rotation(math.pi / 2, 4, "X")}[axis]
        return self.take(b, m, Matrix.Translation(at) @ R, worn)

    def ring(self, m, R, r, at, seg=32, axis="Z"):
        b = bmesh.new()
        for i in range(seg):
            for j in range(6):
                a, c = i / seg * math.tau, j / 6 * math.tau
                b.verts.new(((R + r * math.cos(c)) * math.cos(a), (R + r * math.cos(c)) * math.sin(a), r * math.sin(c)))
        b.verts.ensure_lookup_table()
        for i in range(seg):
            for j in range(6):
                p, q = (i + 1) % seg, (j + 1) % 6
                b.faces.new([b.verts[x] for x in (i * 6 + j, p * 6 + j, p * 6 + q, i * 6 + q)])
        b.normal_update()
        return self.take(b, m, Matrix.Translation(at))

    def pipe(self, m, pts, r, seg=10):
        """Straight runs with a ball at each bend."""
        for a, c in zip(pts, pts[1:]):
            a, c = Vector(a), Vector(c)
            b = bmesh.new()
            bmesh.ops.create_cone(b, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=(c - a).length)
            b.normal_update()
            self.take(b, m, Matrix.Translation((a + c) / 2) @ (c - a).to_track_quat("Z", "Y").to_matrix().to_4x4())
        for p in pts[1:-1]:
            b = bmesh.new()
            bmesh.ops.create_uvsphere(b, u_segments=seg, v_segments=6, radius=r * 1.02)
            b.normal_update()
            self.take(b, m, Matrix.Translation(p))
        return self

    def ribs(self, m, w, h, at, face=0, step=0.18, deep=0.035):
        """A corrugated sheet `w` by `h`, looking to -y and then turned by `face` about z."""
        b = bmesh.new()
        n = max(1, round(w / step))
        s, prof = w / n, []
        for i in range(n):
            x = -w / 2 + i * s
            prof += [(x, 0), (x + s * 0.3, 0), (x + s * 0.5, -deep), (x + s * 0.8, -deep)]
        prof.append((w / 2, 0))
        lo, hi = [b.verts.new((x, y, -h / 2)) for x, y in prof], [b.verts.new((x, y, h / 2)) for x, y in prof]
        for i in range(len(prof) - 1):
            b.faces.new((lo[i], lo[i + 1], hi[i + 1], hi[i]))
        b.normal_update()
        R = Matrix.Rotation(face, 4, "Z")
        return self.take(b, m, Matrix.Translation(R @ Vector(at)) @ R, smooth=False)

    def side(self, face, draw):
        """Draw something for the side at -y, and turn it to another."""
        was, n = self.bm, None
        t = Thing.__new__(Thing)
        t.name, t.slots, t.bm = "", self.slots, bmesh.new()
        t.uv, t.col = t.bm.loops.layers.uv.new("UVMap"), t.bm.loops.layers.float_color.new("Col")
        draw(t)
        me = bpy.data.meshes.new("tmp")
        t.bm.to_mesh(me); t.bm.free()
        me.transform(Matrix.Rotation(face, 4, "Z"))
        was.from_mesh(me)
        bpy.data.meshes.remove(me)
        return self

    def done(self):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me); self.bm.free()
        for s in self.slots:
            me.materials.append(mat(s))
        o = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(o)
        w = o.modifiers.new("n", "WEIGHTED_NORMAL")
        w.weight, w.keep_sharp = 100, True
        me.set_sharp_from_angle(angle=math.radians(50))
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.modifier_apply(modifier="n")
        o.select_set(False)


THINGS = []
Q = math.pi / 2


def bolts(t, xs, zs, y, r=0.016, m="bare"):
    for x in xs:
        for z in zs:
            t.cyl(m, r, 0.02, (x, y, z), 6, "Y", 0)


def louvre(t, w, h, x, y, z, n):
    t.box("dark", (w, 0.03, h), (x, y, z), 0.005)
    for i in range(n):
        t.box("bare", (w - 0.06, 0.045, 0.014), (x, y - 0.03, z - h / 2 + (i + 0.5) * h / n), 0, (0.6, 0, 0))
    for s in (-1, 1):
        t.box("trim2", (0.035, 0.07, h + 0.05), (x + s * w / 2, y - 0.012, z), 0.008)
        t.box("trim2", (w + 0.07, 0.07, 0.035), (x, y - 0.012, z + s * h / 2), 0.008)


def finish():
    """Close every thing, before any scans are added."""
    for x in THINGS:
        x.done()


# ---- scans, cut down
def scan(key, name, tris, sink=0.0, turn=0.0):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(HERE / "cache" / key / f"{key}.gltf"))
    new = [o for o in bpy.data.objects if o not in before]
    ms, rest = [o for o in new if o.type == "MESH"], [o for o in new if o.type != "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in ms:
        o.select_set(True)
    bpy.context.view_layer.objects.active = o = ms[0]
    if len(ms) > 1:
        bpy.ops.object.join()
    o.parent = None
    me = o.data
    me.transform(Matrix.Rotation(turn, 4, "Z") @ o.matrix_world); o.matrix_world = Matrix()
    me.calc_loop_triangles()
    d = o.modifiers.new("d", "DECIMATE"); d.ratio = min(1, tris / len(me.loop_triangles))
    bpy.ops.object.modifier_apply(modifier="d")
    c = [v.co for v in me.vertices]
    lo, hi = [min(p[i] for p in c) for i in range(3)], [max(p[i] for p in c) for i in range(3)]
    me.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2] - sink * (hi[2] - lo[2]))))
    me.materials.clear(); me.materials.append(mat(key))
    for a in [a for a in me.color_attributes]:
        me.color_attributes.remove(a)
    k = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    for v in k.data:
        v.color = (0, 0.5, 1, 1)
    o.name = me.name = name
    for x in rest:
        bpy.data.objects.remove(x)


def pack(out):
    """Everything made so far, into one file."""
    bpy.ops.object.select_all(action="SELECT")
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "kit.glb"
        bpy.ops.export_scene.gltf(filepath=str(raw), export_format="GLB", export_yup=True, export_image_format="NONE", export_animations=False, export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True)
        subprocess.run([os.environ.get("GLTFPACK", "gltfpack"), "-i", str(raw), "-o", str(out), "-cc", "-kn", "-km", "-kv", "-vtf", "-vp", "16", "-vc", "8"], check=True)
    for o in sorted(bpy.data.objects, key=lambda o: o.name):
        o.data.calc_loop_triangles()
        print(f"{o.name:12s} {len(o.data.loop_triangles):6d} tris  {[round(x, 2) for x in o.dimensions]}")
    print("WROTE", out, out.stat().st_size // 1024, "KB")
