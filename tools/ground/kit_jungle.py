"""The jungle ruin's own pieces: snapped and standing trees, leaves, logs, fitted stone, rubble and the plants cut down from scans
-> battlefield/jungle/kit.glb. See kit.py."""
import math, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from shape import *  # noqa: F403
from mathutils import noise

N = lambda *p: noise.noise(Vector(p))


def bark_tube(b, uv, at, seg, rows, m=None):
    """Skin over rings of points: `at(a, k)` gives the point at angle `a` of row `k`, a share of the way along. Returns the rings."""
    rings = [[b.verts.new(at(i / seg * math.tau, k / rows)) for i in range(seg)] for k in range(rows + 1)]
    run = [0.0]
    for p, q in zip(rings, rings[1:]):
        run.append(run[-1] + sum((a.co - c.co).length for a, c in zip(p, q)) / seg)
    girth = max(1, round(sum((rings[rows // 2][i].co - rings[rows // 2][i - 1].co).length for i in range(seg))))
    for k in range(rows):
        for i in range(seg):
            j = (i + 1) % seg
            f = b.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
            for l, (u, v) in zip(f.loops, ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))):
                l[uv].uv = (u / seg * girth, run[v])
    return rings


def trunk(name, seed, h, R, seg, rows, spread, broken):
    """A great tree's foot, with its roots standing out like fins. `broken`: snapped off at the top."""
    t, r = Thing(name), random.Random(seed)
    b = bmesh.new(); uv = b.loops.layers.uv.new("own")
    fins = [(i * math.tau / 5 + r.uniform(-0.3, 0.3), r.uniform(0.7, 1.1)) for i in range(5)]
    lean = (r.uniform(-0.04, 0.04) * h, r.uniform(-0.04, 0.04) * h)

    def at(a, k):
        k = k ** 1.35
        z = h * k
        if broken and k > 0.85:
            z += (k - 0.85) / 0.15 * (0.28 * N(math.cos(a) * 2.2 + seed, math.sin(a) * 2.2, 0) + 0.12 * N(math.cos(a) * 7, math.sin(a) * 7, seed))
        q = R * (1 - 0.18 * min(1, z / max(h, 0.1)) * (1 if broken else 1.5))
        for c, s in fins:
            d = (a - c + math.pi) % math.tau - math.pi
            q += s * spread * math.exp(-(d / (0.2 + 0.1 * z)) ** 2) * math.exp(-max(0, z) * 2.6 / max(0.75, h * 0.2 if not broken else 1))
        q *= 1 + 0.07 * N(math.cos(a) * 2, math.sin(a) * 2, z * 1.3 + seed) + 0.03 * N(math.cos(a) * 6, math.sin(a) * 6, z * 3 + seed)
        return (math.cos(a) * q + lean[0] * k, math.sin(a) * q + lean[1] * k, z - 0.06)
    top = [v.co.copy() for v in bark_tube(b, uv, at, seg, rows)[-1]]
    b.normal_update(); t.take(b, "bark")
    if broken:
        # Splintered wood inside.
        c = bmesh.new(); mid = sum(top, Vector()) / seg
        rings = [[c.verts.new(mid + (p - mid) * s + Vector((0, 0, -dz + (0.16 * N(p.x * 9 * s, p.y * 9 * s, seed) if 0 < s < 1 else 0)))) for p in top] for s, dz in ((1, 0), (0.9, -0.05), (0.72, 0.1), (0.45, 0.02), (0.2, 0.12))]
        for p, q in zip(rings, rings[1:]):
            for i in range(seg):
                c.faces.new((p[i], p[(i + 1) % seg], q[(i + 1) % seg], q[i]))
        c.faces.new(rings[-1]); c.normal_update(); t.take(c, "heart", smooth=False)
        for i in range(7):
            a, q = r.uniform(0, 6.28), r.uniform(0.3, 0.8) * R * 0.8
            s = bmesh.new(); bmesh.ops.create_cone(s, cap_ends=True, segments=4, radius1=0.05, radius2=0.004, depth=r.uniform(0.25, 0.6)); s.normal_update()
            t.take(s, "heart", Matrix.Translation(mid + Vector((math.cos(a) * q, math.sin(a) * q, 0.08))) @ Matrix.Rotation(r.uniform(-0.2, 0.2), 4, "X") @ Matrix.Rotation(r.uniform(-0.2, 0.2), 4, "Y"), smooth=False)
    return t, Vector((lean[0], lean[1], h))


def card(b, uv, dye, root, along, side, long, wide, cut, shade, droop=0.25, k=3):
    """A flat spray of leaves, bent along its length. `cut`: its corner and size in the picture."""
    along, side = along.normalized(), side.normalized()
    rows = []
    for i in range(k + 1):
        s = i / k
        p = root + along * long * s + Vector((0, 0, -droop * long * s * s))
        rows.append([b.verts.new(p - side * wide / 2), b.verts.new(p + side * wide / 2)])
    for i in range(k):
        f = b.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))
        for l, (u, v) in zip(f.loops, ((0, i), (1, i), (1, i + 1), (0, i + 1))):
            l[uv].uv = (cut[0] + u * cut[2], cut[1] + v / k * cut[3]); l[dye] = (shade, rnd.random(), 1, 1)


# Three sprays in the picture of leaves, from their foot up.
SPRAYS = [(0.01, 0.0, 0.2, 0.94), (0.215, 0.0, 0.2, 0.94), (0.55, 0.3, 0.29, 0.67)]


def leaves(name, seed, size, n, core=0.35, long=1.5):
    """A crown: sprays round many little tufts, darker toward the middle."""
    t, r = Thing(name), random.Random(seed)
    b = bmesh.new(); uv = b.loops.layers.uv.new("own"); dye = b.loops.layers.float_color.new("own")
    for i in range(n):
        while True:
            q = Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-0.7, 1)))
            if core < q.length < 1:
                break
        p = Vector((q.x * size[0], q.y * size[1], q.z * size[2]))
        for j in range(3):
            d = (q.normalized() * 0.8 + Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-0.5, 0.6)))).normalized()
            s = d.cross(Vector((r.uniform(-0.5, 0.5), r.uniform(-0.5, 0.5), 1)))
            l = long * r.uniform(0.7, 1.25)
            card(b, uv, dye, p, d, s, l, l * 0.34, r.choice(SPRAYS), min(1, max(0, (q.length - core) / (1 - core) * 0.7 + (q.z + 0.4) * 0.3)), 0.2, 2)
    b.normal_update(); t.take(b, "sprig", smooth=True)


trunk("stump_a", 3, 2.15, 0.42, 44, 20, 0.34, True); trunk("stump_b", 8, 2.3, 0.45, 44, 20, 0.3, True); trunk("stump_c", 15, 2.0, 0.47, 44, 20, 0.3, True)
for k, s, h in (("a", 4, 13), ("b", 12, 16)):
    t, top = trunk(f"tall_{k}", s, h, 0.62, 18, 11, 1.2, False)
    r = random.Random(s)
    for i in range(7):  # limbs, up under the leaves
        a, z = i * 2.4 + r.uniform(-0.4, 0.4), h * r.uniform(0.6, 0.97)
        b = bmesh.new(); uv = b.loops.layers.uv.new("own"); foot, long = Vector((top.x * z / h, top.y * z / h, z)), r.uniform(2.5, 4.2)
        d = Vector((math.cos(a), math.sin(a), 0.55)); u = d.cross(Vector((0, 0, 1))).normalized(); v = d.cross(u).normalized()
        bark_tube(b, uv, lambda q, k: foot + d * long * k + Vector((0, 0, 0.7 * k * k)) + (u * math.cos(q) + v * math.sin(q)) * 0.2 * (1 - 0.8 * k) * (1 + 0.15 * N(q, k * 6, s)), 7, 6)
        b.normal_update(); t.take(b, "bark")
leaves("crown_a", 2, (3.6, 3.4, 1.7), 105, long=2.3); leaves("crown_b", 6, (2.6, 2.9, 1.3), 70, long=2.1); leaves("shade", 31, (5.2, 5.0, 0.7), 46, 0.1, 2.2); leaves("bush_a", 9, (0.55, 0.55, 0.62), 34, 0.2, 0.62); leaves("bush_b", 19, (0.42, 0.5, 0.45), 26, 0.2, 0.55)
# A creeper, hanging from y 0 against whatever is behind it, a metre and a half long.
for k, s in (("a", 1), ("b", 5)):
    t, r = Thing(f"vine_{k}"), random.Random(s)
    b = bmesh.new(); uv = b.loops.layers.uv.new("own"); dye = b.loops.layers.float_color.new("own")
    for i in range(12):
        x, z = r.uniform(-0.3, 0.3), -r.uniform(0, 1.0)
        card(b, uv, dye, Vector((x, -0.03 - r.random() * 0.05, z)), Vector((r.uniform(-0.25, 0.25), -0.12, -1)), Vector((1, r.uniform(-0.4, 0.4), 0)), r.uniform(0.4, 0.65), 0.2, r.choice(SPRAYS), 0.3 + r.random() * 0.6, -0.02, 2)
    b.normal_update(); t.take(b, "sprig")


# ---- fallen logs, one tile and two tiles long, along x
def log(name, seed, long):
    t, r = Thing(name), random.Random(seed)
    b = bmesh.new(); uv = b.loops.layers.uv.new("own")
    shape = lambda a, k: ((k - 0.5) * long + 0.05 * N(math.cos(a) * 3, math.sin(a) * 3, k * 3 + seed) * (1 if k in (0, 1) else 0), math.cos(a) * 0.44 * (1 + 0.12 * N(math.cos(a) * 1.5, math.sin(a) * 1.5, k * long * 1.1 + seed) + 0.04 * N(math.cos(a) * 6, math.sin(a) * 6, k * long * 3)), 0.42 + math.sin(a) * 0.44 * (1 + 0.1 * N(math.cos(a) * 1.5, math.sin(a) * 1.5, k * long * 1.1 + seed + 5)))
    rings = bark_tube(b, uv, shape, 30, max(6, round(long * 5)))
    ends = [[v.co.copy() for v in q] for q in (rings[0], rings[-1])]
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    if sum(f.normal.y * f.calc_center_median().y for f in b.faces) < 0:
        bmesh.ops.reverse_faces(b, faces=b.faces[:])
    t.take(b, "bark")
    for e, s in zip(ends, (-1, 1)):
        c = bmesh.new(); mid = sum(e, Vector()) / len(e)
        q = [[c.verts.new(mid + (p - mid) * k + Vector((-s * (0.05 + 0.05 * N(p.y * 7 * k, p.z * 7 * k, seed)) * (k < 1) - s * (0.12 if k < 0.4 else 0), 0, 0))) for p in e] for k in (1, 0.86, 0.6, 0.35, 0.12)]
        for x, y in zip(q, q[1:]):
            for i in range(len(e)):
                c.faces.new((x[i], x[(i + 1) % len(e)], y[(i + 1) % len(e)], y[i]))
        c.faces.new(q[-1]); bmesh.ops.recalc_face_normals(c, faces=c.faces[:])
        if sum(f.normal.x for f in c.faces) * s < 0:
            bmesh.ops.reverse_faces(c, faces=c.faces[:])
        t.take(c, "heart")
    for i in range(2 if long > 2 else 1):  # the stub of a branch
        b = bmesh.new(); uv = b.loops.layers.uv.new("own"); x, a = r.uniform(-0.3, 0.3) * long, r.choice((-0.7, 0.7)); d = Vector((0.3, math.sin(a), math.cos(a)))
        u = d.cross(Vector((1, 0, 0))).normalized(); v = d.cross(u).normalized()
        bark_tube(b, uv, lambda q, k: Vector((x, 0, 0.42)) + d * (0.3 + 0.4 * k) + (u * math.cos(q) + v * math.sin(q)) * (0.11 - 0.05 * k), 9, 4); b.normal_update(); t.take(b, "bark")


log("log_a", 4, 1.38); log("log_b", 11, 1.3); log("log_long", 7, 2.9)


# ---- fitted stone
def stone(t, size, at, seed, rot=0.0, m="stone", bump=0.025, tilt=(0, 0)):
    """A dressed block that has had a thousand years of rain."""
    b = bmesh.new(); bmesh.ops.create_cube(b, size=1)
    for v in b.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    cuts = max(1, min(4, round(max(size) * 4)))
    bmesh.ops.subdivide_edges(b, edges=b.edges[:], cuts=cuts, use_grid_fill=True)
    half = Vector(size) / 2
    dye = b.loops.layers.float_color.new("own")
    for v in b.verts:
        near = sorted(half[i] - abs(v.co[i]) for i in range(3))
        edge = max(0, 1 - near[1] / 0.09)  # how close to an arris, which the weather rounds
        v.co -= v.co.normalized() * (0.035 * edge + 0.05 * max(0, edge * N(v.co.x * 4 + seed, v.co.y * 4, v.co.z * 4)))
        v.co += noise.noise_vector(v.co * 3.1 + Vector((seed, 0, 0))) * bump
    b.normal_update(); shade = rnd.random()
    for f in b.faces:
        for l in f.loops:
            c = l.vert.co; near = sorted(half[i] - abs(c[i]) for i in range(3)); l[dye] = (max(0, 1 - near[1] / 0.1), shade, 1, 1)
    t.take(b, m, Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Rotation(tilt[0], 4, "X") @ Matrix.Rotation(tilt[1], 4, "Y"))


def courses(t, r, seed, w, d, h, y=0.0, ragged=True):
    """Blocks laid in courses `w` by `d` and `h` high, the joints never one over another."""
    z, n = 0.0, 0
    while z < h - 0.1:
        q = min(r.uniform(0.38, 0.52), h - z) if not ragged else r.uniform(0.38, 0.52)
        cut = -w / 2 + w * (0.5 if n % 2 else r.choice((0.34, 0.66)))
        for a, c in ((-w / 2, cut), (cut, w / 2)):
            if ragged and z > h - 0.55 and r.random() < 0.35:
                continue
            k = d * r.uniform(0.94, 1.02) * (1.06 if n == 0 else 1)
            stone(t, (c - a - 0.012, k, q - 0.012), ((a + c) / 2, y + r.uniform(-0.02, 0.02), z + q / 2), seed + n * 7 + a)
        z += q; n += 1


for k, s in (("a", 2), ("b", 7), ("c", 13), ("d", 22)):
    t, r = Thing(f"ruin_{k}"), random.Random(s)
    courses(t, r, s, 1.5, 1.16, 2.15 + r.uniform(-0.1, 0.25))
    for i in range(3):
        a = r.uniform(0, 6.28); stone(t, (0.24, 0.2, 0.15), (math.cos(a) * 0.6, r.choice((-0.66, 0.66)), 0.05), s + i * 3, a, bump=0.04)
for k, s in (("a", 4), ("b", 9), ("c", 17)):
    t, r = Thing(f"rubble_{k}"), random.Random(s)
    for i, (x, y, z) in enumerate(((-0.36, -0.1, 0.2), (0.34, 0.16, 0.22), (0.0, 0.0, 0.62), (0.05, -0.46, 0.12), (-0.15, 0.48, 0.13))):
        q = 1 if i < 3 else 0.5
        stone(t, (r.uniform(0.62, 0.78) * q, r.uniform(0.5, 0.64) * q, r.uniform(0.4, 0.48) * q), (x, y, z), s * 5 + i, r.uniform(0, 3), tilt=(r.uniform(-0.25, 0.25), r.uniform(-0.25, 0.25)))
    for i in range(6):
        a = r.uniform(0, 6.28); stone(t, (0.2, 0.16, 0.13), (math.cos(a) * 0.62, math.sin(a) * 0.6, 0.04), s + i * 3, a, bump=0.04)
# A terrace: a length of wall for each tile of its edge, a cornice, and its paving.
for k, s in (("a", 31), ("b", 37), ("c", 41)):
    t, r = Thing(f"terrace_{k}"), random.Random(s)
    courses(t, r, s, 1.5, 0.3, RISE - 0.24, -0.6, False)
    stone(t, (1.5, 0.42, 0.22), (0, -0.57, RISE - 0.12), s)


def flags(name, seed, size, z, cut):
    t, r = Thing(name), random.Random(seed)
    b = bmesh.new()
    y = -size / 2
    for j in range(cut):
        d = size / cut; x = -size / 2; edges = sorted([0] + [(i + r.uniform(0.35, 0.65)) / cut for i in range(1, cut)] + [1])
        for a, c in zip(edges, edges[1:]):
            stone(t, ((c - a) * size - 0.03, d - 0.03, 0.14), (x + (a + c) / 2 * size, y + d / 2, z - 0.07 + r.uniform(-0.012, 0.012)), seed + j * 5 + a * 9, bump=0.012, tilt=(r.uniform(-0.012, 0.012), r.uniform(-0.012, 0.012)))
        y += d
    b.free()
    t.box("earth", (size, size, 0.05), (0, 0, z - 0.075), 0)


flags("flags_a", 3, 3.0, 0.035, 4); flags("flags_b", 8, 3.0, 0.035, 3); flags("top_a", 5, 1.5, RISE, 2)
finish()


def plants(key, pick, names, tris):
    """Some of a scan's plants, each a thing of its own standing at the middle."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(HERE / "cache" / key / f"{key}.gltf"))
    new = sorted((o for o in bpy.data.objects if o not in before and o.type == "MESH"), key=lambda o: o.name)
    # Some have their stem and their leaves apart: one thing of each.
    for o in [o for o in new if "_bark_" in o.name]:
        leaf = next(x for x in new if x.name == o.name.replace("_bark_", "_leaves_"))
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); leaf.select_set(True); bpy.context.view_layer.objects.active = leaf
        new.remove(o); bpy.ops.object.join()
    for i, name in zip(pick, names):
        o = new[i]; me = o.data = o.data.copy()
        me.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix()
        me.calc_loop_triangles()
        if len(me.loop_triangles) > tris * 5:
            # Simplify a leaf too far and its picture comes off it: lose whole leaves instead, every other one or more, and widen the rest.
            b = bmesh.new(); b.from_mesh(me); seen, bits = set(), []
            for v in b.verts:
                if v in seen:
                    continue
                bit, todo = [], [v]; seen.add(v)
                while todo:
                    x = todo.pop(); bit.append(x)
                    for e in x.link_edges:
                        y = e.other_vert(x)
                        if y not in seen:
                            seen.add(y); todo.append(y)
                bits.append(bit)
            r, share = random.Random(4), tris * 5 / len(me.loop_triangles); size = lambda q: max(max(v.co[j] for v in q) - min(v.co[j] for v in q) for j in range(3)); gone = []
            for bit in bits:
                if size(bit) < 0.55 and r.random() > share:
                    gone += bit
                elif size(bit) < 0.55:
                    mid = sum((v.co for v in bit), Vector()) / len(bit)
                    for v in bit:
                        v.co = mid + (v.co - mid) * min(1.35, share ** -0.4)
            bmesh.ops.delete(b, geom=gone, context="VERTS"); b.to_mesh(me); b.free(); me.calc_loop_triangles()
        if len(me.loop_triangles) > tris:
            bpy.context.view_layer.objects.active = o
            d = o.modifiers.new("d", "DECIMATE"); d.ratio = tris / len(me.loop_triangles); bpy.ops.object.modifier_apply(modifier="d"); me = o.data
        c = [v.co for v in me.vertices]; lo, hi = [min(p[j] for p in c) for j in range(3)], [max(p[j] for p in c) for j in range(3)]
        foot = [p for p in c if p.z < lo[2] + 0.12 * (hi[2] - lo[2])]; x, y = (sum(p[j] for p in foot) / len(foot) for j in (0, 1))
        for a in [a for a in me.color_attributes]:
            me.color_attributes.remove(a)
        k = me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
        for l, q in zip(me.loops, k.data):
            p = me.vertices[l.vertex_index].co; h = (p.z - lo[2]) / (hi[2] - lo[2]); out = math.hypot(p.x - x, p.y - y) / max(hi[0] - lo[0], hi[1] - lo[1]) * 2
            q.color = (min(1, 0.15 + h * 0.6 + out * 0.45), 0.5, 1, 1)
        me.transform(Matrix.Translation((-x, -y, -lo[2] - 0.01)))
        # Its leaves by the plant's name; a stem of its own kind is bark.
        for j, s in enumerate(o.material_slots):
            me.materials[j] = mat("bark" if "bark" in s.material.name else key)
        o.name = me.name = name
        new[i] = None
    for o in [o for o in bpy.data.objects if o not in before and not (o.type == "MESH" and o.name in names)]:
        bpy.data.objects.remove(o)


plants("fern", (0, 1, 2), ("fern_a", "fern_b", "fern_c"), 620)
plants("broad", (0, 1, 3), ("broad_a", "broad_b", "broad_c"), 1400)
plants("palm", (2, 3), ("palm_a", "palm_b"), 2400)
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=str(HERE / "cache/mossrock/mossrock.gltf"))
rocks = sorted((o for o in bpy.data.objects if o not in before and o.type == "MESH"), key=lambda o: o.name)
for name, i in (("mossrock_a", 0), ("mossrock_b", 2), ("mossrock_c", 4)):
    o = rocks[i]; me = o.data; me.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix(); me.calc_loop_triangles(); bpy.context.view_layer.objects.active = o
    d = o.modifiers.new("d", "DECIMATE"); d.ratio = 1300 / len(me.loop_triangles); bpy.ops.object.modifier_apply(modifier="d"); me = o.data
    c = [v.co for v in me.vertices]; lo, hi = [min(p[j] for p in c) for j in range(3)], [max(p[j] for p in c) for j in range(3)]
    me.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2] - 0.12 * (hi[2] - lo[2]))))
    for a in [a for a in me.color_attributes]:
        me.color_attributes.remove(a)
    for q in me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER").data:
        q.color = (0, 0.5, 1, 1)
    me.materials.clear(); me.materials.append(mat("mossrock")); o.name = me.name = name
for o in [o for o in bpy.data.objects if o not in before and not o.name.startswith("mossrock_")]:
    bpy.data.objects.remove(o)
pack(ASSETS / "jungle/kit.glb")
