"""The soldiers' armour: what every soldier of a side wears, and a kit for each class. Pieces are built on the left and
mirrored. Materials: suit, armour (side colour), accent (class colour), sash (the same in cloth), dark, web (webbing and packs), steel, lamp, visor, white, cross."""
import math

import numpy as np
from mathutils import Matrix, Vector

import detail
from geo import D, Limb, bone_bvh, box, call, hose, lerp, mirrored, surface, tube

V3 = Vector
FWD, UP, LEFT = V3((0, -1, 0)), V3((0, 0, 1)), V3((1, 0, 0))


def tent(u, w=0.5):
    """1 in the middle of 0..1, falling to 0 over w either side."""
    return max(0.0, 1 - abs(u - 0.5) / w)


def step(x, a, b):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Wearer:
    def __init__(self, V, F, groups, rig, hands, head):
        h, self.rig, self.V, self.head, self.F, self.groups = rig.head, rig, V, head, F, groups
        torso = ["pelvis", "spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r"]
        bv = lambda names, least=0.5: bone_bvh(V, F, groups, names, least)
        self.pel, self.neck, self.sh, self.el, self.wr = h("pelvis"), h("neck_01"), h("upperarm_l"), h("lowerarm_l"), h("hand_l")
        self.hip, self.kn, self.an = h("thigh_l"), h("calf_l"), h("foot_l")
        self.t_lo, self.t_hi = self.hip.z - 0.02, self.sh.z + 0.03
        c = lambda z: V3((0, 0.012, z))
        self.torso = Limb(bv(torso, 0.6), c(self.t_lo), c(self.t_hi), FWD, order=4, deg=4, t0=0.0, t1=0.97)
        self.thigh = Limb(bv(["thigh_l"], 0.7), self.hip, self.kn, FWD, t0=0.22, t1=0.95)
        self.shin = Limb(bv(["calf_l"], 0.6), self.kn, self.an, FWD, t0=0.05, t1=0.9)
        self.uarm = Limb(bv(["upperarm_l"], 0.6), self.sh, self.el, LEFT, side=FWD, t0=0.25, t1=0.95)
        self.farm = Limb(bv(["lowerarm_l"], 0.6), self.el, self.wr, -hands["l"]["n"], side=FWD, t0=0.1, t1=0.95)
        self.hand = hands["l"]

    def tz(self, z):
        """Where a height comes on the torso's axis."""
        return (z - self.t_lo) / (self.t_hi - self.t_lo)

    def on(self, limb, t, ang, off, mat, bone, size, **k):
        """A box on a limb's surface, its z outward."""
        return box(mat, bone, size, limb.at(t, ang, off + size[2] / 2), limb.frame(t, ang), **k)


# ------------------------------------------------------------------------------- shared by everyone
def limbs(w):
    """Legs, arms, belt and boots, the same for both sides (they are tinted)."""
    one = []
    th, sh, fa, ua = w.thigh, w.shin, w.farm, w.uarm
    # Thigh: a shaped guard on the outer front, with a raised panel.
    one += [th.plate("armour", "thigh_l", (lambda u: 0.27 - 0.09 * u, lambda u: 0.80 - 0.07 * abs(u - 0.4)), (-42, 104), off=0.005, thick=0.013, bulge=lambda u, v: 0.008 * tent(u, 0.55), nu=9, nv=6),
            th.plate("armour", "thigh_l", (lambda u: 0.36 - 0.05 * u, 0.68), (-14, 62), off=0.021, thick=0.009, nu=6, nv=4),
            w.on(th, 0.5, 88, 0.012, "web", "thigh_l", (0.075, 0.11, 0.035), bevel=0.008), w.on(th, 0.46, 88, 0.046, "web", "thigh_l", (0.079, 0.045, 0.008), bevel=0.003)]
    for t in (0.33, 0.72):
        one.append(th.plate("web", "thigh_l", (t, t + 0.05), (-178, 178), off=0.001, thick=0.005, nu=20, nv=1, bevel=0.002))
    # Knee cap, on a joint that turns half as far as the knee.
    kc = w.kn + V3((0, 0.012, 0.0))
    R = lambda b: 0.068 + 0.012 * math.cos(D(b))

    def knee(u, v):
        b, a = lerp(-76, 76, u), lerp(-40, 54, v)
        r = R(b) + 0.010 * tent(u, 0.35)
        return kc + V3((math.sin(D(b)) * r * math.cos(D(a * 0.7)), -math.cos(D(b)) * r * math.cos(D(a * 0.8)) - 0.004, math.sin(D(a)) * 0.092))
    lin = lambda n: [i / n for i in range(n + 1)]
    one.append(surface(knee, lin(8), lin(6), "armour", "knee_l", 0.013, out=kc))
    one.append(surface(lambda u, v: kc + (knee(lerp(0.24, 0.76, u), lerp(0.22, 0.72, v)) - kc) * 1.0 + V3((0, -0.013, 0)), lin(4), lin(3), "accent", "knee_l", 0.006, 0.003, out=kc))
    # Shin: greave with a keel down the front, calf plate behind.
    one += [sh.plate("armour", "calf_l", (lambda u: 0.155 + 0.05 * abs(u - 0.5) * 2, lambda u: 0.80 - 0.10 * abs(u - 0.5) * 2), (-88, 88), off=0.005, thick=0.013, bulge=lambda u, v: 0.020 * tent(u, 0.42) * (1 - 0.35 * v), nu=10, nv=7, crease=[0.5]),
            sh.plate("dark", "calf_l", (0.20, 0.62), (112, 248), off=0.004, thick=0.010, nu=7, nv=5),
            w.on(sh, 0.34, 0, 0.034, "trim", "calf_l", (0.026, 0.110, 0.010), bevel=0.003)]
    # Boots: ankle cuff, toe cap and a thick sole.
    one += [sh.plate("dark", "calf_l", (0.80, 0.89), (-178, 178), off=0.004, thick=0.009, nu=20, nv=1, bevel=0.003)]
    foot = w.V[(w.V[:, 0] > 0.05) & (w.V[:, 2] < 0.10)]
    y0, y1 = foot[:, 1].min(), foot[:, 1].max()

    def span(y, zmax):
        s = foot[(abs(foot[:, 1] - y) < 0.035) & (foot[:, 2] < zmax)]
        return (s[:, 0].min(), s[:, 0].max(), s[:, 2].max()) if len(s) else None
    stations = np.linspace(y0 + 0.012, y1 - 0.012, 9)
    rows = [span(y, 0.055) for y in stations]
    left, right = [], []
    for y, r in zip(stations, rows):
        left.append((r[0] - 0.007, y)); right.append((r[1] + 0.007, y))
    tip = lambda k, y: [(lerp(left[k][0], right[k][0], q), y) for q in (0.25, 0.75)]
    ring = tip(0, y0 - 0.014) + right + tip(-1, y1 + 0.010)[::-1] + left[::-1]
    from geo import finish
    n = len(ring)
    ball = w.rig.head("ball_l").y
    vs = [V3((x, y, z)) for z in (0.0, 0.030) for x, y in ring]
    one.append(finish(vs, [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], "dark", "sole_l", 0, 0.006, closed=True))

    def toe(u, v):
        y = lerp(y0 - 0.012, ball - 0.005, v)
        k = min(len(rows) - 1, max(0, (y - stations[0]) / (stations[-1] - stations[0]) * (len(rows) - 1)))
        i = int(k); j = min(i + 1, len(rows) - 1)
        x0, x1 = lerp(rows[i][0], rows[j][0], k - i) - 0.005, lerp(rows[i][1], rows[j][1], k - i) + 0.005
        nose = 0.10 + 0.90 * math.sin(math.pi / 2 * min(1, v / 0.55)) ** 0.7
        a = lerp(180, 0, u)
        return V3((lerp(x0, x1, 0.5) + (x1 - x0) / 2 * math.cos(D(a)) * (0.62 + 0.38 * step(v, 0, 0.45)), y, 0.022 + (0.047 + 0.006 * v) * nose * math.sin(D(a)) ** 0.7))
    one.append(surface(toe, lin(8), lin(5), "armour", "ball_l", 0.007, 0.003, out=(w.an.x, ball, 0.02)))
    # Forearm: bracer with a raised spine and a cuff; plate on the back of the hand; elbow cup.
    one += [fa.plate("armour", "lowerarm_l", (lambda u: 0.20 - 0.10 * tent(u), lambda u: 0.90 - 0.04 * abs(u - 0.5)), (-112, 112), off=0.004, thick=0.012, bulge=lambda u, v: 0.006 * tent(u, 0.5), nu=10, nv=5),
            fa.plate("trim", "lowerarm_l", (0.26, 0.76), (-38, 38), off=0.021, thick=0.009, nu=4, nv=4),
            fa.plate("dark", "lowerarm_l", (0.86, 0.98), (-178, 178), off=0.002, thick=0.008, nu=16, nv=1, bevel=0.003)]
    h = w.hand
    side = h["d"].cross(h["n"]).normalized()
    M = Matrix((side, h["d"], side.cross(h["d"]))).transposed()
    if M.col[2].dot(h["n"]) > 0:
        M = Matrix((-side, h["d"], (-side).cross(h["d"]))).transposed()
    back = h["wrist"] + h["d"] * 0.050 - h["n"] * 0.021
    one.append(box("armour", "hand_l", (0.062, 0.058, 0.014), back, M, taper=(0.72, 0.72), bevel=0.004))
    elbow = w.el + (w.el - (w.sh + w.wr) / 2).normalized() * 0.010
    er = (w.el - (w.sh + w.wr) / 2).normalized()
    ex = (w.wr - w.sh).normalized(); ex = (ex - er * ex.dot(er)).normalized(); ey = er.cross(ex)
    one.append(surface(lambda u, v: elbow + ex * 0.056 * (u * 2 - 1) + ey * 0.044 * (v * 2 - 1) + er * (0.022 - 0.030 * ((u * 2 - 1) ** 2 + (v * 2 - 1) ** 2) * 0.75), lin(5), lin(5), "armour", "elbow_l", 0.010, out=elbow - er * 0.2))
    # Straps round the upper arm.
    one.append(ua.plate("web", "upperarm_l", (0.80, 0.86), (-178, 178), off=0.001, thick=0.005, nu=16, nv=1, bevel=0.002))
    one += detail.limb_bits(w, one)
    out = one + mirrored(one)
    # Belt, buckle and pouches.
    b0, b1 = w.tz(w.pel.z + 0.075), w.tz(w.pel.z + 0.025)
    tr = w.torso
    out.append(tr.plate("web", "pelvis", (b0, b1), (-180, 180), off=0.004, thick=0.010, nu=34, nv=1, bevel=0.003))
    out.append(w.on(tr, (b0 + b1) / 2, 0, 0.012, "steel", "pelvis", (0.070, 0.050, 0.014), bevel=0.005))
    for ang, sx in ((34, 0.058), (62, 0.058), (-34, 0.058), (-62, 0.058), (118, 0.07), (-118, 0.07)):
        out.append(w.on(tr, b1 + 0.02, ang, 0.012, "web", "pelvis", (sx, 0.085, 0.036), taper=(0.92, 0.94), bevel=0.007))
        out.append(w.on(tr, b1 - 0.035, ang, 0.044, "web", "pelvis", (sx + 0.004, 0.036, 0.010), bevel=0.003))
    out += detail.pouch_bits(w, out, (34, 62, -34, -62, 118, -118), b1)
    # Groin and seat guards, short enough to crouch in.
    g0 = w.tz(w.pel.z + 0.03)
    out.append(tr.plate("armour", "pelvis", (g0, lambda u: w.tz(w.pel.z - 0.02 - 0.055 * tent(u, 0.6))), (-20, 20), off=0.006, thick=0.012, nu=6, nv=3))
    return out


def torso(w, side):
    """Chest, belly and back plates with a neck guard."""
    tr, out = w.torso, []
    z = lambda up: w.tz(w.sh.z + up)          # heights measured from the shoulder joints
    pecs = lambda u, v: 0.024 * math.sin(math.pi * min(1, v * 0.95 + 0.12)) + 0.006 * tent(u, 0.5)
    if side == "p1":
        # A broad breastplate with a scooped neck and a stepped lower edge, split by a dark channel with a lamp in it.
        for s in (1, -1):
            a = (5 * s, 66 * s)
            out.append(tr.plate("armour", "spine_03", (lambda u, s=s: z(-0.022 + 0.036 * step(u, 0.1, 0.8)), lambda u: z(-0.205 + 0.055 * u ** 1.5)), a, off=0.012, thick=0.016, bulge=lambda u, v: 0.026 * math.sin(math.pi * min(1, v * 0.85 + 0.15)) * (1 - 0.5 * u * u) + 0.004, nu=8, nv=7))
            out.append(tr.plate("armour", "spine_03", (lambda u: z(-0.045 + 0.018 * u), lambda u: z(-0.125 + 0.02 * u)), (16 * s, 52 * s), off=0.034, thick=0.009, bulge=lambda u, v: 0.026 * math.sin(math.pi * min(1, (0.15 + v * 0.45) * 0.85 + 0.15)) * (1 - 0.35 * u * u), nu=6, nv=3))
        out.append(tr.plate("dark", "spine_03", (z(-0.034), z(-0.215)), (-9, 9), off=0.010, thick=0.022, bulge=lambda u, v: 0.012 * math.sin(math.pi * v), nu=2, nv=6))
        out.append(w.on(tr, z(-0.115), 0, 0.040, "lamp", "spine_03", (0.013, 0.090, 0.012), bevel=0.003))
    else:
        # The enemy's is a single wedge with a keel, over ribbed dark side guards.
        out.append(tr.plate("armour", "spine_03", (lambda u: z(-0.004 - 0.030 * tent(u, 0.35)), lambda u: z(-0.150 - 0.085 * tent(u, 0.5))), (-60, 60), off=0.012, thick=0.017, bulge=lambda u, v: 0.044 * tent(u, 0.62) * math.sin(math.pi * min(1, v * 0.7 + 0.25)) + 0.006, nu=12, nv=7, crease=[0.5]))
        def keel(ang, up):                       # the wedge's own height there, to lay stripes on it
            u = (ang + 60) / 120
            v = (-0.004 - 0.030 * tent(u, 0.35) - up) / (0.146 + 0.085 * tent(u, 0.5) - 0.030 * tent(u, 0.35))
            return 0.044 * tent(u, 0.62) * math.sin(math.pi * min(1, v * 0.7 + 0.25)) + 0.006
        for s in (1, -1):
            for up in (-0.060, -0.086):
                out.append(tr.plate("accent", "spine_03", (z(up), z(up - 0.013)), (50 * s, 22 * s), off=0.0285, thick=0.004, bulge=lambda u, v, s=s, up=up: keel(lerp(50, 22, u) * s, up - 0.013 * v), nu=6, nv=1, bevel=0.001))
        for s in (1, -1):
            for k in range(3):
                out.append(tr.plate("dark", "spine_03", (z(-0.085 - 0.046 * k), z(-0.121 - 0.046 * k)), (54 * s, 92 * s), off=0.008, thick=0.014, nu=5, nv=1, bevel=0.004))
        out.append(box("lamp", "spine_03", (0.030, 0.012, 0.030), tr.at(z(-0.105), 0, 0.083), Matrix.Rotation(D(45), 3, "Y"), bevel=0.002))
    # Belly: two bands that slide over each other, and a waist cummerbund.
    out.append(tr.plate("armour", "spine_02", (z(-0.205), lambda u: z(-0.262 - 0.015 * tent(u))), (-50, 50), off=0.007, thick=0.013, bulge=lambda u, v: 0.004, nu=10, nv=2))
    out.append(tr.plate("armour", "spine_01", (z(-0.258), lambda u: z(-0.312 - 0.020 * tent(u))), (-44, 44), off=0.005, thick=0.012, nu=9, nv=2))
    # Back.
    out.append(tr.plate("armour", "spine_03", (lambda u: z(0.018 - 0.02 * tent(u, 0.3)), lambda u: z(-0.235 + 0.03 * abs(u - 0.5))), (118, 242), off=0.010, thick=0.016, bulge=lambda u, v: 0.010 * math.sin(math.pi * v), nu=12, nv=6))
    out.append(tr.plate("dark", "spine_01", (z(-0.24), z(-0.325)), (130, 230), off=0.006, thick=0.013, nu=9, nv=2))
    # Straps over the shoulders and under the arms.
    for s in (1, -1):
        out.append(tr.plate("web", "spine_03", (z(-0.115), z(-0.165)), (64 * s, 124 * s), off=0.004, thick=0.010, nu=8, nv=1, bevel=0.003))
        x, sh = 0.092 * s, w.sh
        fy, by = tr.at(z(-0.03), 40 * s, 0.018), tr.at(z(-0.02), 146 * s, 0.018)
        top = V3((x * 1.05, 0.02, sh.z + 0.072))
        P = [V3((x, fy.y, fy.z)), V3((x * 1.04, fy.y * 0.55, sh.z + 0.052)), top, V3((x * 1.04, by.y * 0.75, sh.z + 0.048)), V3((x, by.y, by.z))]
        rail = lambda u, P=P: _spline(P, u)
        out.append(surface(lambda u, v, r=rail: r(v) + V3(((u - 0.5) * 0.066, 0, 0)), [0, 0.5, 1], [i / 10 for i in range(11)], "armour", "spine_03", 0.013, out=(x, 0.0, sh.z - 0.08)))
    # Neck guard: a ring open at the front, higher behind.
    n = w.neck
    c = V3((0, n.y + 0.005, n.z - 0.055))

    def collar(u, v):
        a = lerp(-150, 150, u)                # 0 = back
        r = 0.098 + 0.016 * v
        lift = 0.050 + 0.030 * math.cos(D(a) * 0.5) ** 2
        return c + V3((math.sin(D(a)) * r, math.cos(D(a)) * r * 1.02, v * lift - 0.028 * (1 - math.cos(D(a))) * 0.5))
    out.append(surface(collar, [i / 18 for i in range(19)], [0, 0.5, 1], "armour" if side == "p2" else "dark", "spine_03", 0.012, out=c))
    return out + detail.chest_bits(w, out, side)


def _spline(P, u):
    k = u * (len(P) - 1)
    i = min(int(k), len(P) - 2)
    t = k - i
    a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
    return 0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)


# ------------------------------------------------------------------------------- helmets
class Helm:
    """A helmet's shell as a radius for each direction round the head, by height."""

    def __init__(self, w, rows, n=2.4):
        """rows: (height above the eyes, half width, front, back)."""
        self.c = V3((0, (w.head["front"] + w.head["back"]) / 2 + 0.005, w.head["top"] - 0.118))
        self.rows, self.n = rows, n

    def at(self, ang, z, off=0.0):
        z0 = [r[0] for r in self.rows]
        g = lambda k: float(np.interp(z, z0, [r[k] for r in self.rows]))
        # Cubic smoothing of the table: average over a small window.
        h = 0.012
        gg = lambda k: sum(float(np.interp(z + d * h, z0, [r[k] for r in self.rows])) for d in (-1, 0, 1)) / 3
        del g
        wd, fr, bk = gg(1) + off, gg(2) + off, gg(3) + off
        s, c = math.sin(D(ang)), math.cos(D(ang))
        d = fr if c > 0 else bk
        r = (abs(s / wd) ** self.n + abs(c / d) ** self.n) ** (-1 / self.n)
        return self.c + V3((s * r, -c * r, z))

    def dome(self, ang, k, z0, off=0.0):
        """Over the top: k from 0 (height z0) to 1 (crown)."""
        top = self.rows[-1][0] + off
        a = k * 90
        p = self.at(ang, z0, off)
        r = math.cos(D(a)) ** 0.9
        return self.c + V3(((p.x - self.c.x) * r, (p.y - self.c.y) * r, z0 + (top - z0) * math.sin(D(a)) ** 1.0))

    def band(self, mat, a, z, off=0.0, thick=0.010, bulge=0.0, nu=12, nv=3, bevel=0.003):
        lin = lambda n: [i / n for i in range(n + 1)]
        return surface(lambda u, v: self.at(lerp(call(a[0], v), call(a[1], v), u), lerp(call(z[0], u), call(z[1], u), v), off + (bulge(u, v) if callable(bulge) else bulge)), lin(nu), lin(nv), mat, "head", thick, bevel, out=self.c)


def helmet(w, side):
    lin = lambda n: [i / n for i in range(n + 1)]
    out = []
    if side == "p1":
        # Round shell, a wide wrap visor under a brow, a jaw guard with two breathers, round ear housings.
        H = Helm(w, [(-0.120, 0.098, 0.105, 0.112), (-0.075, 0.110, 0.124, 0.124), (-0.02, 0.118, 0.134, 0.136), (0.045, 0.119, 0.132, 0.140), (0.142, 0.119, 0.132, 0.140)])
        out.append(surface(lambda u, v: H.dome(u * 360, v * 0.985, 0.045), [i / 32 for i in range(32)], lin(8), "armour", "head", 0.012, wrap=True, out=H.c))
        out.append(H.band("armour", (74, 286), (0.045, lambda u: -0.105 + 0.0 * u), nu=18, nv=5, thick=0.012))
        out.append(H.band("visor", (-80, 80), (0.052, lambda u: -0.034 - 0.020 * tent(u, 0.5)), off=-0.004, thick=0.006, bulge=lambda u, v: 0.004 * math.sin(math.pi * v), nu=18, nv=5, bevel=0.002))
        out.append(H.band("armour", (-84, 84), (0.072, lambda u: 0.036 + 0.008 * tent(u, 0.3)), off=0.011, thick=0.010, bulge=lambda u, v: 0.012 * v * tent(u, 0.8), nu=16, nv=2))
        out.append(H.band("armour", (-84, 84), (lambda u: -0.030 - 0.022 * tent(u, 0.5), lambda u: -0.112 - 0.006 * tent(u, 0.5)), off=0.004, thick=0.011, bulge=lambda u, v: 0.020 * tent(u, 0.30) * (0.4 + 0.6 * v), nu=16, nv=4))
        out.append(H.band("dark", (-15, 15), (-0.066, -0.104), off=0.026, thick=0.008, bulge=lambda u, v: 0.004, nu=4, nv=2))
        for s in (1, -1):
            p = H.at(48 * s, -0.082, 0.010)
            d = (p - H.c); d.z = -0.02; d.normalize()
            out += [tube("dark", "head", p - d * 0.012, p + d * 0.018, 0.021, 0.018, n=12), tube("steel", "head", p + d * 0.014, p + d * 0.021, 0.012, n=10)]
            q = H.at(94 * s, 0.002, 0.004)
            out += [tube("armour", "head", q, q + LEFT * s * 0.018, 0.038, 0.034, n=18, bevel=0.004), tube("dark", "head", q + LEFT * s * 0.014, q + LEFT * s * 0.023, 0.022, n=14)]
        # Class stripe over the crown.
        out.append(surface(lambda u, v: _crown(H, v, (u - 0.5) * 0.042, 0.013), [0, 0.5, 1], lin(16), "accent", "head", 0.006, 0.002, out=H.c))
    else:
        # Narrow and angular: a peaked brow over a single burning slit, a snout with side canisters, a flared neck skirt.
        H = Helm(w, [(-0.120, 0.090, 0.100, 0.126), (-0.075, 0.102, 0.128, 0.130), (-0.02, 0.112, 0.138, 0.136), (0.045, 0.112, 0.136, 0.142), (0.138, 0.112, 0.136, 0.142)], n=2.0)
        peak = lambda a: 0.016 * max(0, 1 - abs(a) / 60)
        out.append(surface(lambda u, v: H.dome(u * 360, v * 0.985, 0.040) + V3((0, 0, 0.018 * max(0, 1 - abs(((u * 360 + 180) % 360 - 180)) / 26) * (1 - v) * 0 )), [i / 32 for i in range(32)], lin(8), "armour", "head", 0.012, wrap=True, out=H.c))
        out.append(H.band("armour", (62, 298), (0.040, -0.060), nu=18, nv=4, thick=0.012))
        out.append(H.band("armour", (74, 286), (-0.050, -0.118), nu=16, nv=3, thick=0.011, off=0.008, bulge=lambda u, v: 0.026 * v))
        out.append(H.band("dark", (-70, 70), (0.050, -0.045), off=-0.006, thick=0.006, nu=16, nv=4, bevel=0.002))
        out.append(H.band("lamp", (-56, 56), (lambda u: 0.012 - 0.010 * tent(u, 0.5), lambda u: 0.000 - 0.012 * tent(u, 0.5)), off=0.0, thick=0.005, nu=14, nv=1, bevel=0.0015))
        out.append(H.band("armour", (-76, 76), (0.078, lambda u: 0.030 - 0.016 * tent(u, 0.45)), off=0.010, thick=0.012, bulge=lambda u, v: 0.034 * v * tent(u, 0.55), nu=16, nv=3))
        out.append(H.band("armour", (-68, 68), (lambda u: -0.016 - 0.012 * tent(u, 0.5), lambda u: -0.112 + 0.004 * tent(u, 0.5)), off=0.002, thick=0.012, bulge=lambda u, v: 0.052 * tent(u, 0.36) * (0.35 + 0.65 * math.sin(math.pi * min(1, v * 0.75 + 0.1))), nu=16, nv=4))
        for k in range(3):
            out.append(box("dark", "head", (0.046 - 0.006 * k, 0.010, 0.007), H.at(0, -0.054 - 0.018 * k, 0.063 - 0.004 * k), bevel=0.002))
        for s in (1, -1):
            p = H.at(52 * s, -0.086, 0.012)
            d = V3((0.55 * s, -0.75, -0.25)).normalized()
            out += [tube("dark", "head", p - d * 0.03, p + d * 0.034, 0.024, 0.021, n=10, bevel=0.003), tube("steel", "head", p + d * 0.030, p + d * 0.038, 0.014, n=10)]
            out.append(box("dark", "head", (0.014, 0.080, 0.055), H.at(92 * s, 0.010, 0.008), Matrix.Rotation(D(-14), 3, "X"), bevel=0.005))
            out.append(hose("dark", "head", [p + d * 0.0, p + V3((0.040 * s, 0.05, -0.012)), H.at(118 * s, -0.10, 0.030)], 0.009, n=7, steps=8))
    # Seal round the neck.
    out.append(surface(lambda u, v: H.at(u * 360, lerp(-0.098, -0.125, v), lerp(-0.004, -0.022, v)), [i / 24 for i in range(24)], [0, 1], "dark", "head", 0.012, 0.003, wrap=True, out=H.c))
    return out + detail.helm_bits(H, out, side), H


def _crown(H, v, x, off):
    """Front to back over the top of the head, x to the side."""
    a = lerp(20, 168, v)                     # elevation from the front
    ang = 0 if a < 90 else 180
    k = (a if a < 90 else 180 - a) / 90
    p = H.dome(ang, k, 0.045, off) if a <= 180 else None
    return p + V3((x, 0, 0))


# ------------------------------------------------------------------------------- shoulders
def _out(c, p, by):
    return p + (p - c).normalized() * by


def flip(parts):
    """Only the other side's."""
    import bpy
    out = mirrored(parts)
    for p in parts:
        bpy.data.objects.remove(p.ob, do_unlink=True)
    return out


def pauldron(w, mat, size=1.0, layers=2, flare=0.0, trim=None, blade=0.0, square=0.0):
    """Shoulder armour on the left, over the joint, on a bone that turns half as far as the arm."""
    c = w.sh + V3((0.004, 0.006, -0.012))
    o = V3((0.80, 0, 0.60)).normalized()             # the pole: out and up
    dn = V3((0.60, 0, -0.80)).normalized()            # down the arm
    lin = lambda n: [i / n for i in range(n + 1)]
    out = []

    def cap(u, v, k=1.0, b0=-62.0, b1=52.0):
        a, b = lerp(-74, 74, u), lerp(b0, b1, v)       # round the arm front to back; over the top and down
        x, y, z = math.cos(D(a)) * math.cos(D(b)), math.sin(D(a)), math.cos(D(a)) * math.sin(D(b))
        q = 2 + square
        r = (abs(x) ** q + abs(y) ** q + abs(z) ** q) ** (-1 / q)
        rr = 0.100 * size * k
        p = c + (o * x * 0.98 + V3((0, 1, 0)) * y * 1.02 + dn * z * 1.05) * r * rr
        p += o * flare * max(0, v - 0.45) * 0.08 + V3((0, 0, 1)) * blade * max(0, 0.42 - v) * tent(u, 0.5) * 0.30 + LEFT * blade * tent(u, 0.5) * 0.02
        return p
    out.append(surface(cap, lin(10), lin(8), mat, "pad_l", 0.014, 0.004, out=c - o * 0.05))
    if layers > 1:
        out.append(surface(lambda u, v: cap(lerp(0.14, 0.86, u), v, 0.90, 36, 78) + dn * 0.010, lin(7), lin(3), "armour", "upperarm_l", 0.012, 0.004, out=c - o * 0.05))
    if trim:
        out.append(surface(lambda u, v: _out(c, cap(lerp(0.06, 0.94, u), lerp(0.79, 0.94, v)), 0.0145), lin(10), [0, 1], trim, "pad_l", 0.005, 0.002, out=c - o * 0.05))
    return out


def pack(w, size, up=-0.10, mat="web", bevel=0.014, off=0.026):
    """A box on the back; returns it with its centre and depth."""
    p = w.torso.at(w.tz(w.sh.z + up), 180, off)
    at = V3((0, p.y + size[1] / 2, p.z))
    return box(mat, "spine_03", size, at, bevel=bevel), at


# ------------------------------------------------------------------------------- the classes
def kits(w, helms):
    H1, H2 = helms["p1"], helms["p2"]
    S = "spine_03"
    k = {}
    yback = lambda at, size: at.y + size[1] / 2
    # Assault: a big left shoulder shield, a high collar bar, shells across the chest and a flat thruster pack.
    big = pauldron(w, "accent", 1.20, 2, flare=0.3, trim="armour", square=0.9)
    small = flip(pauldron(w, "accent", 0.98, 2))
    sz = (0.27, 0.085, 0.25)
    b, at = pack(w, sz, -0.105)
    a = big + small + [b, box("armour", S, (0.21, 0.03, 0.17), at + V3((0, 0.048, 0.02)), bevel=0.01)]
    for s in (1, -1):
        a += [tube("steel", S, at + V3((0.095 * s, 0.035, -0.06)), at + V3((0.105 * s, 0.07, -0.165)), 0.030, 0.037, hollow=0.75), tube("dark", S, at + V3((0.10 * s, 0.03, 0.07)), at + V3((0.10 * s, 0.03, 0.145)), 0.028, n=12)]
    for i in range(6):                              # shells on a belt from the right shoulder to the left hip
        t, ang = lerp(w.tz(w.sh.z - 0.215), w.tz(w.sh.z - 0.275), i / 5), lerp(-40, 40, i / 5)
        p, d = w.torso.at(t, ang, 0.031), w.torso.dir(ang)
        a += [tube("accent", "spine_02", p - UP * 0.024, p + UP * 0.016, 0.0095, n=8, bevel=0.0015), tube("steel", "spine_02", p - UP * 0.027, p - UP * 0.015, 0.0105, n=8, bevel=0.0015)]
        del d
    lens = H1.at(60, 0.062, 0.022)
    a += [box("dark", "head", (0.05, 0.05, 0.028), H1.at(-62, 0.066, 0.020), Matrix.Rotation(D(62), 3, "Z"), bevel=0.006)]
    k["assault"] = a
    # Heavy: massive square shoulders, an extra chest slab, a twin rocket launcher over the right shoulder, an ammunition drum.
    bulk = pauldron(w, "accent", 1.30, 2, flare=0.45, trim="armour", square=1.6)
    sz = (0.33, 0.13, 0.33)
    b, at = pack(w, sz, -0.13)
    h = bulk + mirrored(bulk) + [b, box("armour", S, (0.27, 0.035, 0.20), at + V3((0, 0.075, -0.03)), bevel=0.010)]
    tz = w.sh.z + 0.185
    for x in (-0.150, -0.232):
        h += [tube("armour", S, V3((x, at.y + 0.12, tz)), V3((x, at.y - 0.20, tz + 0.012)), 0.039, n=16, bevel=0.003, hollow=0.8), tube("dark", S, V3((x, at.y + 0.17, tz - 0.002)), V3((x, at.y + 0.11, tz)), 0.032, 0.041, n=14), tube("accent", S, V3((x, at.y - 0.165, tz + 0.011)), V3((x, at.y - 0.178, tz + 0.012)), 0.0405, n=16, bevel=0.001),
              tube("lamp", S, V3((x, at.y - 0.12, tz + 0.01)), V3((x, at.y - 0.165, tz + 0.011)), 0.020, n=10)]
    h += [box("dark", S, (0.19, 0.12, 0.05), V3((-0.185, at.y, tz - 0.052)), bevel=0.008), box("dark", S, (0.07, 0.07, 0.16), V3((-0.12, at.y + 0.005, tz - 0.12)), bevel=0.008),
          tube("steel", S, at + V3((0.10, 0.03, 0.10)), at + V3((0.10, 0.03, 0.235)), 0.046, n=16, bevel=0.006), tube("dark", S, at + V3((0.10, 0.03, 0.23)), at + V3((0.10, 0.03, 0.25)), 0.030, n=12)]
    h += [w.torso.plate("armour", S, (w.tz(w.sh.z - 0.035), lambda u: w.tz(w.sh.z - 0.165 - 0.02 * tent(u))), (-34, 34), off=0.054, thick=0.016, bulge=lambda u, v: 0.022 * math.sin(math.pi * (0.2 + 0.7 * v)), nu=8, nv=4),
          w.torso.plate("accent", S, (w.tz(w.sh.z - 0.060), w.tz(w.sh.z - 0.082)), (-28, 28), off=0.071, thick=0.005, bulge=lambda u, v: 0.022 * math.sin(math.pi * 0.42), nu=8, nv=1, bevel=0.002)]
    h += [H1.band("armour", (-70, 70), (0.100, 0.050), off=0.020, thick=0.013, bulge=lambda u, v: 0.012 * v, nu=14, nv=2)]
    k["heavy"] = h
    # Sharpshooter: light shoulders, a long antenna, an eyepiece, a bedroll and a slim quiver of cells; a holster.
    pad = pauldron(w, "accent", 0.90, 1)
    sz = (0.19, 0.075, 0.27)
    b, at = pack(w, sz, -0.115)
    q = pad + mirrored(pad) + [b, tube("sash", S, at + V3((-0.135, 0.02, -0.165)), at + V3((0.135, 0.02, -0.165)), 0.048, n=16, bevel=0.008)]
    for x in (-0.085, 0.085):
        q.append(tube("dark", S, at + V3((x - 0.012, 0.02, -0.165)), at + V3((x + 0.012, 0.02, -0.165)), 0.051, n=16))
    an = at + V3((0.075, 0.02, 0.10))
    q += [tube("steel", S, an, an + V3((0.0, 0.015, 0.13)), 0.011, 0.009, n=8), tube("dark", S, an + V3((0, 0.015, 0.12)), an + V3((0.0, 0.050, 0.56)), 0.0045, 0.003, n=6, bevel=0), tube("lamp", S, an + V3((0, 0.050, 0.555)), an + V3((0, 0.052, 0.575)), 0.008, n=8), box("dark", S, (0.075, 0.03, 0.11), at + V3((-0.045, 0.048, 0.055)), bevel=0.006), box("lamp", S, (0.04, 0.006, 0.008), at + V3((-0.045, 0.064, 0.085)), bevel=0.001)]
    e = H1.at(-30, 0.018, 0.010)
    ed = V3((-0.18, -1, 0)).normalized()
    q += [tube("dark", "head", e - ed * 0.012, e + ed * 0.052, 0.025, 0.021, n=14, bevel=0.003), tube("lamp", "head", e + ed * 0.050, e + ed * 0.055, 0.015, n=12), box("dark", "head", (0.018, 0.085, 0.020), H1.at(-76, 0.024, 0.016), Matrix.Rotation(D(20), 3, "Z"), bevel=0.004)]
    # Nape cloth: the scarf that marks a marksman.
    nc = w.neck + V3((0, 0.004, -0.028))
    q.append(surface(lambda u, v: nc + V3((math.sin(u * 6.283) * (0.120 + 0.018 * math.sin(v * 3.14) + 0.006 * math.sin(u * 25)), -math.cos(u * 6.283) * (0.118 + 0.022 * math.sin(v * 3.14)) - 0.004, lerp(-0.040, 0.030, v) + 0.012 * math.cos(u * 6.283) - 0.022 * (1 + math.cos(u * 6.283)) * (1 - v))), [i / 24 for i in range(24)], [0, 0.25, 0.5, 0.75, 1], "sash", S, 0.008, 0.003, wrap=True, out=nc))
    hl = w.thigh
    q += [o for o in flip([w.on(hl, 0.40, 96, 0.050, "dark", "thigh_l", (0.050, 0.17, 0.030), bevel=0.008), w.on(hl, 0.26, 100, 0.055, "steel", "thigh_l", (0.034, 0.07, 0.022), bevel=0.006)])]
    k["sharpshooter"] = q
    # Medic: white shoulders with crosses, a big white field pack with rolled dressings, a lamp by the visor.
    pad = pauldron(w, "accent", 1.04, 2)
    sz = (0.31, 0.135, 0.31)
    b, at = pack(w, sz, -0.115, "sash", 0.022)
    m = pad + mirrored(pad) + [b]
    yb = yback(at, sz)
    m += [box("cross", S, (0.130, 0.012, 0.040), V3((0, yb + 0.004, at.z + 0.03)), bevel=0.003), box("cross", S, (0.040, 0.012, 0.130), V3((0, yb + 0.0045, at.z + 0.03)), bevel=0.003)]
    for s in (1, -1):
        m += [box("dark", S, (0.026, 0.142, 0.318), at + V3((0.105 * s, 0.002, 0)), bevel=0.006), box("web", S, (0.055, 0.10, 0.17), at + V3((0.180 * s, 0, -0.045)), bevel=0.012), tube("steel", S, at + V3((0.180 * s, 0.01, 0.04)), at + V3((0.180 * s, 0.01, 0.115)), 0.022, n=12, bevel=0.005)]
    m += [tube("armour", S, at + V3((-0.14, 0.0, 0.195)), at + V3((0.14, 0.0, 0.195)), 0.043, n=16, bevel=0.008)]
    for s, nm in ((1, "l"), (-1, "r")):
        c = w.sh + V3((0.004, 0.006, -0.012)); o = V3((0.80, 0, 0.60)).normalized()
        c = V3((c.x * s, c.y, c.z)); o = V3((o.x * s, 0, o.z))
        R = Matrix((V3((0, 1, 0)), o.cross(V3((0, 1, 0))), o)).transposed()
        p = c + o * 0.119
        m += [box("cross", f"pad_{nm}", (0.060, 0.019, 0.008), p, R, bevel=0.002), box("cross", f"pad_{nm}", (0.019, 0.060, 0.0085), p, R, bevel=0.002)]
    m += [box("dark", "head", (0.030, 0.050, 0.034), H1.at(82, 0.055, 0.018), Matrix.Rotation(D(-10), 3, "Z"), bevel=0.006), tube("lamp", "head", H1.at(76, 0.055, 0.016) + V3((0.004, -0.012, 0)), H1.at(76, 0.055, 0.016) + V3((0.004, -0.020, 0)), 0.012, n=10),
          w.on(w.thigh, 0.44, 60, 0.03, "sash", "thigh_l", (0.09, 0.12, 0.045), bevel=0.012), w.on(w.thigh, 0.44, 60, 0.074, "cross", "thigh_l", (0.045, 0.014, 0.004), bevel=0.001), w.on(w.thigh, 0.44, 60, 0.074, "cross", "thigh_l", (0.014, 0.045, 0.0044), bevel=0.001)]
    k["medic"] = m
    # Comms specialist: a tall radio set with a whip antenna and a folded dish, a handset on its cord, a headset and boom mike.
    pad = pauldron(w, "accent", 1.0, 2, trim="armour")
    sz = (0.27, 0.115, 0.36)
    b, at = pack(w, sz, -0.115)
    yb = yback(at, sz)
    q = pad + mirrored(pad) + [b, box("armour", S, (0.225, 0.022, 0.20), V3((0, yb + 0.006, at.z - 0.055)), bevel=0.008), box("accent", S, (0.275, 0.12, 0.034), at + V3((0, 0.001, 0.135)), bevel=0.008),
          box("lamp", S, (0.105, 0.006, 0.045), V3((-0.035, yb + 0.018, at.z - 0.005)), bevel=0.002)]
    for i in range(3):
        q.append(tube("steel", S, V3((-0.07 + 0.07 * i, yb + 0.012, at.z - 0.10)), V3((-0.07 + 0.07 * i, yb + 0.030, at.z - 0.10)), 0.016, 0.014, n=12, bevel=0.002))
    an = at + V3((0.105, 0.01, 0.17))
    q += [tube("steel", S, an, an + V3((0, 0.006, 0.12)), 0.014, 0.011, n=10), tube("accent", S, an + V3((0, 0.006, 0.115)), an + V3((0, 0.010, 0.15)), 0.016, n=10), tube("dark", S, an + V3((0, 0.010, 0.14)), an + V3((0.0, 0.07, 0.82)), 0.0060, 0.0035, n=6, bevel=0), tube("lamp", S, an + V3((0, 0.070, 0.815)), an + V3((0, 0.072, 0.845)), 0.011, n=8)]
    ds = at + V3((-0.085, 0.015, 0.235))
    q += [tube("steel", S, at + V3((-0.085, 0.01, 0.16)), ds, 0.012, n=8), tube("armour", S, ds, ds + V3((-0.012, 0.045, 0.022)), 0.022, 0.082, n=20, bevel=0.003, hollow=0.9), tube("lamp", S, ds + V3((-0.004, 0.02, 0.01)), ds + V3((-0.014, 0.062, 0.030)), 0.007, n=8)]
    hs = w.torso.at(w.tz(w.sh.z - 0.13), 40, 0.045)
    q += [box("dark", S, (0.035, 0.030, 0.115), hs, bevel=0.010), hose("dark", S, [at + V3((0.13, 0.0, -0.06)), w.torso.at(w.tz(w.sh.z - 0.22), 100, 0.045), w.torso.at(w.tz(w.sh.z - 0.24), 62, 0.045), hs + V3((0, 0, -0.055))], 0.008, n=6, steps=12)]
    ear = H1.at(84, 0.030, 0.016)
    q += [tube("accent", "head", ear - V3((0.012, 0, 0)), ear + V3((0.020, 0, 0)), 0.040, 0.036, n=16, bevel=0.004), hose("dark", "head", [ear + V3((0.004, -0.02, -0.02)), H1.at(58, -0.045, 0.035), H1.at(26, -0.070, 0.030)], 0.0055, n=6, steps=8), box("lamp", "head", (0.018, 0.012, 0.012), H1.at(24, -0.070, 0.032), bevel=0.003)]
    k["comms"] = q
    # Trooper: plain angular shoulders, a low radio pack.
    pad = pauldron(w, "armour", 1.02, 2, flare=0.2, trim="accent", square=0.6)
    sz = (0.23, 0.08, 0.22)
    b, at = pack(w, sz, -0.13)
    k["trooper"] = pad + mirrored(pad) + [b, box("armour", S, (0.17, 0.03, 0.10), at + V3((0, 0.045, 0.045)), bevel=0.008), tube("dark", S, at + V3((0.09, 0.0, 0.10)), at + V3((0.09, 0.012, 0.26)), 0.006, 0.004, n=6, bevel=0)]
    # Raider: one bladed shoulder, a swept fin on the helmet, twin boosters.
    blade = pauldron(w, "accent", 1.10, 2, blade=0.75, trim="armour")
    small = flip(pauldron(w, "accent", 0.92, 1))
    sz = (0.15, 0.07, 0.24)
    b, at = pack(w, sz, -0.11)
    r = blade + small + [b]
    for s in (1, -1):
        c = at + V3((0.105 * s, 0.035, 0))
        r += [tube("armour", S, c + V3((0.012 * s, 0.0, 0.125)), c + V3((0.02 * s, 0.025, -0.11)), 0.040, 0.050, n=14, bevel=0.006), tube("steel", S, c + V3((0.02 * s, 0.025, -0.105)), c + V3((0.026 * s, 0.045, -0.175)), 0.036, 0.047, n=14, hollow=0.8), tube("dark", S, c + V3((0.012 * s, 0, 0.12)), c + V3((0.008 * s, -0.006, 0.165)), 0.032, 0.014, n=12)]
    from geo import profile
    f0 = H2.c
    fin = profile("accent", "head", [(-f0.y + 0.105, f0.z + 0.108), (-f0.y + 0.030, f0.z + 0.180), (-f0.y - 0.090, f0.z + 0.205), (-f0.y - 0.205, f0.z + 0.165), (-f0.y - 0.150, f0.z + 0.105), (-f0.y - 0.140, f0.z + 0.05), (-f0.y, f0.z + 0.11)], 0.010, 0.004, top=0.004)
    r.append(fin)
    k["raider"] = r
    # Gunner: hunched under a big power pack with a drum, heavy round shoulders, cables to the hips.
    bulk = pauldron(w, "armour", 1.26, 2, flare=0.35, trim="accent", square=1.2)
    sz = (0.36, 0.15, 0.34)
    b, at = pack(w, sz, -0.115)
    g = bulk + mirrored(bulk) + [b, tube("steel", S, at + V3((0, 0.05, -0.02)), at + V3((0, 0.125, -0.02)), 0.105, 0.098, n=22, bevel=0.008), tube("accent", S, at + V3((0, 0.12, -0.02)), at + V3((0, 0.133, -0.02)), 0.050, n=16, bevel=0.003), box("armour", S, (0.30, 0.12, 0.06), at + V3((0, -0.01, 0.195)), taper=(0.8, 0.8), bevel=0.012)]
    for s in (1, -1):
        g += [box("lamp", S, (0.012, 0.006, 0.09), at + V3((0.150 * s, 0.075, 0.06)), bevel=0.001), hose("dark", S, [at + V3((0.17 * s, 0.03, -0.10)), at + V3((0.225 * s, -0.03, -0.15)), w.torso.at(w.tz(w.sh.z - 0.20), 62 * s, 0.03), w.torso.at(w.tz(w.sh.z - 0.16), 34 * s, 0.04)], 0.013, n=8, steps=12)]
    g.append(H2.band("armour", (60, 300), (0.075, -0.035), off=0.016, thick=0.012, nu=16, nv=3))
    k["gunner"] = g
    # Captain: gold shoulders with a second tier, a tall crest, a command mast.
    pad = pauldron(w, "accent", 1.12, 2, flare=0.5, trim="armour", square=0.4)
    sz = (0.23, 0.085, 0.25)
    b, at = pack(w, sz, -0.12)
    c = pad + mirrored(pad) + [b, box("accent", S, (0.18, 0.02, 0.035), at + V3((0, 0.045, 0.06)), bevel=0.005)]
    crest = profile("accent", "head", [(-f0.y + 0.128, f0.z + 0.085), (-f0.y + 0.120, f0.z + 0.170), (-f0.y + 0.030, f0.z + 0.228), (-f0.y - 0.085, f0.z + 0.215), (-f0.y - 0.155, f0.z + 0.130), (-f0.y - 0.150, f0.z + 0.02), (-f0.y - 0.115, f0.z + 0.06), (-f0.y, f0.z + 0.12)], 0.016, 0.005, top=0.009)
    c.append(crest)
    an = at + V3((-0.085, 0.01, 0.10))
    c += [tube("steel", S, an, an + V3((0, 0.01, 0.12)), 0.012, 0.010, n=8), tube("dark", S, an + V3((0, 0.01, 0.11)), an + V3((-0.01, 0.04, 0.42)), 0.005, 0.003, n=6, bevel=0), box("lamp", S, (0.016, 0.016, 0.03), an + V3((-0.01, 0.04, 0.43)), bevel=0.003)]
    # Half skirt of plates behind the hips: stiff tabs on the belt.
    for ang in (140, 180, 220):
        c.append(w.torso.plate("accent", "pelvis", (w.tz(w.pel.z + 0.045), w.tz(w.pel.z - 0.075)), (ang - 17, ang + 17), off=0.016, thick=0.009, nu=4, nv=3))
    k["captain"] = c
    # Which packs are soft enough for straps, and where: how far out, and from what height to what height.
    soft = dict(sharpshooter=(0.060, -0.00, -0.22), trooper=(0.075, -0.045, -0.22), captain=(0.075, -0.02, -0.22), raider=(0.045, -0.00, -0.21), assault=(0.112, -0.01, -0.20))
    for n, parts in k.items():
        parts += detail.kit_bits(w, parts, n in soft and (soft[n][0], w.sh.z + soft[n][1], w.sh.z + soft[n][2]))
    return k
