"""The bridge of the Long Watch (apps/web/src/war/bridgeFine.ts): deck, the step and the table in slices, window bays, side walls, desks, ceiling
-> assets/bridge/kit.glb. Metres, the deck at 0. A slice is centred on -y and goes round the middle of the table."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from shape import *  # noqa: F403

HIGH = 4.6


def arc(t, m, r0, r1, z0, z1, wide, n=6, bevel=0.01, gap=0.008, mid=0.0):
    """A solid slice of a ring, `wide` across in turns."""
    b = bmesh.new(); rows = []
    for i in range(n + 1):
        a = -Q + (mid + (i / n - 0.5) * wide) * math.tau
        row = []
        for r, z in ((r0, z0), (r1, z0), (r1, z1), (r0, z1)):
            s = (0.5 - i / n) * 2 * gap if i in (0, n) else 0
            row.append(b.verts.new((r * math.cos(a) - s * math.sin(a), r * math.sin(a) + s * math.cos(a), z)))
        rows.append(row)
    for p, q in zip(rows, rows[1:]):
        for k in range(4):
            b.faces.new((p[k], q[k], q[(k + 1) % 4], p[(k + 1) % 4]))
    b.faces.new(rows[0][::-1]); b.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    worn = []
    if bevel:
        b.normal_update()
        edges = [e for e in b.edges if len(e.link_faces) == 2 and e.link_faces[0].normal.angle(e.link_faces[1].normal) > 0.8]
        worn = bmesh.ops.bevel(b, geom=edges, offset=bevel, segments=1, affect="EDGES", profile=0.6)["faces"]
    b.normal_update()
    return t.take(b, m, worn=worn)


def skin(t, m, prof, wide, n=8):
    """A slice of something turned on a lathe: (radius, height) from the bottom up, seen from outside."""
    b = bmesh.new()
    at = [[b.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in prof] for a in (-Q + (i / n - 0.5) * wide * math.tau for i in range(n + 1))]
    for p, q in zip(at, at[1:]):
        for k in range(len(prof) - 1):
            b.faces.new((p[k], q[k], q[k + 1], p[k + 1]))
    b.normal_update()
    return t.take(b, m)


def keys(t, x, y, z, nx, ny, step=0.055, tilt=0.0, size=0.04, lit=0.22):
    for i in range(nx):
        for j in range(ny):
            m = rnd.choice(("led", "led", "amberled", "greenled")) if rnd.random() < lit else rnd.choice(("bare", "trim2", "dark"))
            dy = (j - (ny - 1) / 2) * step
            t.box(m, (size, size * 0.72, 0.014), (x + (i - (nx - 1) / 2) * step, y + dy * math.cos(tilt), z + dy * math.sin(tilt)), 0.003, (tilt, 0, 0))


def cable(t, m, a, b, r=0.014, sag=0.12, n=7):
    a, b = Vector(a), Vector(b)
    t.pipe(m, [a.lerp(b, i / n) - Vector((0, 0, math.sin(i / n * math.pi) * sag)) for i in range(n + 1)], r, 6)


# ---- the deck, a tile of 1.5 m to a piece
def tile(name, plates, grid=None):
    t = Thing(name); t.box("dark", (1.5, 1.5, 0.05), (0, 0, -0.1), 0)
    for x, y, w, d in plates:
        t.box("deck", (w - 0.014, d - 0.014, 0.08), (x, y, -0.04), 0.008)
        for i in (-1, 1):
            for j in (-1, 1):
                t.cyl("bare", 0.014, 0.006, (x + i * (w / 2 - 0.05), y + j * (d / 2 - 0.05), 0.001), 6, "Z", 0)
    if grid:
        x, y, w, d = grid
        t.box("trim2", (w - 0.01, d - 0.01, 0.03), (x, y, -0.07), 0)
        n = round(w / 0.045)
        for i in range(n):
            t.box("bare", (0.014, d - 0.03, 0.045), (x - w / 2 + (i + 0.5) * w / n, y, -0.026), 0)
        for k in (-1, 0, 1):
            t.box("bare", (w - 0.02, 0.014, 0.04), (x, y + k * d * 0.33, -0.03), 0)


tile("br_deck_a", [(0, 0, 1.5, 1.5)])
tile("br_deck_b", [(-0.375, 0, 0.75, 1.5), (0.375, 0.375, 0.75, 0.75), (0.375, -0.375, 0.75, 0.75)])
tile("br_deck_c", [(0, 0.45, 1.5, 0.6), (0, -0.55, 1.5, 0.4)], (0, -0.1, 1.5, 0.5))

# ---- the step round the table: 24 slices
t = Thing("br_step"); S = 1 / 24
arc(t, "dark", 2.1, 4.06, -0.02, 0.085, S, gap=0)
arc(t, "deck", 2.3, 3.12, 0.06, 0.12, S); arc(t, "deck", 3.135, 3.9, 0.06, 0.12, S)
arc(t, "tread", 3.915, 4.12, 0.05, 0.126, S, bevel=0.014); arc(t, "trim", 3.895, 3.913, 0.06, 0.122, S, bevel=0, gap=0)
arc(t, "lamp", 4.055, 4.075, 0.018, 0.04, S, bevel=0, gap=0.03)
for r in (2.38, 3.05, 3.2, 3.84):
    for a in (-0.42, 0.42):
        k = -Q + a * S * math.tau
        t.cyl("bare", 0.013, 0.006, (r * math.cos(k), r * math.sin(k), 0.121), 6, "Z", 0)

# ---- the table: 12 slices of a drum that opens out to a rim, with desks let into it
t = Thing("br_table"); S = 1 / 12
skin(t, "dark", [(2.24, 0.11), (2.24, 0.2), (2.1, 0.24), (2.1, 0.3)], S)
arc(t, "lamp", 2.1, 2.128, 0.235, 0.262, S, bevel=0, gap=0.0)
skin(t, "wall", [(2.1, 0.3), (2.12, 0.34), (2.3, 0.66), (2.56, 0.8)], S)
for a in (-0.25, 0.25):  # two panels to a slice, standing off the drum
    b = bmesh.new()
    w = 0.47
    rows = []
    for u in (-1, 1):
        ang = -Q + (a + u * 0.235) * S * math.tau
        rows.append([b.verts.new((r * math.cos(ang), r * math.sin(ang), z)) for r, z in ((2.135, 0.36), (2.325, 0.66), (2.5, 0.757), (2.1, 0.5))])
    p, q = rows
    worn = [b.faces.new((p[0], q[0], q[1], p[1])), b.faces.new((p[1], q[1], q[2], p[2]))]
    for f in rows:
        b.faces.new(f[:3] if f is p else f[2::-1])
    b.faces.new((q[0], p[0], p[2], q[2]))
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    top = bmesh.ops.bevel(b, geom=[e for e in b.edges if len(e.link_faces) == 2], offset=0.012, segments=1, affect="EDGES", profile=0.6)["faces"]
    b.normal_update(); t.take(b, "navy" if a < 0 else "wall", worn=top)
for i in range(6):
    z = 0.42 + i * 0.03; r = 2.16 + i * 0.019
    t.box("dark", (0.3, 0.02, 0.014), (-0.27, -r - 0.012, z), 0, (0.55, 0, 0))
t.box("trim2", (0.09, 0.1, 0.5), (0, -2.24, 0.54), 0.02, (0.53, 0, 0))
for z in (0.38, 0.7):
    t.cyl("bare", 0.014, 0.02, (0, -2.19 - (z - 0.38) * 0.6, z), 6, "Y", 0)
# The rim: a padded edge, a sloping strip of controls, and the projector's ring.
skin(t, "trim2", [(2.56, 0.8), (2.72, 0.81), (2.79, 0.85), (2.8, 0.9), (2.77, 0.94), (2.72, 0.95)], S)
arc(t, "lamp", 2.795, 2.815, 0.862, 0.882, S, bevel=0, gap=0)
skin(t, "dark", [(2.72, 0.95), (2.7, 0.955), (2.44, 0.985), (2.42, 0.985)], S)
skin(t, "bare", [(2.42, 0.985), (2.4, 0.99), (2.37, 0.985), (2.36, 0.95)], S)
skin(t, "dark", [(2.36, 0.95), (2.0, 0.945), (1.98, 0.955), (1.94, 0.955), (1.92, 0.945), (1.2, 0.94), (1.18, 0.95), (1.14, 0.95), (1.12, 0.94), (0.01, 0.94)], S)
for a in (-0.3, 0.0, 0.3):
    k = -Q + a * S * math.tau
    R = Matrix.Rotation(a * S * math.tau, 4, "Z")
    def on(u, r, z):
        return tuple(R @ Vector((u, -r, z)))
    if a:
        t.box("glass", (0.3, 0.17, 0.006), on(0, 2.575, 0.975), 0.002, (0.115, 0, a * S * math.tau))
        for u in range(4):
            t.box(rnd.choice(("led", "amberled", "bare", "led")), (0.04, 0.02, 0.01), on(-0.1 + u * 0.065, 2.685, 0.962), 0.002, (0.115, 0, a * S * math.tau))
    else:
        for u in range(4):
            for v in range(3):
                t.box(rnd.choice(("bare", "bare", "trim2", "led", "amberled")), (0.034, 0.03, 0.014), on(-0.075 + u * 0.05, 2.5 + v * 0.055, 0.987 - v * 0.0065), 0.003, (0.115, 0, 0))
        t.cyl("bare", 0.028, 0.03, on(0.15, 2.56, 0.99), 14); t.cyl("dark", 0.021, 0.02, on(0.15, 2.56, 1.008), 14)
# A rail to hold on to.
k = S * math.tau / 2
t.pipe("bare", [(2.9 * math.cos(-Q + x), 2.9 * math.sin(-Q + x), 0.86) for x in (-k, -k * 0.6, -k * 0.2, k * 0.2, k * 0.6, k)], 0.017, 8)
t.box("trim2", (0.035, 0.12, 0.03), (0, -2.85, 0.855), 0.006)
# The projector at the heart of it.
t = Thing("br_lens")
t.cyl("dark", 0.62, 0.05, (0, 0, 0.955), 48); t.cyl("bare", 0.54, 0.05, (0, 0, 0.965), 48); t.cyl("glass", 0.46, 0.05, (0, 0, 0.972), 48); t.ring("lamp", 0.5, 0.008, (0, 0, 0.992), 48)
for i in range(12):
    a = i / 12 * math.tau
    t.box("trim2", (0.05, 0.09, 0.05), (0.66 * math.cos(a), 0.66 * math.sin(a), 0.965), 0.008, (0, 0, a + Q))

# ---- a bay of the window, 3.6 m wide, the glass at y = 0 and the room on its -y side
t = Thing("br_window")
t.box("dark", (3.6, 0.5, 0.14), (0, 0.02, 0.07), 0.01); t.box("wall", (3.6, 0.44, 0.74), (0, 0.04, 0.5), 0)
for i in range(4):
    x = -1.35 + i * 0.9
    t.box("wall", (0.84, 0.06, 0.5), (x, -0.2, 0.44), 0.02)
    if i in (0, 3):
        louvre(t, 0.5, 0.22, x, -0.235, 0.44, 5)
    else:
        t.box("navy", (0.62, 0.02, 0.3), (x, -0.235, 0.44), 0.01); t.box("bare", (0.16, 0.03, 0.03), (x, -0.25, 0.53), 0.008)
    bolts(t, (x - 0.37, x + 0.37), (0.24, 0.64), -0.232, 0.01)
t.box("trim2", (3.6, 0.62, 0.07), (0, -0.04, 0.9), 0.016); t.box("dark", (3.6, 0.1, 0.07), (0, -0.25, 0.81), 0.01); t.box("lamp", (3.3, 0.02, 0.024), (0, -0.305, 0.81), 0.003)
for i, x in enumerate((-1.1, 0.35, 1.2)):  # things left along the sill
    keys(t, x, -0.24, 0.94, 5, 2, 0.05)
t.box("dark", (3.6, 0.16, 0.1), (0, 0.02, 0.98), 0.02, (0.3, 0, 0)); t.box("dark", (3.6, 0.2, 0.12), (0, 0.02, 4.0), 0.02)
# Over it: a deep header with a light under it, pipes and vents.
t.box("trim2", (3.6, 0.7, 0.09), (0, -0.05, 4.08), 0.02); t.box("wall", (3.6, 0.5, 0.5), (0, 0.02, 4.36), 0)
t.box("lamp", (3.2, 0.03, 0.02), (0, -0.3, 4.03), 0.003)
for x in (-1.2, 0, 1.2):
    t.box("wall", (1.12, 0.06, 0.34), (x, -0.25, 4.36), 0.02); bolts(t, (x - 0.5, x + 0.5), (4.24, 4.48), -0.283, 0.01)
louvre(t, 0.7, 0.18, 0, -0.29, 4.36, 4)
t.pipe("copper", [(-1.8, -0.36, 4.2), (1.8, -0.36, 4.2)], 0.026, 8); t.pipe("bare", [(-1.8, -0.36, 4.27), (1.8, -0.36, 4.27)], 0.018, 8)
for x in (-1.5, -0.5, 0.5, 1.5):
    t.box("dark", (0.05, 0.12, 0.17), (x, -0.33, 4.235), 0.008)
# Thin bars that hold the panes.
t.box("trim2", (0.05, 0.1, 3.05), (0, 0.06, 2.5), 0.012)
t.box("clear", (3.5, 0.012, 3.0), (0, 0.06, 2.5), 0)
t = Thing("br_post")
t.box("trim2", (0.3, 0.62, HIGH), (0, 0.0, HIGH / 2), 0.03)
for s in (-1, 1):
    t.box("dark", (0.05, 0.2, 3.1), (s * 0.165, 0.08, 2.5), 0.01)
    t.box("wall", (0.05, 0.3, 3.0), (s * 0.155, -0.15, 2.5), 0.012)
t.box("wall", (0.2, 0.06, 3.3), (0, -0.325, 2.45), 0.02); t.box("dark", (0.07, 0.03, 2.7), (0, -0.355, 2.5), 0.006)
for z in (1.05, 1.75, 2.45, 3.15, 3.85):
    t.box("trim2", (0.24, 0.05, 0.07), (0, -0.36, z), 0.012); bolts(t, (-0.08, 0.08), (z,), -0.39, 0.011)
t.box("warm", (0.03, 0.012, 0.16), (0, -0.373, 1.4), 0.003)
t.box("dark", (0.36, 0.72, 0.2), (0, -0.02, 0.1), 0.02); t.box("wall", (0.34, 0.66, 0.7), (0, -0.02, 0.55), 0.03)

# ---- the side walls, 3.4 m to a bay, looking to -y from y = 0
def wall(name, upper):
    t = Thing(name); W = 3.4
    t.box("dark", (W, 0.1, HIGH), (0, 0.15, HIGH / 2), 0)
    t.box("dark", (W, 0.5, 0.12), (0, -0.1, 0.06), 0.01); t.box("lamp", (2.7, 0.012, 0.02), (0, -0.352, 0.09), 0.002)
    for i, m in enumerate(("wall", "navy", "wall")):
        x = -1.0 + i
        t.box(m, (0.96, 0.4, 0.66), (x, -0.08, 0.47), 0.024); bolts(t, (x - 0.42, x + 0.42), (0.2, 0.74), -0.283, 0.011)
        if i == 1:
            t.box("dark", (0.5, 0.02, 0.36), (x, -0.285, 0.47), 0.01)
            for k in range(5):
                t.box("bare", (0.44, 0.02, 0.02), (x, -0.295, 0.34 + k * 0.064), 0.003)
        else:
            t.box("bare", (0.22, 0.04, 0.03), (x, -0.3, 0.66), 0.01); t.box("trim", (0.2, 0.006, 0.05), (x + 0.28, -0.283, 0.3), 0)
    # A ledge of controls.
    t.box("trim2", (W - 0.3, 0.56, 0.07), (0, -0.14, 0.86), 0.018); t.box("dark", (W - 0.5, 0.36, 0.05), (0, -0.2, 0.93), 0.014, (0.24, 0, 0))
    for x in (-1.15, -0.42, 0.42, 1.15):
        keys(t, x, -0.2, 0.962, 9, 4, 0.058, 0.24)
    for x in (-0.78, 0.0, 0.78):
        t.cyl("bare", 0.03, 0.03, (x, -0.16, 0.98), 14); t.cyl("trim2", 0.022, 0.05, (x, -0.16, 0.99), 14)
    upper(t)
    # Cable trays and pipes, then the light, then vents to the ceiling.
    t.box("trim2", (W, 0.34, 0.05), (0, -0.02, 3.2), 0.01)
    for k, (y, m, r) in enumerate(((-0.12, "copper", 0.032), (-0.03, "bare", 0.024), (0.05, "trim2", 0.03))):
        t.pipe(m, [(-W / 2, y, 3.27 + k * 0.012), (W / 2, y, 3.27 + k * 0.012)], r, 8)
    for x in (-1.3, -0.45, 0.45, 1.3):
        t.box("dark", (0.05, 0.3, 0.12), (x, -0.03, 3.28), 0.008)
    t.box("dark", (W - 0.4, 0.2, 0.18), (0, -0.02, 3.56), 0.02); t.box("warm", (W - 0.7, 0.03, 0.05), (0, -0.125, 3.56), 0.006)
    t.box("wall", (W - 0.3, 0.16, 0.03), (0, -0.06, 3.67), 0.008)
    for x in (-1.05, 0, 1.05):
        t.box("wall", (1.0, 0.1, 0.72), (x, 0.06, 4.12), 0.024); bolts(t, (x - 0.43, x + 0.43), (3.84, 4.4), 0.007, 0.011)
    louvre(t, 0.7, 0.34, 0, 0.0, 4.12, 6)


def screen(t):
    """A deep frame for a picture 2.3 by 1.3 m, its middle 2.15 m up at y = -0.06."""
    t.box("dark", (2.6, 0.12, 1.62), (0, 0.06, 2.15), 0.03)
    for s in (-1, 1):
        t.box("trim2", (2.56, 0.16, 0.13), (0, 0.0, 2.15 + s * 0.73), 0.02); t.box("trim2", (0.12, 0.16, 1.5), (s * 1.22, 0.0, 2.15), 0.02)
        t.box("wall", (0.34, 0.1, 1.9), (s * 1.5, 0.06, 2.1), 0.02); t.box("dark", (0.2, 0.03, 0.62), (s * 1.5, 0.0, 2.5), 0.008)
        for k in range(5):
            t.box(rnd.choice(("led", "amberled", "bare", "greenled")), (0.13, 0.014, 0.05), (s * 1.5, -0.02, 2.28 + k * 0.11), 0.004)
        t.cyl("bare", 0.07, 0.03, (s * 1.5, 0.0, 1.95), 20, "Y"); t.cyl("glass", 0.055, 0.036, (s * 1.5, -0.004, 1.95), 20, "Y"); t.cyl("bare", 0.07, 0.03, (s * 1.5, 0.0, 1.75), 20, "Y"); t.cyl("glass", 0.055, 0.036, (s * 1.5, -0.004, 1.75), 20, "Y")
        cable(t, "dark", (s * 1.42, -0.02, 1.62), (s * 1.3, -0.05, 1.06), 0.016, 0.1)
    bolts(t, (-1.2, -0.6, 0.6, 1.2), (1.42, 2.88), -0.085, 0.011)
    t.box("trim", (0.3, 0.008, 0.04), (-0.9, -0.083, 1.42), 0)


def racks(t):
    """Two racks of equipment with a small picture (0.7 by 0.45 m, 2.45 m up, at x = 0), and lockers."""
    t.box("wall", (3.3, 0.1, 2.1), (0, 0.1, 2.1), 0.02)
    for x in (-1.15, 1.15):
        t.box("trim2", (0.95, 0.26, 2.0), (x, 0.0, 2.12), 0.02)
        for k in range(6):
            z = 1.26 + k * 0.325; m = ("wall", "dark", "navy")[(k + (x > 0)) % 3]
            t.box(m, (0.84, 0.05, 0.29), (x, -0.125, z), 0.01)
            for s in (-1, 1):
                t.pipe("bare", [(x + s * 0.38, -0.15, z - 0.08), (x + s * 0.38, -0.2, z - 0.08), (x + s * 0.38, -0.2, z + 0.08), (x + s * 0.38, -0.15, z + 0.08)], 0.008, 6)
            if k % 3 == 0:
                for i in range(9):
                    t.box("dark", (0.04, 0.012, 0.18), (x - 0.24 + i * 0.06, -0.15, z), 0)
            elif k % 3 == 1:
                for i in range(8):
                    for j in range(2):
                        t.box(rnd.choice(("led", "greenled", "bare", "bare", "amberled", "dark")), (0.03, 0.014, 0.03), (x - 0.25 + i * 0.07, -0.153, z - 0.05 + j * 0.1), 0.003)
            else:
                t.cyl("bare", 0.05, 0.03, (x - 0.2, -0.155, z), 16, "Y"); t.cyl("dark", 0.036, 0.05, (x - 0.2, -0.16, z), 16, "Y"); t.box("glass", (0.34, 0.012, 0.14), (x + 0.1, -0.15, z), 0.004)
    t.box("trim2", (1.16, 0.2, 0.62), (0, 0.0, 2.45), 0.03); t.box("dark", (0.8, 0.05, 0.53), (0, -0.09, 2.45), 0.012)
    t.box("navy", (1.1, 0.16, 0.8), (0, 0.02, 1.62), 0.03); t.box("bare", (0.05, 0.05, 0.24), (0.42, -0.08, 1.62), 0.01); t.box("trim", (0.9, 0.006, 0.06), (0, -0.062, 1.3), 0)
    for k in range(3):
        cable(t, "dark", (-0.66 + k * 0.03, -0.06, 2.95), (0.66 - k * 0.04, -0.06, 2.95), 0.014, 0.1 + k * 0.03)


wall("br_wall_a", screen); wall("br_wall_b", racks)
t = Thing("br_rib")
t.box("trim2", (0.34, 0.56, HIGH), (0, -0.1, HIGH / 2), 0.03); t.box("wall", (0.44, 0.1, HIGH - 0.2), (0, -0.38, HIGH / 2), 0.025)
for i in range(8):
    z = 0.5 + i * 0.52
    t.cyl("dark", 0.075, 0.03, (0, -0.425, z), 20, "Y"); t.cyl("bare", 0.095, 0.02, (0, -0.424, z), 20, "Y", 0.004)
    bolts(t, (-0.17, 0.17), (z + 0.26,), -0.435, 0.012)
for s in (-1, 1):
    t.pipe("dark", [(s * 0.2, -0.2, 0.1), (s * 0.2, -0.2, HIGH - 0.1)], 0.028, 8); t.pipe("copper", [(s * 0.2, -0.28, 0.1), (s * 0.2, -0.28, HIGH - 0.1)], 0.014, 6)
    for z in (1.1, 2.1, 3.1, 4.1):
        t.box("bare", (0.05, 0.16, 0.05), (s * 0.19, -0.23, z), 0.008)
t.box("dark", (0.5, 0.66, 0.24), (0, -0.12, 0.12), 0.03)

# ---- a desk by the window, 1.9 m wide; the one who works at it stands on its -y side. Pictures: 1.0 by 0.56 in the middle, two of 0.46 by 0.5
t = Thing("br_desk")
t.box("dark", (1.84, 0.66, 0.1), (0, 0.02, 0.05), 0.012)
for s in (-1, 1):
    t.box("wall", (0.5, 0.7, 0.74), (s * 0.68, 0.02, 0.46), 0.03); t.box("navy", (0.4, 0.02, 0.5), (s * 0.68, -0.335, 0.45), 0.012); t.box("bare", (0.14, 0.035, 0.03), (s * 0.68, -0.35, 0.62), 0.01)
    bolts(t, (s * 0.68 - 0.17, s * 0.68 + 0.17), (0.24, 0.66), -0.345, 0.01)
t.box("trim2", (0.9, 0.5, 0.7), (0, 0.12, 0.46), 0.02); louvre(t, 0.6, 0.3, 0, -0.135, 0.42, 6)
t.box("trim2", (1.96, 0.86, 0.06), (0, -0.02, 0.87), 0.02); t.box("lamp", (1.8, 0.012, 0.018), (0, -0.452, 0.87), 0.002)
t.box("dark", (1.8, 0.4, 0.05), (0, -0.2, 0.93), 0.014, (0.2, 0, 0))
keys(t, -0.5, -0.2, 0.963, 11, 5, 0.058, 0.2); keys(t, 0.35, -0.2, 0.963, 7, 5, 0.058, 0.2, lit=0.4)
t.cyl("bare", 0.05, 0.03, (0.72, -0.2, 0.97), 20); t.cyl("dark", 0.02, 0.14, (0.72, -0.2, 1.04), 12); t.cyl("trim2", 0.03, 0.05, (0.72, -0.2, 1.12), 12)
for x, w, a in ((0, 1.06, 0), (-0.78, 0.52, 0.42), (0.78, 0.52, -0.42)):
    y = 0.16 if not x else 0.06
    R = (-0.12, 0, a)
    t.box("dark", (w, 0.05, 0.62 if not x else 0.56), (x, y, 1.36), 0.016, R); t.box("trim2", (w * 0.5, 0.09, 0.3), (x, y + 0.05, 1.3), 0.02, R)
    t.box("trim2", (0.08, 0.06, 0.3), (x, y + 0.1, 1.04), 0.012)
cable(t, "dark", (-0.3, 0.22, 1.2), (-0.62, 0.3, 0.9), 0.012, 0.06); cable(t, "dark", (0.25, 0.22, 1.2), (0.6, 0.3, 0.9), 0.012, 0.08)
t.cyl("bare", 0.038, 0.09, (-0.88, -0.28, 0.99), 18); t.box("dark", (0.2, 0.28, 0.012), (0.12, 0.05, 0.91), 0.004, (0, 0, 0.3))

# ---- a chair, looking to +y at a desk
t = Thing("br_chair")
t.cyl("trim2", 0.27, 0.04, (0, 0, 0.02), 24); t.cyl("bare", 0.045, 0.4, (0, 0, 0.24), 14)
t.box("pad", (0.5, 0.5, 0.1), (0, 0, 0.48), 0.035); t.box("dark", (0.54, 0.54, 0.05), (0, 0, 0.42), 0.02)
t.box("pad", (0.48, 0.1, 0.62), (0, -0.27, 0.92), 0.035, (0.14, 0, 0)); t.box("dark", (0.5, 0.05, 0.7), (0, -0.325, 0.88), 0.02, (0.14, 0, 0)); t.box("pad", (0.3, 0.1, 0.16), (0, -0.34, 1.32), 0.035, (0.14, 0, 0))
t.box("trim2", (0.1, 0.06, 0.4), (0, -0.33, 0.62), 0.014)
for s in (-1, 1):
    t.box("dark", (0.06, 0.34, 0.04), (s * 0.3, 0.0, 0.7), 0.014); t.box("trim2", (0.04, 0.05, 0.26), (s * 0.3, -0.06, 0.57), 0.008)

# ---- overhead: a ring of lights round the opening in 24 slices, and tiles of 1.7 m, their undersides at 0
t = Thing("br_halo"); S = 1 / 24
arc(t, "trim2", 5.3, 5.6, -0.34, 0.1, S, bevel=0.03); arc(t, "wall", 5.6, 6.9, -0.16, 0.0, S, bevel=0.02); arc(t, "dark", 5.5, 7.1, -0.02, 0.06, S, gap=0)
arc(t, "pane", 5.38, 5.52, -0.36, -0.335, S, bevel=0.004, gap=0.05); arc(t, "lamp", 5.285, 5.3, -0.14, -0.11, S, bevel=0, gap=0.02)
arc(t, "trim2", 5.95, 6.05, -0.22, -0.1, S, bevel=0.012); arc(t, "trim2", 6.5, 6.6, -0.22, -0.1, S, bevel=0.012)
t.box("trim2", (0.14, 1.3, 0.16), (0, -6.25, -0.2), 0.02); bolts(t, (0,), (-0.2,), -5.59, 0.02)
t = Thing("br_ceil_a"); t.box("dark", (1.7, 1.7, 0.05), (0, 0, 0.03), 0); t.box("wall", (1.62, 1.62, 0.08), (0, 0, -0.03), 0.024); t.box("trim2", (1.7, 0.14, 0.2), (0, 0.78, -0.09), 0.02)
for x in (-0.7, 0.7):
    for y in (-0.7, 0.6):
        t.cyl("bare", 0.018, 0.02, (x, y, -0.075), 6, "Z", 0)
t = Thing("br_ceil_b"); t.box("dark", (1.7, 1.7, 0.05), (0, 0, 0.03), 0); t.box("trim2", (1.7, 0.14, 0.2), (0, 0.78, -0.09), 0.02)
t.box("wall", (0.5, 1.5, 0.08), (-0.55, -0.05, -0.03), 0.02); t.box("wall", (0.5, 1.5, 0.08), (0.55, -0.05, -0.03), 0.02); t.box("dark", (0.5, 1.5, 0.05), (0, -0.05, -0.02), 0.012); t.box("pane", (0.16, 1.3, 0.03), (0, -0.05, -0.055), 0.006)
for x in (-0.14, 0.14):
    t.pipe("bare", [(x, -0.85, -0.07), (x, 0.7, -0.07)], 0.018, 6)
finish()
out = HERE.parents[1] / "apps/web/src/assets/bridge"; out.mkdir(parents=True, exist_ok=True)
pack(out / "kit.glb")
