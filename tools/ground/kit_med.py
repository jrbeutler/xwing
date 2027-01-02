"""The med bay of the Long Watch (apps/web/src/war/wardFine.ts): floor, wall bays, stores, the healing bed and its hoops, and what stands about
-> assets/med/kit.glb. Metres, the floor at 0; everything looks to -y. A bed's head is at +y."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from shape import *  # noqa: F403


def soft(t, m, size, at, r=0.04, sag=0.0, n=10, rot=0.0):
    """A cushion: rounded all round, and pressed down a little where it is lain on."""
    b = bmesh.new(); bmesh.ops.create_cube(b, size=1)
    for v in b.verts:
        v.co = Vector([c * s for c, s in zip(v.co, size)])
    bmesh.ops.bevel(b, geom=b.edges[:], offset=min(r, min(size) * 0.48), segments=4, affect="EDGES", profile=0.5)
    for ax, s in ((0, size[0]), (1, size[1])):
        for i in range(1, n):
            co = [0, 0, 0]; no = [0, 0, 0]; co[ax] = (i / n - 0.5) * (s - 2 * r); no[ax] = 1
            bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=co, plane_no=no)
    for v in b.verts:
        if v.co.z > 0:
            u, w = v.co.x / size[0] * 2, v.co.y / size[1] * 2
            v.co.z -= sag * max(0, 1 - u * u) * max(0, 1 - w ** 4) + 0.0025 * math.sin(v.co.x * 41 + v.co.y * 17) * math.sin(v.co.y * 23 - v.co.x * 9)
    b.normal_update()
    return t.take(b, m, Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "Z"))


def arch(t, m, R, r, y, wide, n=36, a0=0.0, a1=math.pi, foot=0.0, bevel=0.006):
    """Half a hoop over the bed, `wide` along it, standing on legs of `foot`."""
    b = bmesh.new(); rows = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        rows.append([b.verts.new((q * math.cos(a), y + s * wide / 2, foot + q * math.sin(a))) for q, s in ((r, -1), (R, -1), (R, 1), (r, 1))])
    for p, q in zip(rows, rows[1:]):
        for k in range(4):
            b.faces.new((p[k], q[k], q[(k + 1) % 4], p[(k + 1) % 4]))
    b.faces.new(rows[0][::-1]); b.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(b, faces=b.faces[:]); b.normal_update()
    worn = []
    if bevel:
        es = [e for e in b.edges if len(e.link_faces) == 2 and e.link_faces[0].normal.angle(e.link_faces[1].normal) > 0.8]
        worn = bmesh.ops.bevel(b, geom=es, offset=bevel, segments=2, affect="EDGES", profile=0.6)["faces"]; b.normal_update()
    return t.take(b, m, worn=worn)


def bottle(t, x, y, z, r, h, m, lid="enamel"):
    t.cyl(m, r, h, (x, y, z + h / 2), 14, "Z", 0.006); t.cyl(lid, r * 0.62, h * 0.2, (x, y, z + h * 1.08), 12, "Z", 0.003); t.cyl("label", r * 1.02, h * 0.42, (x, y, z + h * 0.45), 14, "Z", 0)


# ---- floor, 1.5 m tiles: poured resin in big sheets, with a metal strip between, and one with a drain
def floor(name, cuts, drain=False):
    t = Thing(name); t.box("dark", (1.5, 1.5, 0.04), (0, 0, -0.05), 0)
    for x, y, w, d in cuts:
        t.box("resin", (w - 0.008, d - 0.008, 0.05), (x, y, -0.025), 0.004)
    if drain:
        t.box("steel", (0.9, 0.12, 0.012), (0, 0, 0.0), 0.004)
        for i in range(20):
            t.box("dark", (0.022, 0.08, 0.004), (-0.41 + i * 0.043, 0, 0.0065), 0)


floor("md_floor_a", [(0, 0, 1.5, 1.5)])
floor("md_floor_b", [(-0.375, 0, 0.75, 1.5), (0.375, 0, 0.75, 1.5)])
floor("md_floor_c", [(0, 0, 1.5, 1.5)], True)

# ---- a wall bay, 1.5 m, its face at y = 0
HIGH = 4.4


def wall(name, kind):
    t = Thing(name); W = 1.5
    t.box("dark", (W, 0.1, HIGH), (0, 0.14, HIGH / 2), 0)
    # A skirting that the floor runs up, then a washable dado with a bumper rail.
    t.box("trim2", (W, 0.24, 0.14), (0, -0.02, 0.07), 0.02); t.box("lamp", (W - 0.1, 0.01, 0.014), (0, -0.142, 0.115), 0.002)
    for s in (-1, 1):
        t.box("enamel", (W / 2 - 0.012, 0.16, 0.86), (s * W / 4, 0.02, 0.58), 0.016)
        bolts(t, (s * W / 4 - 0.31, s * W / 4 + 0.31), (0.22, 0.94), -0.061, 0.009, "steel")
    t.box("teal", (W, 0.05, 0.1), (0, -0.075, 0.82), 0.02); t.box("steel", (W, 0.018, 0.018), (0, -0.103, 0.82), 0.005)
    # The service trunk: gas and power at hand height, and light over it.
    t.box("steel", (W, 0.2, 0.05), (0, -0.01, 1.035), 0.012); t.box("trim2", (W, 0.15, 0.22), (0, 0.02, 1.17), 0.01); t.box("steel", (W, 0.2, 0.05), (0, -0.01, 1.305), 0.012)
    t.box("pane", (W - 0.12, 0.05, 0.012), (0, -0.07, 1.277), 0.002)
    for i, x in enumerate((-0.56, -0.38, -0.2)):
        t.cyl("enamel", 0.05, 0.03, (x, -0.065, 1.17), 20, "Y", 0.006); t.cyl(("gasblue", "gaswhite", "gasgreen")[i], 0.034, 0.03, (x, -0.078, 1.17), 18, "Y", 0.004); t.cyl("dark", 0.014, 0.02, (x, -0.092, 1.17), 10, "Y", 0)
    for x in (0.05, 0.2, 0.35):
        t.box("enamel", (0.1, 0.02, 0.12), (x, -0.06, 1.17), 0.008)
        for s in (-1, 1):
            t.box("dark", (0.018, 0.006, 0.03), (x + s * 0.02, -0.071, 1.185), 0.002)
        t.box("greenled", (0.014, 0.006, 0.008), (x, -0.071, 1.135), 0)
    t.box("amberled", (0.02, 0.01, 0.02), (0.53, -0.058, 1.2), 0.002); t.box("led", (0.02, 0.01, 0.02), (0.53, -0.058, 1.14), 0.002)
    # Padded panels above, held by steel strips.
    for z, h in ((1.79, 0.86), (2.69, 0.86), (3.53, 0.74)):
        for s in (-1, 1):
            t.box("panel", (W / 2 - 0.03, 0.12, h - 0.03), (s * W / 4, 0.03, z), 0.03)
    t.box("steel", (0.022, 0.03, 2.6), (0, -0.022, 2.63), 0.004)
    for s in (-1, 1):
        t.box("trim2", (0.05, 0.2, 2.64), (s * W / 2, 0.02, 2.64), 0.01)
    if kind == "b":
        t.box("enamel", (0.5, 0.12, 0.36), (0.36, -0.08, 1.78), 0.024); t.box("dark", (0.4, 0.01, 0.2), (0.36, -0.142, 1.82), 0.004); t.box("steel", (0.12, 0.03, 0.02), (0.36, -0.15, 1.66), 0.006)
        louvre(t, 0.46, 0.3, -0.37, -0.045, 1.8, 6)
    # A cove of light at the top, with pipes before it.
    t.box("trim2", (W, 0.5, 0.1), (0, -0.14, 4.0), 0.02); t.box("pane", (W - 0.06, 0.16, 0.016), (0, -0.2, 3.945), 0.003); t.box("enamel", (W, 0.36, 0.36), (0, -0.04, 4.23), 0.02)
    for i, m in enumerate(("gasblue", "gaswhite", "gasgreen")):
        t.pipe(m, [(-W / 2, -0.25, 4.12 + i * 0.07), (W / 2, -0.25, 4.12 + i * 0.07)], 0.019, 8)
    t.box("steel", (0.04, 0.06, 0.24), (0.3, -0.245, 4.19), 0.008)


wall("md_wall_a", "a"); wall("md_wall_b", "b")

# ---- the wall of names: a bronze frame 3.7 by 1.66, its face at y = 0, with a shelf for candles
t = Thing("md_names")
for s in (-1, 1):
    t.box("bronze", (0.07, 0.09, 1.66), (s * 1.82, 0, 0), 0.014); t.box("bronze", (3.71, 0.09, 0.07), (0, 0, s * 0.795), 0.014)
    t.box("dark", (0.14, 0.05, 1.8), (s * 1.83, 0.03, 0), 0.014)
t.box("dark", (3.8, 0.05, 1.8), (0, 0.045, 0), 0.014)
t.box("bronze", (3.0, 0.14, 0.03), (0, -0.07, -0.88), 0.008)
for i, x in enumerate((-1.25, -1.13, -0.98, 0.94, 1.1, 1.22)):
    h = (0.07, 0.11, 0.05, 0.06, 0.12, 0.08)[i]
    t.cyl("label", 0.024, h, (x, -0.085, -0.865 + h / 2), 14, "Z", 0.004); t.cyl("warm", 0.006, 0.022, (x, -0.085, -0.85 + h), 8, "Z", 0, 0.001)

# ---- a store, 1.5 m wide: glass doors over drawers, its back at y = 0.35
t = Thing("md_store"); W, D = 1.5, 0.7
t.box("trim2", (W, D - 0.06, 0.1), (0, 0.03, 0.05), 0.01); t.box("enamel", (W, D, 0.06), (0, 0, 0.82), 0.014); t.box("dark", (W - 0.04, D - 0.06, 0.66), (0, 0.02, 0.45), 0)
for i in range(3):
    for j in range(3):
        x, z = -0.49 + i * 0.49, 0.2 + j * 0.225
        t.box("teal" if i == 1 and j == 2 else "enamel", (0.475, 0.04, 0.212), (x, -0.335, z), 0.01); t.box("steel", (0.2, 0.03, 0.016), (x, -0.368, z + 0.05), 0.005); t.box("label", (0.09, 0.004, 0.04), (x, -0.356, z - 0.03), 0)
t.box("enamel", (W, 0.04, 1.42), (0, 0.33, 1.56), 0.006)
for x in (-0.735, 0.735):
    t.box("enamel", (0.035, D - 0.08, 1.42), (x, 0.03, 1.56), 0.01)
t.box("enamel", (W, D - 0.06, 0.08), (0, 0.02, 2.29), 0.014); t.box("teal", (W, 0.02, 0.05), (0, -0.315, 2.29), 0.004)
for k, z in enumerate((0.86, 1.32, 1.78)):
    if k:
        t.box("glassy", (W - 0.08, 0.5, 0.012), (0, 0.05, z - 0.01), 0.002)
    t.box("pane", (W - 0.14, 0.014, 0.012), (0, -0.2, z + 0.415), 0.002)
    x = -0.64
    while x < 0.6:
        kind, y = rnd.random(), rnd.uniform(-0.1, 0.02)
        if kind < 0.45:
            for _ in range(rnd.randint(2, 4)):
                r, h = rnd.uniform(0.026, 0.038), rnd.uniform(0.1, 0.2)
                if x < 0.62: bottle(t, x, y, z, r, h, rnd.choice(("amber", "amber", "gasgreen", "gaswhite", "gasblue")))
                x += r * 2 + 0.02
        elif kind < 0.85:
            w, n = rnd.uniform(0.14, 0.22), rnd.randint(1, 3)
            for q in range(n):
                t.box(rnd.choice(("label", "label", "teal", "gaswhite")), (w, 0.2, 0.085), (x + w / 2, y + 0.04, z + 0.043 + q * 0.087), 0.005); t.box("cross", (0.03, 0.003, 0.03), (x + 0.04, y - 0.061, z + 0.043 + q * 0.087), 0)
            x += w + 0.03
        else:
            for q in range(4):
                t.box("linen", (0.2, 0.22, 0.05), (x + 0.1, y + 0.03, z + 0.027 + q * 0.052), 0.018)
            x += 0.24
for s in (-1, 1):
    t.box("clear", (0.68, 0.008, 1.32), (s * 0.35, -0.3, 1.54), 0)
    for z, h in ((0.875, 0.03), (2.215, 0.03)):
        t.box("steel", (0.7, 0.02, h), (s * 0.355, -0.3, z), 0.004)
    for x in (0.01, 0.7):
        t.box("steel", (0.022, 0.022, 1.36), (s * x, -0.3, 1.545), 0.004)
    t.box("steel", (0.016, 0.03, 0.22), (s * 0.05, -0.325, 1.5), 0.006)
for x in (-0.5, -0.3, 0.42):  # left along the top
    bottle(t, x, 0.05, 2.33, 0.05, 0.16, "gaswhite")

# ---- the bed: a pillar, a tub with rails, and a head full of instruments
t = Thing("md_bed")
t.box("dark", (0.74, 1.62, 0.05), (0, 0, 0.025), 0.014); t.box("trim2", (0.66, 1.5, 0.09), (0, 0, 0.09), 0.03); t.box("trim2", (0.46, 1.0, 0.24), (0, 0, 0.24), 0.05)
for y in (-0.34, 0.34):
    t.cyl("steel", 0.12, 0.26, (0, y, 0.25), 24); t.ring("dark", 0.122, 0.01, (0, y, 0.2), 24)
for s in (-1, 1):
    for y in (-0.62, 0.62):
        t.cyl("dark", 0.045, 0.03, (s * 0.3, y, 0.05), 14, "X", 0.008)
# The tub's sides lean out, and its edge is rounded to lean on.
t.box("enamel", (0.9, 2.1, 0.12), (0, 0, 0.4), 0.05); t.box("enamel", (0.96, 2.14, 0.14), (0, 0, 0.49), 0.035); t.box("trim2", (0.9, 2.08, 0.05), (0, 0, 0.56), 0.02)
for s in (-1, 1):
    t.box("enamel", (0.075, 2.12, 0.1), (s * 0.455, 0, 0.565), 0.032)
    t.box("teal", (0.008, 1.3, 0.05), (s * 0.482, 0.1, 0.525), 0.003)
    for y in (-0.5, 0.0, 0.5):
        t.box("steel", (0.016, 0.1, 0.026), (s * 0.484, y, 0.44), 0.004)
    # A track for the hoops, and a grab rail.
    t.box("steel", (0.03, 2.04, 0.014), (s * 0.462, 0, 0.62), 0.004); t.box("dark", (0.01, 2.0, 0.004), (s * 0.462, 0, 0.628), 0)
    t.pipe("steel", [(s * 0.5, -0.9, 0.5), (s * 0.535, -0.86, 0.5), (s * 0.535, -0.3, 0.5), (s * 0.5, -0.26, 0.5)], 0.012, 8)
t.box("enamel", (0.9, 0.08, 0.1), (0, -1.035, 0.565), 0.032)
t.box("teal", (0.5, 0.01, 0.09), (0, -1.073, 0.5), 0.004); t.box("label", (0.16, 0.006, 0.05), (-0.13, -1.08, 0.5), 0.002)
for i, m in enumerate(("greenled", "led", "amberled")):
    t.box(m, (0.03, 0.006, 0.014), (0.05 + i * 0.05, -1.08, 0.5), 0.001)
soft(t, "linen", (0.82, 1.98, 0.1), (0, 0, 0.615), 0.045, 0.006, 14)
soft(t, "linen", (0.54, 0.34, 0.085), (0, 0.79, 0.672), 0.042, 0.026, 8)
for y in (-0.62, 0.1):  # straps, undone
    for s in (-1, 1):
        t.box("trim2", (0.02, 0.05, 0.08), (s * 0.405, y, 0.63), 0.004)
# The head: a curved console with a cowl, hoses and a handle.
t.box("enamel", (0.98, 0.16, 0.56), (0, 1.13, 0.68), 0.05); t.box("teal", (0.7, 0.02, 0.1), (0, 1.045, 0.86), 0.008); t.box("trim2", (0.86, 0.13, 0.08), (0, 1.13, 0.98), 0.03)
t.box("pane", (0.56, 0.012, 0.02), (0, 1.046, 0.925), 0.002)
for s in (-1, 1):
    t.box("trim2", (0.07, 0.07, 0.36), (s * 0.26, 1.15, 1.12), 0.014); t.cyl("steel", 0.03, 0.1, (s * 0.26, 1.15, 1.22), 14, "X")
    t.pipe("rubber", [(s * 0.38, 1.06, 0.8), (s * 0.44, 0.99, 0.74), (s * 0.47, 0.9, 0.62)], 0.013, 8)
    t.cyl("steel", 0.03, 0.04, (s * 0.38, 1.05, 0.8), 14, "Y")
t.pipe("steel", [(-0.3, 1.21, 0.96), (-0.3, 1.27, 0.96), (0.3, 1.27, 0.96), (0.3, 1.21, 0.96)], 0.014, 8)
t.box("enamel", (0.96, 0.07, 0.56), (0, 1.15, 1.46), 0.03, (0.12, 0, 0)); t.box("dark", (0.88, 0.02, 0.47), (0, 1.112, 1.465), 0.008, (0.12, 0, 0))
# One hoop, its feet on the track at z = 0.
t = Thing("md_hoop")
arch(t, "enamel", 0.49, 0.455, 0, 0.055, foot=0.02); arch(t, "teal", 0.4945, 0.48, 0, 0.018, a0=0.35, a1=math.pi - 0.35, foot=0.02, bevel=0)
for s in (-1, 1):
    t.box("steel", (0.05, 0.085, 0.07), (s * 0.472, 0, 0.03), 0.01); t.cyl("dark", 0.014, 0.06, (s * 0.472, 0, 0.055), 10, "X", 0.002)

# ---- what stands about
t = Thing("md_drip")
for i in range(5):
    a = i / 5 * math.tau
    t.pipe("steel", [(0, 0, 0.09), (0.25 * math.cos(a), 0.25 * math.sin(a), 0.06)], 0.014, 8); t.cyl("dark", 0.028, 0.022, (0.25 * math.cos(a), 0.25 * math.sin(a), 0.029), 12, "X", 0.005)
t.cyl("steel", 0.013, 1.75, (0, 0, 0.95), 12); t.cyl("steel", 0.019, 0.8, (0, 0, 0.5), 12); t.pipe("steel", [(-0.16, 0, 1.8), (0.16, 0, 1.8)], 0.008, 8)
t.box("enamel", (0.14, 0.11, 0.2), (0, -0.07, 1.12), 0.018); t.box("led", (0.09, 0.004, 0.05), (0, -0.127, 1.16), 0.002)
for i in range(3):
    t.box("dark", (0.02, 0.006, 0.014), (-0.03 + i * 0.03, -0.127, 1.09), 0.002)
for s, m in ((-1, "fluid"), (1, "gasgreen")):
    t.box(m, (0.12, 0.035, 0.2), (s * 0.13, 0, 1.64), 0.017); t.box("label", (0.07, 0.003, 0.08), (s * 0.13, -0.019, 1.66), 0); t.cyl("steel", 0.004, 0.06, (s * 0.13, 0, 1.77), 6)
    t.pipe("clearhose", [(s * 0.13, 0, 1.54), (s * 0.12, -0.02, 1.38), (s * 0.04, -0.05, 1.26), (s * 0.03, -0.07, 1.22)], 0.005, 6)
t = Thing("md_trolley"); W, D = 0.62, 0.44
for x in (-1, 1):
    for y in (-1, 1):
        t.cyl("dark", 0.045, 0.03, (x * 0.26, y * 0.17, 0.045), 14, "Y", 0.008); t.cyl("steel", 0.014, 0.08, (x * 0.26, y * 0.17, 0.1), 10)
t.box("enamel", (W, D, 0.68), (0, 0, 0.47), 0.024)
for j, h in enumerate((0.2, 0.15, 0.12, 0.1)):
    z = (0.25, 0.43, 0.57, 0.685)[j]
    t.box("cross" if j == 3 else "panel", (W - 0.05, 0.02, h), (0, -D / 2 - 0.004, z), 0.008); t.box("steel", (0.24, 0.024, 0.014), (0, -D / 2 - 0.022, z + h * 0.22), 0.004)
t.box("steel", (W + 0.03, D + 0.03, 0.02), (0, 0, 0.825), 0.008)
for s in (-1, 1):
    t.pipe("steel", [(s * 0.3, -0.2, 0.9), (s * 0.3, 0.2, 0.9)], 0.008, 8); t.cyl("steel", 0.006, 0.08, (s * 0.3, -0.2, 0.865), 8); t.cyl("steel", 0.006, 0.08, (s * 0.3, 0.2, 0.865), 8)
t.pipe("steel", [(-0.3, 0.2, 0.9), (0.3, 0.2, 0.9)], 0.008, 8); t.pipe("steel", [(0.32, -0.14, 0.72), (0.39, -0.14, 0.72), (0.39, 0.14, 0.72), (0.32, 0.14, 0.72)], 0.012, 8)
t.box("steel", (0.3, 0.2, 0.014), (-0.1, -0.07, 0.843), 0.005); t.box("teal", (0.27, 0.17, 0.004), (-0.1, -0.07, 0.852), 0)
for i in range(6):
    t.box("bare", (0.008, 0.12 - (i % 3) * 0.02, 0.006), (-0.2 + i * 0.036, -0.07, 0.858), 0.002, (0, 0, 0.1 - i * 0.03)); t.cyl("bare", 0.008, 0.005, (-0.2 + i * 0.036, -0.12, 0.858), 8, "Z", 0)
bottle(t, 0.17, 0.1, 0.836, 0.035, 0.13, "amber"); bottle(t, 0.1, 0.13, 0.836, 0.028, 0.1, "gaswhite"); bottle(t, 0.23, 0.02, 0.836, 0.03, 0.1, "gasgreen")
t.box("label", (0.16, 0.1, 0.07), (-0.16, 0.13, 0.871), 0.006); t.box("cross", (0.03, 0.002, 0.03), (-0.16, 0.079, 0.875), 0)
t = Thing("md_stool")
for i in range(5):
    a = i / 5 * math.tau + 0.3
    t.pipe("steel", [(0, 0, 0.1), (0.24 * math.cos(a), 0.24 * math.sin(a), 0.07)], 0.015, 8); t.cyl("dark", 0.028, 0.03, (0.24 * math.cos(a), 0.24 * math.sin(a), 0.03), 12, "X", 0.006)
t.cyl("steel", 0.022, 0.4, (0, 0, 0.3), 14); t.cyl("trim2", 0.15, 0.03, (0, 0, 0.5), 28); t.cyl("teal", 0.19, 0.075, (0, 0, 0.55), 36, "Z", 0.028)
t = Thing("md_tank")  # gas bottles in a rack
t.box("trim2", (0.62, 0.3, 0.06), (0, 0, 0.03), 0.01); t.box("steel", (0.62, 0.02, 0.05), (0, -0.14, 0.8), 0.006); t.box("trim2", (0.62, 0.05, 1.2), (0, 0.15, 0.6), 0.012)
for x, m in ((-0.2, "gasblue"), (0, "gaswhite"), (0.2, "gasgreen")):
    t.cyl(m, 0.085, 1.05, (x, 0, 0.58), 24, "Z", 0.02); t.cyl(m, 0.08, 0.1, (x, 0, 1.15), 24, "Z", 0, 0.03); t.cyl("bronze", 0.022, 0.07, (x, 0, 1.23), 10); t.cyl("steel", 0.035, 0.022, (x, 0, 1.28), 12); t.cyl("label", 0.0865, 0.14, (x, 0, 0.8), 24, "Z", 0)
finish()
out = HERE.parents[1] / "apps/web/src/assets/med"; out.mkdir(parents=True, exist_ok=True)
pack(out / "kit.glb")
