"""The made things on a detailed battlefield, modelled in metres: walls, buildings, crates, containers, tanks, machines; and the scans from
fetch.py that every place uses, cut down to size -> apps/web/src/assets/battlefield/kit.glb. Run with Blender's Python (pip install bpy) after
fetch.py, then gltfpack packs it (GLTFPACK=/path/to/gltfpack, or on PATH)."""
import math, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from shape import *  # noqa: F403

# ---- walls: a tile each, the same on all four sides, so that they join any way
def wall(name, feature):
    t = Thing(name)
    t.box("concrete", (1.5, 1.5, 0.34), (0, 0, 0.17), 0.03)
    t.box("paint", (1.36, 1.36, 1.9), (0, 0, 1.25), 0)
    t.box("dark", (1.44, 1.44, 0.07), (0, 0, 0.37), 0.01)
    for x in (-1, 1):
        for y in (-1, 1):
            t.box("trim2", (0.17, 0.17, 1.92), (x * 0.655, y * 0.655, 1.28), 0.022)
    t.box("trim2", (1.5, 1.5, 0.15), (0, 0, 2.27), 0.03)
    t.box("dark", (1.3, 1.3, 0.05), (0, 0, 2.36), 0.015)
    for i in range(4):
        def draw(s, i=i):
            s.box("lamp", (0.86, 0.03, 0.035), (0, -0.705, 2.06), 0.006)
            s.box("dark", (0.98, 0.05, 0.1), (0, -0.69, 2.06), 0.008)
            feature(s, i)
        t.side(i * Q, draw)


def panels(s, i):
    for x, w in ((-0.285, 0.53), (0.285, 0.53)):
        s.box("paint", (w, 0.05, 0.95), (x, -0.69, 1.45), 0.014)
        bolts(s, (x - w / 2 + 0.05, x + w / 2 - 0.05), (1.03, 1.87), -0.72)
    s.box("paint", (1.1, 0.05, 0.47), (0, -0.69, 0.69), 0.014)
    bolts(s, (-0.5, 0.5), (0.51, 0.87), -0.72)


def vents(s, i):
    s.box("paint", (1.1, 0.05, 0.47), (0, -0.69, 0.69), 0.014)
    louvre(s, 0.62, 0.6, -0.2, -0.69, 1.45, 8)
    s.box("trim", (0.22, 0.1, 0.34), (0.36, -0.7, 1.5), 0.012)
    s.box("warm", (0.05, 0.012, 0.03), (0.36, -0.753, 1.6), 0)
    s.pipe("bare", [(0.36, -0.7, 1.34), (0.36, -0.7, 0.4)], 0.022)
    bolts(s, (-0.5, 0.5), (0.51, 0.87), -0.72)


def braced(s, i):
    s.ribs("paint", 1.14, 1.5, (0, -0.685, 1.22), 0, 0.19, 0.04)
    s.box("trim2", (1.14, 0.06, 0.09), (0, -0.715, 1.2), 0.012)
    bolts(s, (-0.5, -0.25, 0, 0.25, 0.5), (1.2,), -0.748)


wall("wall_a", panels); wall("wall_b", vents); wall("wall_c", braced)


# ---- buildings: a length of wall for each tile round the edge (its outer face at y -0.75), and a deck
def edge(name, feature):
    t = Thing(name)
    t.box("concrete", (1.5, 0.16, 0.3), (0, -0.67, 0.15), 0.02)
    t.box("paint", (1.5, 0.08, 2.2), (0, -0.66, 1.4), 0)
    for s in (-1, 1):
        t.box("trim2", (0.1, 0.1, 2.16), (s * 0.7, -0.69, 1.38), 0.014)
    t.box("trim2", (1.5, 0.11, 0.1), (0, -0.69, 2.36), 0.012)
    t.box("trim", (1.5, 0.14, 0.15), (0, -0.68, RISE - 0.075), 0.02)
    feature(t)


def corrugated(t):
    t.ribs("paint", 1.3, 1.98, (0, -0.7, 1.31), 0, 0.16, 0.038)


def shutter(t):
    t.box("dark", (1.12, 0.05, 1.9), (0, -0.69, 1.25), 0.01)
    for i in range(15):
        t.box("bare", (0.98, 0.04, 0.108), (0, -0.715, 0.42 + i * 0.115), 0.014)
    for s in (-1, 1):
        t.box("trim", (0.08, 0.1, 1.9), (s * 0.54, -0.7, 1.25), 0.012)
    t.box("warm", (0.34, 0.03, 0.045), (0, -0.75, 2.24), 0.005)
    t.box("dark", (0.42, 0.07, 0.1), (0, -0.72, 2.24), 0.01)


def plant(t):
    t.box("paint", (1.26, 0.05, 1.94), (0, -0.695, 1.3), 0.012)
    louvre(t, 0.66, 0.66, -0.24, -0.715, 1.7, 8)
    t.pipe("bare", [(0.36, -0.73, 0.3), (0.36, -0.73, 2.3)], 0.045, 12)
    t.pipe("trim", [(0.5, -0.73, 0.3), (0.5, -0.73, 1.0), (-0.5, -0.73, 1.0), (-0.5, -0.73, 0.3)], 0.032, 10)
    for z in (0.7, 1.5, 2.1):
        t.box("trim2", (0.3, 0.09, 0.05), (0.42, -0.72, z), 0.008)
    t.box("lamp", (0.3, 0.025, 0.04), (-0.24, -0.735, 2.2), 0.004)


edge("edge_a", corrugated); edge("edge_b", shutter); edge("edge_c", plant)
t = Thing("post"); t.box("trim2", (0.17, 0.17, RISE - 0.16), (0, 0, (RISE - 0.16) / 2), 0.022)
t = Thing("deck")
t.box("tread", (1.47, 1.47, 0.08), (0, 0, RISE - 0.04), 0.01)
t.box("dark", (1.5, 1.5, 0.05), (0, 0, RISE - 0.06), 0)
bolts_at = [(-0.66, -0.66), (0.66, -0.66), (-0.66, 0.66), (0.66, 0.66)]
for x, y in bolts_at:
    t.cyl("bare", 0.022, 0.012, (x, y, RISE + 0.003), 6, "Z", 0)
t = Thing("slab"); t.box("concrete", (2.985, 2.985, 0.12), (0, 0, -0.035), 0.012)


# ---- crates and a container
def crate(name, h, w=1.3, d=1.22):
    t = Thing(name)
    t.box("dark", (w - 0.16, d - 0.16, 0.1), (0, 0, 0.05), 0.01)
    t.box("crate", (w - 0.06, d - 0.06, h - 0.3), (0, 0, 0.08 + (h - 0.3) / 2), 0.03)
    t.box("crate", (w, d, 0.2), (0, 0, h - 0.1), 0.035)
    t.box("dark", (w - 0.03, d - 0.03, 0.02), (0, 0, h - 0.21), 0)
    for x in (-1, 1):
        for y in (-1, 1):
            t.box("trim2", (0.13, 0.13, h - 0.1), (x * (w / 2 - 0.055), y * (d / 2 - 0.055), (h - 0.1) / 2 + 0.03), 0.024)
            t.box("trim2", (0.16, 0.16, 0.06), (x * (w / 2 - 0.06), y * (d / 2 - 0.06), h - 0.005), 0.014)
    for i in range(4):
        half = (d if i % 2 == 0 else w) / 2
        wide = (w if i % 2 == 0 else d)
        def draw(s):
            s.box("crate", (wide * 0.5, 0.05, h * 0.34), (0, -half + 0.015, h * 0.4), 0.014)
            for x in (-0.33, 0.33):
                s.box("bare", (0.08, 0.05, 0.17), (x, -half - 0.01, h - 0.23), 0.01)
            s.box("dark", (0.28, 0.02, 0.05), (0, -half - 0.02, h * 0.45), 0.006)
            s.box("warm", (0.1, 0.01, 0.018), (wide * 0.17, -half - 0.018, h * 0.28), 0)
        t.side(i * Q, draw)
    for x in (-0.28, 0.28):
        t.box("trim2", (0.07, d * 0.8, 0.03), (x, 0, h + 0.005), 0.01)


crate("crate_a", 0.9); crate("crate_b", 1.0, 1.2, 1.28)
t = Thing("container")
L, D, H = 2.72, 1.3, 2.12
t.box("crate", (L - 0.14, D - 0.14, H - 0.2), (0, 0, H / 2), 0)
for z in (0.09, H - 0.07):
    for s in (-1, 1):
        t.box("crate", (L - 0.1, 0.11, 0.14), (0, s * (D / 2 - 0.055), z), 0.016); t.box("crate", (0.11, D - 0.1, 0.14), (s * (L / 2 - 0.055), 0, z), 0.016)
for x in (-1, 1):
    for y in (-1, 1):
        t.box("crate", (0.12, 0.12, H - 0.1), (x * (L / 2 - 0.06), y * (D / 2 - 0.06), H / 2), 0.016)
        for z in (0.07, H - 0.05):
            t.box("trim2", (0.17, 0.15, 0.14), (x * (L / 2 - 0.07), y * (D / 2 - 0.065), z), 0.012)
for f in (0, 2 * Q):
    t.ribs("crate", L - 0.24, H - 0.28, (0, -D / 2 + 0.07, H / 2 + 0.01), f, 0.2, 0.045)
t.ribs("crate", D - 0.24, H - 0.28, (0, -L / 2 + 0.07, H / 2 + 0.01), Q, 0.2, 0.045)
def doors(s):
    for x in (-1, 1):
        s.box("crate", (D / 2 - 0.14, 0.05, H - 0.3), (x * 0.265, -L / 2 + 0.05, H / 2 + 0.01), 0.012)
        for k in (0.14, 0.4):
            s.pipe("bare", [(x * k, -L / 2 - 0.005, 0.12), (x * k, -L / 2 - 0.005, H - 0.1)], 0.016, 8)
            s.box("bare", (0.16, 0.03, 0.04), (x * (k - 0.03), -L / 2 - 0.015, 0.95), 0.006)
t.side(-Q, doors)
t.box("crate", (L - 0.2, D - 0.2, 0.03), (0, 0, H - 0.05), 0.005)
for i in range(9):
    t.box("crate", (0.09, D - 0.24, 0.035), (-L / 2 + 0.3 + i * (L - 0.6) / 8, 0, H - 0.03), 0.012)

# ---- a storage tank, three tiles across
t = Thing("tank")
R = 2.1
t.cyl("concrete", 2.2, 0.26, (0, 0, 0.13), 40, "Z", 0.03)
t.cyl("white", R, 3.25, (0, 0, 1.85), 64, "Z", 0)
b = bmesh.new()
rings = [[b.verts.new((R * math.cos(k) * math.cos(a / 64 * math.tau), R * math.cos(k) * math.sin(a / 64 * math.tau), 3.47 + 0.62 * math.sin(k))) for a in range(64)] for k in [i / 8 * Q * 0.97 for i in range(9)]]
for p, q in zip(rings, rings[1:]):
    for i in range(64):
        b.faces.new((p[i], p[(i + 1) % 64], q[(i + 1) % 64], q[i]))
b.faces.new(rings[-1]); b.normal_update(); t.take(b, "white")
for z in (0.45, 1.45, 2.45, 3.45):
    t.ring("trim2" if z in (0.45, 3.45) else "white", R + 0.005, 0.045 if z in (0.45, 3.45) else 0.018, (0, 0, z), 64)
t.ring("trim", R + 0.01, 0.03, (0, 0, 2.95), 64)
for i in range(8):
    a = i / 8 * math.tau + 0.2
    t.box("white", (0.02, 0.05, 3.0), (math.cos(a) * (R + 0.01), math.sin(a) * (R + 0.01), 1.95), 0.004, (0, 0, a))
t.cyl("trim2", 0.34, 0.12, (0.5, 0.3, 4.08), 24); bolts(t, (), (), 0)
t.cyl("bare", 0.3, 0.05, (0.5, 0.3, 4.16), 24)
for i in range(4):  # a manway, a pipe run and a gauge on each side
    def draw(s, i=i):
        if i % 2 == 0:
            s.cyl("trim2", 0.4, 0.16, (0.35, -R - 0.02, 1.0), 28, "Y"); s.cyl("white", 0.34, 0.06, (0.35, -R - 0.12, 1.0), 28, "Y")
            for k in range(12):
                s.cyl("bare", 0.02, 0.03, (0.35 + 0.37 * math.cos(k / 12 * math.tau), -R - 0.11, 1.0 + 0.37 * math.sin(k / 12 * math.tau)), 6, "Y", 0)
            s.pipe("bare", [(-0.5, -R + 0.1, 0.6), (-0.5, -R - 0.08, 0.6), (-0.5, -R - 0.08, 3.3), (-0.5, -R + 0.2, 3.62)], 0.05, 12)
        else:
            s.pipe("trim", [(0, -R + 0.1, 0.75), (0, -R - 0.1, 0.75), (0, -R - 0.1, 0.1)], 0.085, 14)
            s.cyl("trim2", 0.14, 0.05, (0, -R + 0.02, 0.75), 18, "Y")
            s.box("dark", (0.34, 0.1, 0.44), (-0.55, -R + 0.02, 1.35), 0.014); s.box("lamp", (0.2, 0.01, 0.07), (-0.55, -R - 0.035, 1.45), 0)
    t.side(i * Q, draw)

# ---- a power unit, one tile by two (long way front to back)
t = Thing("machine")
t.box("concrete", (1.42, 2.9, 0.16), (0, 0, 0.08), 0.02)
t.box("paint", (1.16, 2.56, 1.5), (0, 0, 0.92), 0.03); t.box("trim2", (1.24, 2.64, 0.1), (0, 0, 1.7), 0.02)
t.box("dark", (0.96, 1.1, 0.42), (0, 0.55, 1.93), 0.03); t.box("bare", (0.84, 0.95, 0.05), (0, 0.55, 2.15), 0.012)
for i in range(7):
    t.box("dark", (0.86, 0.03, 0.03), (0, 0.15 + i * 0.13, 2.185), 0.004)
t.cyl("bare", 0.13, 0.62, (-0.3, -0.75, 2.0), 20); t.cyl("dark", 0.15, 0.08, (-0.3, -0.75, 2.3), 20)
t.cyl("bare", 0.1, 0.5, (0.12, -0.9, 1.95), 20)
for f in (Q, -Q):
    def draw(s):
        louvre(s, 0.9, 0.8, 0.7, -0.6, 1.05, 10)
        for x in (-0.95, -0.3):
            s.box("paint", (0.58, 0.04, 1.22), (x, -0.595, 0.94), 0.012); s.box("bare", (0.03, 0.04, 0.18), (x + 0.22, -0.625, 0.95), 0.006)
        s.box("lamp", (0.34, 0.02, 0.04), (-0.95, -0.625, 1.42), 0.004); s.box("warm", (0.06, 0.02, 0.04), (-0.3, -0.625, 1.42), 0.004)
    t.side(f, draw)
for f in (0, 2 * Q):
    def draw(s):
        s.pipe("bare", [(-0.4, -1.25, 1.2), (-0.4, -1.38, 1.2), (-0.4, -1.38, 0.1)], 0.055, 12)
        s.pipe("trim", [(-0.2, -1.25, 0.8), (-0.2, -1.38, 0.8), (-0.2, -1.38, 0.1)], 0.04, 12)
        s.box("trim2", (0.6, 0.05, 0.9), (0.2, -1.29, 1.0), 0.012); s.box("trim", (0.34, 0.03, 0.34), (0.2, -1.32, 1.1), 0.01)
    t.side(f, draw)

# ---- a control desk
t = Thing("console")
t.box("dark", (2.5, 0.7, 0.1), (0, 0, 0.05), 0.01); t.box("paint", (2.6, 0.72, 0.62), (0, 0, 0.4), 0.025)
t.box("trim2", (2.72, 0.86, 0.06), (0, 0, 0.74), 0.015); t.box("paint", (2.6, 0.34, 0.2), (0, 0.2, 0.84), 0.02)
for x in (-0.86, 0, 0.86):
    t.box("dark", (0.78, 0.44, 0.04), (x, -0.16, 0.82), 0.01, (0.32, 0, 0)); t.box("screen", (0.66, 0.3, 0.01), (x, -0.165, 0.846), 0, (0.32, 0, 0))
    t.box("paint", (0.78, 0.03, 0.42), (x, -0.365, 0.4), 0.01); louvre(t, 0.4, 0.2, x, 0.37, 0.42, 3) if False else None
    t.box("dark", (0.6, 0.02, 0.34), (x, 0.37, 0.42), 0.008)
    for i in range(6):
        t.box(rnd.choice(["warm", "lamp", "bare", "bare"]), (0.035, 0.035, 0.02), (x - 0.25 + i * 0.1, 0.2, 0.95), 0.004)

# ---- the reactor
t = Thing("reactor")
t.cyl("concrete", 0.74, 0.16, (0, 0, 0.08), 8, "Z", 0.02); t.cyl("trim2", 0.62, 0.3, (0, 0, 0.3), 32, "Z", 0.03)
t.cyl("glow", 0.27, 2.1, (0, 0, 1.5), 32, "Z", 0)
for z in (0.62, 1.2, 1.8, 2.4):
    t.ring("bare", 0.4, 0.05, (0, 0, z), 32); t.ring("trim2", 0.5, 0.035, (0, 0, z + 0.09), 32)
t.cyl("trim2", 0.58, 0.34, (0, 0, 2.72), 32, "Z", 0.04); t.cyl("bare", 0.36, 0.22, (0, 0, 2.96), 24, "Z", 0.03)
for i in range(4):
    def draw(s):
        s.box("paint", (0.2, 0.13, 2.5), (0, -0.6, 1.4), 0.025); s.box("trim", (0.12, 0.03, 0.5), (0, -0.675, 1.9), 0.008)
        s.pipe("bare", [(0.16, -0.6, 0.2), (0.16, -0.6, 2.7)], 0.025, 8); s.box("lamp", (0.03, 0.012, 1.1), (0, -0.668, 1.0), 0)
    t.side(i * Q + Q / 2, draw)

finish()
for k in "abc":
    scan(f"boulder_{k}", f"boulder_{k}", 2200, 0.1); scan(f"boulder_{k}", f"stone_{k}", 90, 0.25)
scan("barrier", "barrier", 1400, 0.0); scan("generator", "generator", 6500); scan("barrel", "barrel", 900)
pack(ASSETS / "kit.glb")
