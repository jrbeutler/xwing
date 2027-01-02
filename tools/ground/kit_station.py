"""The space station's own pieces: deck plates, bulkheads that join at any corner, doorways, windows, pipes, desks, the outer structure and the
boarding craft -> battlefield/station/kit.glb. See kit.py."""
import math, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from shape import *  # noqa: F403

HIGH, THICK = 1.85, 0.72  # as in battlefieldStation.ts

# ---- the deck, a tile to a piece, its top at 0
def plate(t, x, y, w, d, m="deck", z=0.0, bolt=True):
    t.box(m, (w - 0.016, d - 0.016, 0.08), (x, y, z - 0.04), 0.012)
    if bolt:
        for i in (-1, 1):
            for j in (-1, 1):
                t.cyl("bare", 0.017, 0.008, (x + i * (w / 2 - 0.06), y + j * (d / 2 - 0.06), z + 0.002), 6, "Z", 0)


t = Thing("deck_a"); t.box("dark", (1.5, 1.5, 0.05), (0, 0, -0.08), 0); plate(t, 0, 0, 1.5, 1.5)
t = Thing("deck_b"); t.box("dark", (1.5, 1.5, 0.05), (0, 0, -0.08), 0); plate(t, -0.375, 0, 0.75, 1.5); plate(t, 0.375, 0.375, 0.75, 0.75); plate(t, 0.375, -0.375, 0.75, 0.75)
t = Thing("deck_c"); t.box("dark", (1.5, 1.5, 0.05), (0, 0, -0.08), 0)
for y in (-0.5, 0.5):
    plate(t, 0, y, 1.5, 0.5)
plate(t, -0.5, 0, 0.5, 0.5); plate(t, 0.5, 0, 0.5, 0.5)
t.box("trim2", (0.48, 0.48, 0.03), (0, 0, -0.03), 0.008)
for i in range(7):
    t.box("bare", (0.44, 0.024, 0.03), (0, -0.19 + i * 0.063, -0.014), 0.005)
t = Thing("deck_d"); t.box("dark", (1.5, 1.5, 0.05), (0, 0, -0.08), 0); plate(t, 0, 0.27, 1.5, 0.96); plate(t, 0, -0.62, 1.5, 0.26)
t.box("trim2", (1.5, 0.28, 0.02), (0, -0.35, -0.05), 0)
for k in range(2):
    t.pipe("bare", [(-0.75, -0.42 + k * 0.1, -0.03), (0.75, -0.42 + k * 0.1, -0.03)], 0.026, 6)
for x in (-0.5, 0, 0.5):
    t.box("bare", (0.05, 0.28, 0.02), (x, -0.35, -0.004), 0.005)
t = Thing("grate"); t.box("dark", (1.5, 1.5, 0.05), (0, 0, -0.14), 0)
for s in (-1, 1):
    t.box("trim2", (1.48, 0.07, 0.1), (0, s * 0.705, -0.04), 0.01); t.box("trim2", (0.07, 1.34, 0.1), (s * 0.705, 0, -0.04), 0.01)
    t.pipe("bare", [(-0.66, s * 0.3, -0.1), (0.66, s * 0.3, -0.1)], 0.045, 8)
for i in range(17):
    t.box("bare", (0.02, 1.34, 0.05), (-0.64 + i * 0.08, 0, -0.022), 0)
for y in (-0.335, 0, 0.335):
    t.box("bare", (1.34, 0.022, 0.04), (0, y, -0.025), 0)

# ---- bulkheads. `run`: a tile of straight wall along x. `post` and `arm` make every corner, the arm reaching toward +x from the post to the tile's edge
def foot(t, w, x=0.0, along=True):
    t.box("dark", (w, THICK + 0.14, 0.2), (x, 0, 0.1), 0.02); t.box("trim2", (w, THICK + 0.1, 0.1), (x, 0, HIGH - 0.13), 0.014)
    t.box("white", (w, THICK, HIGH - 0.1), (x, 0, HIGH / 2), 0); t.box("cut", (w, THICK + 0.1, 0.06), (x, 0, HIGH + 0.03), 0.012)


def run(name, feature):
    t = Thing(name); foot(t, 1.5)
    for f in (0, 2 * Q):
        def draw(s, f=f):
            y = -THICK / 2
            s.box("lamp", (1.16, 0.02, 0.03), (0, y - 0.035, 0.3), 0.004); s.box("dark", (1.3, 0.05, 0.08), (0, y - 0.01, 0.3), 0.01)
            for x in (-0.72, 0.72):
                s.box("trim2", (0.05, 0.08, 1.46), (x, y - 0.005, 1.0), 0.01)
            feature(s, y)
        t.side(f, draw)


def smooth(s, y):
    for x, w in ((-0.46, 0.44), (0, 0.44), (0.46, 0.44)):
        s.box("white", (w, 0.06, 0.78), (x, y - 0.005, 1.22), 0.03); s.box("white", (w, 0.05, 0.34), (x, y - 0.005, 0.58), 0.02)
    bolts(s, (-0.64, -0.28, 0.28, 0.64), (0.89, 1.55), y - 0.035, 0.012)


def services(s, y):
    s.box("trim2", (1.34, 0.03, 1.2), (0, y, 1.0), 0.01)
    for k, (z, m) in enumerate(((1.52, "bare"), (1.4, "trim"), (1.3, "bare"), (1.22, "trim2"))):
        s.pipe(m, [(-0.72, y - 0.05, z), (0.1 + k * 0.08, y - 0.05, z), (0.1 + k * 0.08, y - 0.05, 0.42)] if k < 3 else [(-0.72, y - 0.05, z), (0.72, y - 0.05, z)], 0.034 if k < 2 else 0.022, 10)
    for x in (-0.55, -0.1):
        s.box("dark", (0.05, 0.07, 0.4), (x, y - 0.035, 1.37), 0.008)
    s.box("white", (0.52, 0.12, 0.56), (-0.34, y - 0.04, 0.78), 0.02); s.box("screen", (0.2, 0.012, 0.1), (-0.42, y - 0.104, 0.92), 0)
    louvre(s, 0.4, 0.2, -0.34, y - 0.1, 0.66, 4); s.box("warm", (0.03, 0.012, 0.03), (-0.2, y - 0.104, 0.92), 0)
    s.box("white", (0.3, 0.06, 0.7), (0.52, y - 0.01, 0.85), 0.02)


def lockers(s, y):
    for i in range(3):
        x = -0.45 + i * 0.45
        s.box("paint", (0.43, 0.09, 1.16), (x, y - 0.015, 1.04), 0.022); s.box("dark", (0.26, 0.02, 0.1), (x, y - 0.06, 1.44), 0.006)
        for k in range(3):
            s.box("bare", (0.24, 0.02, 0.01), (x, y - 0.068, 1.41 + k * 0.03), 0)
        s.box("bare", (0.03, 0.05, 0.16), (x + 0.15, y - 0.075, 1.0), 0.008); s.box("trim", (0.43, 0.012, 0.05), (x, y - 0.062, 0.52), 0)


run("run_a", smooth); run("run_b", services); run("run_c", lockers)
t = Thing("bulk_post"); t.box("dark", (THICK + 0.14, THICK + 0.14, 0.2), (0, 0, 0.1), 0.02); t.box("trim2", (THICK + 0.1, THICK + 0.1, 0.1), (0, 0, HIGH - 0.13), 0.014)
t.box("white", (THICK, THICK, HIGH - 0.1), (0, 0, HIGH / 2), 0); t.box("cut", (THICK + 0.1, THICK + 0.1, 0.06), (0, 0, HIGH + 0.03), 0.012)
for i in range(4):
    def draw(s):
        y = -THICK / 2
        s.box("white", (0.52, 0.05, 1.22), (0, y - 0.005, 1.04), 0.03); s.box("trim2", (0.3, 0.02, 0.5), (0, y - 0.03, 1.2), 0.012); bolts(s, (-0.21, 0.21), (0.5, 1.58), y - 0.03, 0.012)
    t.side(i * Q, draw)
for x in (-1, 1):
    for y in (-1, 1):
        t.box("trim2", (0.1, 0.1, 1.46), (x * 0.33, y * 0.33, 1.0), 0.02)
t = Thing("arm"); L = 0.75 - THICK / 2; foot(t, L, THICK / 2 + L / 2)
for f in (-1, 1):
    t.box("white", (L - 0.05, 0.05, 1.2), (THICK / 2 + L / 2, f * (THICK / 2 + 0.005), 1.04), 0.025); t.box("lamp", (L * 0.7, 0.02, 0.03), (THICK / 2 + L / 2, f * (THICK / 2 + 0.03), 0.3), 0.004)
# Where a wall stops at a doorway, toward +x.
t = Thing("jamb"); t.box("trim2", (0.3, THICK + 0.26, HIGH + 0.08), (0.28, 0, (HIGH + 0.08) / 2), 0.035); t.box("trim", (0.2, THICK + 0.2, 0.04), (0.28, 0, HIGH + 0.1), 0.012)
t.box("dark", (0.04, THICK - 0.1, HIGH - 0.3), (0.43, 0, HIGH / 2), 0.01); t.box("warm", (0.02, 0.05, 1.2), (0.455, 0, 1.0), 0.006)
for s in (-1, 1):
    t.box("trim", (0.012, 0.09, HIGH - 0.34), (0.45, s * 0.24, HIGH / 2), 0); t.box("screen", (0.1, 0.012, 0.14), (0.28, s * (THICK / 2 + 0.137), 1.25), 0); t.box("dark", (0.16, 0.02, 0.22), (0.28, s * (THICK / 2 + 0.13), 1.25), 0.01)
t.cyl("dark", 0.06, 0.05, (0.3, 0, HIGH + 0.14), 12)

# ---- the outer wall: a bay of glass 3 m long with the deck on its -y side
t = Thing("bay")
t.box("white", (3.0, 0.4, 0.62), (0, 0, 0.3), 0.03); t.box("dark", (3.0, 0.5, 0.08), (0, 0, 0.64), 0.012); t.box("trim2", (3.0, 0.36, 0.18), (0, 0, HIGH - 0.08), 0.02); t.box("cut", (3.0, 0.42, 0.06), (0, 0, HIGH + 0.03), 0.012)
t.box("lamp", (2.5, 0.02, 0.03), (0, -0.215, 0.5), 0.004); t.box("dark", (2.7, 0.03, 0.08), (0, -0.2, 0.5), 0.008)
for x in (-1.5, 1.5):
    t.box("trim2", (0.24, 0.5, HIGH), (x, 0, HIGH / 2), 0.03)
for x in (-0.5, 0.5):
    t.box("trim2", (0.06, 0.16, 1.16), (x, 0, 1.24), 0.012)
for x in (-1.0, 0, 1.0):
    t.box("white", (0.8, 0.04, 0.3), (x, -0.2, 0.26), 0.014); bolts(t, (x - 0.34, x + 0.34), (0.16, 0.36), -0.225, 0.012)
t.box("glass", (2.76, 0.03, 1.14), (0, 0, 1.24), 0)
t = Thing("rail"); t.box("trim2", (3.0, 0.3, 0.14), (0, 0, 0.07), 0.02)
for x in (-1.49, -0.5, 0.5):
    t.box("bare", (0.05, 0.05, 0.5), (x, 0, 0.34), 0.008)
t.pipe("trim", [(-1.5, 0, 0.6), (1.5, 0, 0.6)], 0.035, 10); t.pipe("bare", [(-1.5, 0, 0.36), (1.5, 0, 0.36)], 0.016, 6)

# ---- pipes, a tile at a time along x, and the bends at their ends
t = Thing("pipes")
for z, y, r, m in ((0.3, -0.3, 0.2, "copper"), (0.3, 0.24, 0.2, "green"), (0.68, -0.03, 0.17, "white")):
    t.cyl(m, r, 1.5, (0, y, z), 24, "X", 0)
    for x in (-0.66, 0.66):
        t.cyl("bare", r + 0.055, 0.045, (x, y, z), 24, "X"); t.cyl("bare", r + 0.055, 0.045, (x + math.copysign(0.05, x), y, z), 24, "X")
        for k in range(8):
            a = k / 8 * math.tau; t.cyl("dark", 0.014, 0.13, (x + math.copysign(0.025, x), y + math.cos(a) * (r + 0.032), z + math.sin(a) * (r + 0.032)), 6, "X", 0)
    t.cyl("trim", r + 0.004, 0.1, (0.32, y, z), 24, "X", 0)
for x in (-0.3, 0.3):
    t.box("trim2", (0.09, 1.0, 0.1), (x, -0.03, 0.05), 0.012); t.box("trim2", (0.07, 0.1, 0.62), (x, -0.03, 0.3), 0.012); t.box("trim2", (0.07, 0.34, 0.06), (x, -0.03, 0.5), 0.012)
t = Thing("valve"); t.cyl("bare", 0.05, 0.16, (0, -0.03, 0.88), 12); t.ring("red", 0.13, 0.018, (0, -0.03, 0.96), 20)
for a in (0, 1.57):
    t.box("red", (0.24, 0.02, 0.014), (0, -0.03, 0.96), 0.003, (0, 0, a))

# ---- a desk a tile wide, and a low barricade a tile long
t = Thing("desk")
t.box("dark", (1.3, 0.62, 0.08), (0, 0, 0.04), 0.01); t.box("white", (1.26, 0.56, 0.62), (0, 0.02, 0.4), 0.03); t.box("trim2", (1.38, 0.78, 0.05), (0, -0.02, 0.74), 0.014)
t.box("dark", (1.2, 0.34, 0.035), (0, -0.2, 0.79), 0.01, (0.16, 0, 0))
for i in range(11):
    for j in range(3):
        t.box(rnd.choice(["bare", "bare", "dark", "lamp", "warm"]) if j == 0 else "bare", (0.05, 0.035, 0.014), (-0.5 + i * 0.1, -0.29 + j * 0.06, 0.8 + j * 0.01), 0.003)
for x in (-0.4, 0.4):
    t.box("dark", (0.72, 0.05, 0.42), (x, 0.2, 1.05), 0.018, (-0.12, 0, x * -0.3)); t.box("screen" if x < 0 else "screen2", (0.64, 0.01, 0.34), (x + 0.004, 0.172, 1.055), 0, (-0.12, 0, x * -0.3)); t.box("trim2", (0.1, 0.08, 0.3), (x, 0.24, 0.84), 0.01)
    t.box("white", (0.52, 0.03, 0.44), (x * 0.8, -0.27, 0.4), 0.012); t.box("white", (0.52, 0.03, 0.44), (x * 0.8, 0.31, 0.4), 0.012)
t = Thing("barricade")
t.box("trim2", (1.42, 0.72, 0.12), (0, 0, 0.06), 0.02); t.box("white", (1.38, 0.36, 0.7), (0, 0, 0.52), 0.05); t.box("trim2", (1.42, 0.44, 0.1), (0, 0, 0.92), 0.025)
for f in (0, 2 * Q):
    def draw(s):
        for x in (-0.44, 0, 0.44):
            s.box("white", (0.4, 0.05, 0.46), (x, -0.19, 0.5), 0.02)
        for i in range(8):
            s.box("trim" if i % 2 else "dark", (0.168, 0.014, 0.09), (-0.588 + i * 0.168, -0.222, 0.8), 0.002)
        for x in (-0.62, 0.62):
            s.box("trim2", (0.08, 0.3, 0.1), (x, -0.24, 0.3), 0.012, (0.9, 0, 0))
        s.box("lamp", (0.5, 0.012, 0.025), (0, -0.222, 0.22), 0)
    t.side(f, draw)

# ---- the boarding craft, its door toward -x at the origin and its nose toward +x
t = Thing("craft")


def body(t, m, ribs, seg=28, sharp=3.2):
    """A hull through sections (x, half width, bottom, top)."""
    b = bmesh.new(); rows = []
    for x, w, lo, hi in ribs:
        mid, h, q = (lo + hi) / 2, (hi - lo) / 2, []
        for i in range(seg):
            a = i / seg * math.tau; c, s = math.cos(a), math.sin(a)
            q.append(b.verts.new((x, math.copysign(abs(c) ** (2 / sharp), c) * w, mid + math.copysign(abs(s) ** (2 / sharp), s) * h)))
        rows.append(q)
    for p, q in zip(rows, rows[1:]):
        for i in range(seg):
            b.faces.new((p[i], p[(i + 1) % seg], q[(i + 1) % seg], q[i]))
    b.faces.new(rows[0]); b.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(b, faces=b.faces[:]); t.take(b, m)


body(t, "hullw", [(0.0, 1.55, -0.1, 2.35), (0.1, 1.72, -0.2, 2.5), (2.2, 1.95, -0.35, 2.72), (4.6, 1.95, -0.35, 2.62), (6.2, 1.6, -0.25, 2.15), (7.5, 1.05, 0.0, 1.5), (8.2, 0.6, 0.25, 1.05)])
body(t, "blue", [(0.9, 1.86, -0.3, 2.66), (0.95, 1.92, -0.33, 2.7), (1.3, 1.94, -0.35, 2.72), (1.35, 1.88, -0.32, 2.68)])
body(t, "visor", [(5.1, 1.35, 1.3, 2.44), (5.3, 1.5, 1.35, 2.5), (6.3, 1.3, 1.15, 2.14), (6.9, 1.0, 1.05, 1.8), (7.0, 0.85, 1.1, 1.7)], sharp=2.6)
for y in (-0.5, 0.5):
    t.box("trim2", (1.9, 0.07, 0.06), (6.05, y, 2.22), 0.01, (0, 0.34, 0))
t.box("trim2", (3.6, 1.4, 0.16), (2.9, 0, 2.72), 0.04); louvre_at = [(1.7, 0), (3.1, 0)]
for x, y in louvre_at:
    t.box("dark", (1.0, 0.9, 0.05), (x, y, 2.81), 0.01)
    for i in range(8):
        t.box("bare", (0.03, 0.84, 0.05), (x - 0.42 + i * 0.12, y, 2.84), 0.004, (0, 0.5, 0))
for s in (-1, 1):
    t.cyl("hullw", 0.62, 3.2, (2.0, s * 2.45, 1.15), 32, "X", 0.05); t.cyl("trim2", 0.68, 0.34, (0.62, s * 2.45, 1.15), 32, "X", 0.03); t.cyl("trim2", 0.66, 0.2, (3.5, s * 2.45, 1.15), 32, "X", 0.03)
    t.cyl("dark", 0.5, 0.1, (3.62, s * 2.45, 1.15), 28, "X"); t.cyl("bare", 0.2, 0.3, (3.66, s * 2.45, 1.15), 20, "X", top=0.02); t.cyl("dark", 0.5, 0.3, (0.38, s * 2.45, 1.15), 28, "X", 0.02, 0.58); t.cyl("lamp", 0.4, 0.02, (0.22, s * 2.45, 1.15), 24, "X", 0)
    t.box("trim2", (1.9, 0.7, 0.3), (2.0, s * 1.95, 1.0), 0.05)
    t.box("hullw", (2.3, 1.7, 0.14), (2.3, s * 3.7, 0.95), 0.05, (0, 0, -s * 0.16)); t.box("blue", (2.3, 0.3, 0.16), (2.12, s * 4.5, 0.95), 0.05, (0, 0, -s * 0.16)); t.box("warm" if s > 0 else "lime", (0.14, 0.05, 0.06), (2.8, s * 4.68, 0.95), 0)
    for x in (1.9, 2.9, 3.9):
        t.box("trim2", (0.62, 0.06, 0.4), (x, s * 1.95, 1.62), 0.05); t.box("pane", (0.46, 0.03, 0.26), (x, s * 1.98, 1.62), 0.03)
# ---- and the collar it is clamped to, its deck side at x 0
t = Thing("collar")
for s in (-1, 1):
    t.box("trim2", (0.5, 0.42, 2.5), (0.25, s * 2.3, 1.25), 0.05); t.box("lime", (0.02, 0.07, 1.9), (-0.01, s * 2.2, 1.15), 0.004); t.box("trim", (0.52, 0.1, 2.3), (0.25, s * 2.06, 1.2), 0.012)
    t.pipe("bare", [(0.5, s * 1.95, 0.3), (1.9, s * 1.95, 0.3)], 0.07, 12); t.pipe("trim", [(0.5, s * 1.95, 0.55), (1.9, s * 1.95, 0.55)], 0.045, 10)
t.box("trim2", (0.5, 5.0, 0.3), (0.25, 0, 2.6), 0.05); t.box("lime", (0.02, 2.6, 0.06), (-0.01, 0, 2.5), 0.004); t.box("dark", (1.7, 3.5, 0.16), (1.2, 0, -0.08), 0.02)
for i in range(6):
    t.box("tread", (0.25, 3.3, 0.03), (0.66 + i * 0.27, 0, 0.0), 0.006)

# ---- the structure round it: a length of the great ring (an eighteenth of a circle 46 m across its middle), girder, a solar wing and the hull's side
t = Thing("ring")
R, n = 46, 6
for i in range(n):
    a = (i + 0.5) / n * math.tau / 18 - math.tau / 36; c, s = math.cos(a), math.sin(a); w = R * math.tau / 18 / n
    M = lambda x, z: (c * (R + x), s * (R + x), z)
    t.box("hullw", (4.0, w * 1.06, 3.4), M(0, 0), 0.5, (0, 0, a)); t.box("trim2", (4.5, 0.5, 3.9), (math.cos(a + math.tau / 36 / n) * R, math.sin(a + math.tau / 36 / n) * R, 0), 0.3, (0, 0, a + math.tau / 36 / n))
    t.box("dark", (1.4, w * 0.8, 0.3), M(0, 1.75), 0.05, (0, 0, a)); t.box("trim2", (0.6, w * 0.6, 0.3), M(rnd.uniform(-1, 1), 1.9), 0.05, (0, 0, a))
    for x in (-2.02, 2.02):
        for z in (-0.35, 0.45):
            t.box("trim2", (0.1, w * 0.72, 0.5), M(x, z), 0.03, (0, 0, a))
            for k in range(4):
                if rnd.random() < 0.72:
                    q = (k - 1.5) * w * 0.17; t.box(rnd.choice(["pane", "pane", "warm", "lamp"]), (0.14, w * 0.12, 0.26), (c * (R + x) - s * q, s * (R + x) + c * q, z), 0, (0, 0, a))
t = Thing("girder")  # 3 m of it, along x
for y in (-1, 1):
    for z in (-1, 1):
        t.box("bare", (3.0, 0.12, 0.12), (0, y * 0.55, z * 0.55), 0.02)
for x in (-1.5, 0):
    for k in (-1, 1):
        t.box("trim2", (0.1, 1.1, 0.1), (x, 0, k * 0.55), 0.012); t.box("trim2", (0.1, 0.1, 1.1), (x, k * 0.55, 0), 0.012)
        t.pipe("bare", [(x, -0.55, k * 0.55), (x + 1.5, 0.55, k * 0.55)], 0.035, 6); t.pipe("bare", [(x, k * 0.55, -0.55), (x + 1.5, k * 0.55, 0.55)], 0.035, 6)
t.pipe("copper", [(-1.5, 0.1, -0.2), (1.5, 0.1, -0.2)], 0.12, 10); t.pipe("white", [(-1.5, -0.2, 0.1), (1.5, -0.2, 0.1)], 0.08, 10)
t = Thing("wing")  # 8 by 13 m
t.box("bare", (0.3, 13.2, 0.3), (0, 0, -0.1), 0.04)
for i in range(4):
    for j in range(7):
        t.box("solar", (1.82, 1.76, 0.05), ((i - 1.5) * 1.96 + math.copysign(0.1, i - 1.5), (j - 3) * 1.86, 0.06), 0.01)
for j in range(8):
    t.box("bare", (8.0, 0.07, 0.1), (0, (j - 3.5) * 1.86, 0.03), 0.012)
for i in (-1, 1):
    t.box("trim2", (0.1, 13.1, 0.14), (i * 4.02, 0, 0.03), 0.02)
t = Thing("side")  # 3 m of the hull below the deck, looking to -y, its top at 0
t.box("hullw", (3.0, 0.4, 2.3), (0, 0.2, -1.25), 0.02); t.box("trim2", (3.0, 0.6, 0.24), (0, 0.15, -0.16), 0.04); t.box("trim2", (3.0, 0.55, 0.2), (0, 0.15, -2.35), 0.04); t.box("trim2", (0.28, 0.5, 2.2), (-1.5, 0.12, -1.25), 0.04)
for x in (-0.7, 0.72):
    t.box("hullw", (1.26, 0.1, 0.8), (x, -0.01, -1.75), 0.04); t.box("hullw", (1.26, 0.08, 0.4), (x, -0.01, -0.56), 0.03)
t.box("dark", (2.3, 0.1, 0.42), (0, 0.0, -1.06), 0.03)
for k in range(5):
    t.box("pane" if k != 3 else "lamp", (0.34, 0.03, 0.2), (-0.88 + k * 0.44, -0.055, -1.06), 0.01)
t.pipe("bare", [(-1.5, -0.1, -0.84), (1.5, -0.1, -0.84)], 0.04, 8); louvre(t, 0.7, 0.4, 0.72, -0.05, -1.75, 5)
# A mast and dish.
t = Thing("dish"); t.cyl("bare", 0.16, 8.6, (0, 0, 4.3), 14); t.box("trim2", (1.0, 1.0, 1.2), (0, 0, 0.3), 0.08); t.box("trim2", (0.5, 0.5, 0.7), (0, 0, 8.7), 0.05)
b = bmesh.new(); rows = []
for k in range(8):
    r = 2.5 * (k + 0.3) / 7.3; rows.append([b.verts.new((r * math.cos(i / 36 * math.tau), r * math.sin(i / 36 * math.tau), r * r * 0.13)) for i in range(36)])
for p, q in zip(rows, rows[1:]):
    for i in range(36):
        b.faces.new((p[i], p[(i + 1) % 36], q[(i + 1) % 36], q[i]))
b.normal_update(); g = b.faces[:]; c = b.copy(); bmesh.ops.reverse_faces(c, faces=c.faces[:])
for v in c.verts:
    v.co.z -= 0.05
M = Matrix.Translation((0, -0.3, 9.2)) @ Matrix.Rotation(0.7, 4, "X"); t.take(b, "white", M); t.take(c, "trim2", M)
t.pipe("bare", [M @ Vector((1.3, 0, 0.25)), M @ Vector((0, 0, 1.5)), M @ Vector((-0.7, 1.1, 0.25))], 0.03, 6); t.cyl("dark", 0.12, 0.3, tuple(M @ Vector((0, 0, 1.45))), 12)
finish()
pack(ASSETS / "station/kit.glb")
