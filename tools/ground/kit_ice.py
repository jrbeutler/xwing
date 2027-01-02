"""The ice outpost's own pieces: pressure ridges, cut snow blocks, drifts, pressure-hull habitats and a mast -> battlefield/ice/kit.glb. See kit.py."""
import math, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from shape import *  # noqa: F403
from mathutils import noise


def rough(b, much, size, seed):
    """Push every corner about a little, smoothly over `size` metres."""
    for v in b.verts:
        v.co += noise.noise_vector(v.co / size + Vector((seed, seed * 1.7, 0))) * much


def lump(t, m, w, d, h, at=(0, 0, 0), seed=0.0, n=4, much=0.18, lean=(0, 0)):
    """A soft heap with its foot on the ground."""
    b = bmesh.new()
    bmesh.ops.create_icosphere(b, subdivisions=n, radius=1)
    for v in b.verts:
        k = 1 + much * noise.noise(v.co * 1.1 + Vector((seed, 0, seed))) * 1.5
        z = max(-0.25, v.co.z)
        foot = 1 + 0.35 * (1 - max(0, z)) ** 3  # it runs out thin at the edge
        v.co = Vector((v.co.x * k * foot * w / 2.5 + lean[0] * z, v.co.y * k * foot * d / 2.5 + lean[1] * z, z * z * h * k - 0.045 * h if z > 0 else -0.2 * h))
    bmesh.ops.delete(b, geom=[f for f in b.faces if all(v.co.z < -0.1 * h for v in f.verts)], context="FACES")
    b.normal_update()
    return t.take(b, m, Matrix.Translation(at))


def slab(t, size, at, rot, seed):
    """A block of broken ice: flat faces, no two alike, with a split edge."""
    b = bmesh.new()
    r = random.Random(seed)
    for _ in range(11):
        v = Vector([r.uniform(-1, 1) for _ in range(3)])
        k = max(abs(x) for x in v) ** 0.72
        b.verts.new([v[i] / max(k, 0.3) * size[i] / 2 for i in range(3)])
    bmesh.ops.convex_hull(b, input=b.verts[:])
    bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context="VERTS")
    bmesh.ops.dissolve_limit(b, angle_limit=math.radians(14), verts=b.verts[:], edges=b.edges[:])
    b.normal_update()
    worn = bmesh.ops.bevel(b, geom=b.edges[:], offset=0.022, segments=1, affect="EDGES", profile=0.5)["faces"]
    b.normal_update()
    R = Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
    t.take(b, "ice", Matrix.Translation(at) @ R, worn, smooth=False)


# ---- a tile of pressure ridge: plates of ice shoved up on end, in a bank of snow
def ridge(name, seed, tall):
    t, r = Thing(name), random.Random(seed)
    slab(t, (1.25, 0.95, tall * 1.15), (r.uniform(-0.1, 0.1), 0.05, tall * 0.42), (r.uniform(-0.12, 0.12), r.uniform(-0.2, 0.2), r.uniform(0, 3)), seed)
    for i in range(5):
        a, h = i * 1.257 + r.uniform(-0.3, 0.3), tall * r.uniform(0.45, 0.95)
        slab(t, (r.uniform(0.55, 0.9), r.uniform(0.28, 0.5), h * 1.2), (math.cos(a) * 0.38, math.sin(a) * 0.36, h * 0.38), (r.uniform(-0.4, 0.4), r.uniform(-0.4, 0.4), a + r.uniform(-0.5, 0.5)), seed * 31 + i)
    for i in range(7):  # splinters stood up between the plates
        a, h = r.uniform(0, 6.28), tall * r.uniform(0.25, 0.7)
        slab(t, (r.uniform(0.18, 0.4), r.uniform(0.12, 0.22), h * 1.3), (math.cos(a) * r.uniform(0.2, 0.6), math.sin(a) * r.uniform(0.2, 0.6), h * 0.4), (r.uniform(-0.6, 0.6), r.uniform(-0.6, 0.6), r.random() * 3), seed * 53 + i)
    for i in range(5):
        a = r.uniform(0, 6.28)
        slab(t, (0.3, 0.24, 0.2), (math.cos(a) * 0.66, math.sin(a) * 0.66, 0.1), (r.random() * 3, r.random() * 3, 0), seed * 77 + i)
    lump(t, "snow", 1.62, 1.55, 0.42, seed=seed, much=0.25)


ridge("ridge_a", 3, 2.35); ridge("ridge_b", 8, 2.1); ridge("ridge_c", 14, 2.5); ridge("ridge_d", 21, 2.2)


# ---- a tile of wall built of cut snow, and the wind's bank against it
def blocks(name, seed):
    t, r = Thing(name), random.Random(seed)
    for row in range(2):
        cuts = [-0.74, 0.02 + r.uniform(-0.06, 0.06), 0.74] if row == 0 else [-0.74, -0.36 + r.uniform(-0.05, 0.05), 0.36 + r.uniform(-0.05, 0.05), 0.74]
        for a, c in zip(cuts, cuts[1:]):
            if row and c - a < 0.5 and r.random() < 0.3:
                continue
            b = bmesh.new()
            bmesh.ops.create_cube(b, size=1)
            w, d, h = c - a - 0.025, 0.56 - row * 0.06, 0.43 + r.uniform(-0.02, 0.02)
            for v in b.verts:
                v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * h))
            bmesh.ops.subdivide_edges(b, edges=b.edges[:], cuts=4, use_grid_fill=True)
            bmesh.ops.bevel(b, geom=[e for e in b.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 1], offset=0.035, segments=2, affect="EDGES")
            rough(b, 0.035, 0.22, seed + row * 3 + a * 9)
            b.normal_update()
            t.take(b, "snow", Matrix.Translation(((a + c) / 2, r.uniform(-0.03, 0.03), 0.21 + row * 0.42)) @ Matrix.Rotation(r.uniform(-0.05, 0.05), 4, "Z"))
    lump(t, "snow", 1.66, 1.15, 0.3, (0, -0.2, 0), seed, much=0.3)
    lump(t, "snow", 1.3, 0.8, 0.42, (r.uniform(-0.2, 0.2), 0.34, 0), seed + 4, much=0.3)


blocks("blocks_a", 2); blocks("blocks_b", 5); blocks("blocks_c", 9)
t = Thing("splinter"); slab(t, (0.72, 0.16, 0.62), (0, 0, 0.24), (-0.5, 0.15, 0.1), 501)

# ---- loose snow: heaps a metre across, and the cap that lies on flat things (a metre square and as thick as it is scaled)
for k, s in (("a", 1.3), ("b", 6.1), ("c", 11.7)):
    t = Thing(f"heap_{k}"); lump(t, "snow", 1, 1, 1, seed=s, n=3, much=0.25)
for k, s in (("a", 2.2), ("b", 7.5)):
    t = Thing(f"cap_{k}")
    b = bmesh.new()
    N = 12
    g = [[None] * (N + 1) for _ in range(N + 1)]
    for i in range(N + 1):
        for j in range(N + 1):
            x, y = i / N * 2 - 1, j / N * 2 - 1
            e = 1 - max(abs(x), abs(y))
            wob = 1 + 0.07 * noise.noise(Vector((x * 2.2 + s, y * 2.2, s)))
            z = (1 - (1 - min(1, e * 3.2)) ** 2.2) * (0.72 + 0.5 * noise.noise(Vector((x * 1.3, y * 1.3 + s, s))))
            g[i][j] = b.verts.new((x / 2 * wob * 0.98, y / 2 * wob * 0.98, max(0, z) - (0.25 if e < 0.01 else 0)))
    for i in range(N):
        for j in range(N):
            b.faces.new((g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]))
    b.normal_update(); t.take(b, "snow")

# ---- a habitat: a pressure hull 3 m across, sunk in the snow. Lengths of 1.5 m between two ends of 0.75 m; it runs along x
HW, HH = 1.36, 2.12


def hull(t, m, x0, x1, grow=0.0, seg=22, worn=False):
    """A length of the hull's skin, `grow` metres proud of it."""
    b = bmesh.new()
    uv = b.loops.layers.uv.new("own")
    rows = []
    for i in range(seg + 1):
        a = math.pi * i / seg
        c, s = math.cos(a), math.sin(a)
        # Straighter at the sides than a circle.
        y, z = math.copysign(abs(c) ** 0.72, c) * (HW + grow), s ** 0.8 * (HH + grow)
        rows.append((b.verts.new((x0, y, z)), b.verts.new((x1, y, z)), i / seg * 5.2))
    fs = []
    for (a, c, u), (d, e, v) in zip(rows, rows[1:]):
        f = b.faces.new((a, c, e, d)); fs.append(f)
        for l, q in zip(f.loops, ((x0, u), (x1, u), (x1, v), (x0, v))):
            l[uv].uv = q
    if grow > 0.01:
        for k in (0, 1):
            edge = [r[k] for r in rows]
            inner = [b.verts.new((p.co.x, p.co.y * (HW / (HW + grow)) * 0.98, p.co.z * (HH / (HH + grow)) * 0.98)) for p in edge]
            for i in range(seg):
                q = (edge[i], edge[i + 1], inner[i + 1], inner[i])
                b.faces.new(q if k == 0 else q[::-1])
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    if sum(f.normal.z * f.calc_center_median().z + f.normal.y * f.calc_center_median().y for f in fs) < 0:
        bmesh.ops.reverse_faces(b, faces=b.faces[:])
    t.take(b, m)


def skin(t, x, y_side, z):
    """Where the hull is, and which way it faces, at a height on one side."""
    a = math.asin(min(1, (z / HH)) ** 1.25)
    return y_side * abs(math.cos(a)) ** 0.72 * HW


def middle(name, feature):
    t = Thing(name)
    hull(t, "hull", -0.75, 0.75)
    hull(t, "trim2", -0.75, -0.68, 0.05); hull(t, "trim2", 0.68, 0.75, 0.05)
    hull(t, "hull", -0.6, -0.05, 0.022); hull(t, "hull", 0.05, 0.6, 0.022)
    t.box("concrete", (1.5, HW * 2 + 0.12, 0.24), (0, 0, 0.1), 0.02)
    for f in (0, 2 * Q):
        t.side(f, feature)
    t.box("trim2", (1.5, 0.5, 0.08), (0, 0, HH + 0.05), 0.014)
    for x in (-0.5, 0, 0.5):
        t.box("bare", (0.05, 0.62, 0.04), (x, 0, HH + 0.1), 0.008)


def window(s):
    y = skin(s, 0, -1, 1.15)
    s.box("trim2", (0.86, 0.2, 0.52), (0, y + 0.02, 1.15), 0.05, (-0.1, 0, 0))
    s.box("pane", (0.66, 0.05, 0.32), (0, y - 0.07, 1.16), 0.02, (-0.1, 0, 0))
    s.box("trim2", (0.035, 0.07, 0.36), (0, y - 0.08, 1.16), 0.006, (-0.1, 0, 0))
    s.box("trim", (0.9, 0.03, 0.06), (0, y - 0.05, 0.78), 0.006)
    bolts(s, (-0.39, 0.39), (0.95, 1.35), y - 0.085)


def machinery(s):
    y = skin(s, 0, -1, 0.9)
    s.box("paint", (0.82, 0.34, 0.74), (0, y - 0.02, 0.72), 0.03)
    louvre(s, 0.56, 0.4, -0.04, y - 0.19, 0.76, 6)
    s.pipe("bare", [(-0.55, y - 0.08, 0.1), (-0.55, y - 0.08, 1.05), (-0.55, y + 0.3, 1.75)], 0.05, 12)
    s.pipe("trim", [(0.53, y - 0.08, 0.1), (0.53, y - 0.08, 0.95), (0.53, y + 0.25, 1.6)], 0.035, 10)
    s.box("lamp", (0.16, 0.02, 0.03), (0.28, y - 0.2, 1.04), 0)


middle("hab_a", window); middle("hab_b", machinery)
t = Thing("hab_end")  # closed at -x, open to the next length at +x
hull(t, "hull", -0.5, 0.75); hull(t, "trim2", 0.68, 0.75, 0.05); hull(t, "trim2", -0.56, -0.42, 0.06); hull(t, "hull", -0.34, 0.6, 0.022)
t.box("concrete", (1.45, HW * 2 + 0.12, 0.24), (0.03, 0, 0.1), 0.02)
b = bmesh.new()
pts = [b.verts.new((-0.47, math.copysign(abs(math.cos(math.pi * i / 22)) ** 0.72, math.cos(math.pi * i / 22)) * HW, math.sin(math.pi * i / 22) ** 0.8 * HH)) for i in range(23)]
b.faces.new(pts); b.normal_update()
if b.faces[:][0].normal.x > 0:
    bmesh.ops.reverse_faces(b, faces=b.faces[:])
t.take(b, "paint")


def door(s):
    y = -0.47
    s.box("trim2", (1.16, 0.16, 1.8), (0, y - 0.04, 0.98), 0.07); s.box("paint", (0.92, 0.08, 1.58), (0, y - 0.13, 0.95), 0.06)
    s.box("bare", (0.5, 0.05, 0.07), (0.05, y - 0.19, 0.95), 0.012); s.cyl("bare", 0.15, 0.05, (0, y - 0.2, 0.95), 20, "Y"); s.cyl("dark", 0.08, 0.07, (0, y - 0.2, 0.95), 16, "Y")
    s.box("pane", (0.3, 0.03, 0.2), (0, y - 0.18, 1.42), 0.03); s.box("trim", (0.94, 0.03, 0.09), (0, y - 0.165, 0.3), 0.006)
    s.box("dark", (0.3, 0.12, 0.12), (0, y - 0.1, 1.97), 0.02); s.box("warm", (0.22, 0.02, 0.06), (0, y - 0.165, 1.96), 0)
    for x in (-0.95, 0.95):
        s.pipe("bare", [(x, y - 0.06, 0.1), (x, y - 0.06, 1.0)], 0.04, 10)
    s.box("tread", (1.1, 0.3, 0.1), (0, y - 0.16, 0.17), 0.012)


t.side(-Q, door)

# ---- a mast with its guys, lamp and wind gauge
t = Thing("mast")
for i in range(3):
    a = i * math.tau / 3
    t.pipe("trim2", [(math.cos(a) * 0.17, math.sin(a) * 0.17, 0), (math.cos(a) * 0.12, math.sin(a) * 0.12, 6.8)], 0.022, 8)
    t.pipe("dark", [(0, 0, 6.2), (math.cos(a + 0.5) * 2.6, math.sin(a + 0.5) * 2.6, 0)], 0.007, 5)
for k in range(17):
    z, p = 0.2 + k * 0.4, [Vector((math.cos(i * math.tau / 3) * (0.17 - k * 0.003), math.sin(i * math.tau / 3) * (0.17 - k * 0.003), 0)) for i in range(3)]
    for i in range(3):
        t.pipe("trim2", [p[i] + Vector((0, 0, z)), p[(i + 1) % 3] + Vector((0, 0, z + (0.4 if (k + i) % 2 else 0)))], 0.01, 5)
t.box("trim2", (1.3, 0.05, 0.05), (0, 0, 5.7), 0.008); t.cyl("white", 0.2, 0.34, (0.55, 0, 5.95), 20); t.box("white", (0.26, 0.2, 0.34), (-0.5, 0, 5.9), 0.03)
t.cyl("dark", 0.09, 0.08, (0, 0, 6.84), 14); t.cyl("beacon", 0.07, 0.16, (0, 0, 6.96), 14, "Z", 0.02)
t.box("paint", (0.5, 0.36, 0.8), (0.1, -0.32, 0.45), 0.03); t.box("lamp", (0.14, 0.02, 0.03), (0.1, -0.51, 0.7), 0)
finish()
pack(ASSETS / "ice/kit.glb")
