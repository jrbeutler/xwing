"""The small things that make armour look made: bolts, panel seams, vents, webbing and buckles. Each is laid on by dropping it from
outside onto the pieces already there, so it follows whatever shape they have."""
import math

from mathutils import Matrix, Vector

from cloth import mesh_tree
from geo import D, box, finish, lerp, tube

V3 = Vector


class Lay:
    """Drops things onto some pieces."""

    def __init__(self, parts):
        self.tree, self.out = mesh_tree([p.ob for p in parts]), []

    def drop(self, frm, way, reach=0.25):
        """-> where a line from `frm` lands, and which way the surface faces there; None if it misses."""
        way = V3(way).normalized()
        p, n, _, _ = self.tree.ray_cast(V3(frm), way, reach)
        if p is None:
            return None
        return p, (n if n.dot(way) < 0 else -n)

    def on(self, limb, t, ang):
        d = limb.dir(ang)
        return self.drop(limb.at(t, ang, 0.10), -d, 0.12)

    def bolt(self, bone, hit, r=0.0055, mat="steel"):
        if hit:
            p, n = hit
            self.out.append(tube(mat, bone, p - n * 0.002, p + n * 0.0022, r, r * 0.82, n=6, bevel=0))

    def strip(self, bone, hits, width=0.0035, mat="dark", high=0.0011, thick=0.0):
        """A narrow band along some landed points: a seam, or with some thickness a strap."""
        hits = [h for h in hits if h]
        if len(hits) < 2:
            return
        if not thick:
            # Between two landings the surface may bulge: land again half way, twice.
            for _ in range(2):
                more = [hits[0]]
                for (p, n), (q, m) in zip(hits, hits[1:]):
                    a = (n + m).normalized()
                    mid = self.drop((p + q) / 2 + a * 0.012, -a, 0.03)
                    more += [mid, (q, m)] if mid else [(q, m)]
                hits = more
        v, f, P = [], [], [h[0] for h in hits]
        for i, (p, n) in enumerate(hits):
            a = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
            s = a.cross(n).normalized() * width / 2
            v += [p - s + n * high, p + s + n * high]
        for i in range(len(hits) - 1):
            k = 2 * i
            q = (k, k + 1, k + 3, k + 2)
            nr = (v[q[1]] - v[q[0]]).cross(v[q[2]] - v[q[0]])
            f.append(q if nr.dot(hits[i][1]) > 0 else q[::-1])
        self.out.append(finish(v, f, mat, bone, thick, 0))

    def block(self, bone, hit, size, mat="dark", up=(0, 0, 1), sink=0.25, bevel=0.002):
        """A box lying on the surface: size = (across, along `up`, high)."""
        if not hit:
            return
        p, n = hit
        y = V3(up) - n * V3(up).dot(n)
        y = y.normalized() if y.length > 0.05 else n.orthogonal().normalized()
        self.out.append(box(mat, bone, size, p + n * size[2] * (0.5 - sink), Matrix((y.cross(n), y, n)).transposed(), bevel=bevel))

    def buckle(self, bone, hit, wide, up=(0, 0, 1)):
        self.block(bone, hit, (wide, wide * 1.25, 0.007), "dark", up)
        if hit:
            p, n = hit
            self.block(bone, (p + n * 0.005, n), (wide * 0.5, wide * 0.55, 0.003), "steel", up, bevel=0.001)


def line(f, a, b, n=8):
    return [f(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)) for i in range(n + 1)]


def limb_bits(w, one):
    """For one leg and one arm (they are mirrored with the rest)."""
    L = Lay(one)
    th, sh, fa, ua = w.thigh, w.shin, w.farm, w.uarm
    at = lambda limb: (lambda t, a: L.on(limb, t, a))
    for t, a in ((0.30, -32), (0.74, -32), (0.245, 90), (0.72, 96)):
        L.bolt("thigh_l", L.on(th, t, a))
    for k in range(3):                       # cooling slots in the raised panel
        L.strip("thigh_l", line(at(th), (0.56 + 0.032 * k, 4), (0.56 + 0.032 * k, 30), 3), 0.007, "dark")
    L.strip("thigh_l", line(at(th), (0.43, -10), (0.43, 54), 6), 0.0022)
    for t, a in ((0.24, -74), (0.24, 74), (0.66, -70), (0.66, 70)):
        L.bolt("calf_l", L.on(sh, t, a))
    for s in (1, -1):
        L.strip("calf_l", line(at(sh), (0.30, 20 * s), (0.66, 34 * s), 7), 0.0024)
        L.strip("calf_l", line(at(sh), (0.30, 20 * s), (0.25, 62 * s), 5), 0.0024)
    for k in range(4):
        L.strip("calf_l", line(at(sh), (0.56 + 0.022 * k, -9), (0.56 + 0.022 * k, 9), 2), 0.0045)
    for t, a in ((0.28, -92), (0.28, 92), (0.82, -88), (0.82, 88)):
        L.bolt("lowerarm_l", L.on(fa, t, a), 0.0045)
    for s in (1, -1):
        L.strip("lowerarm_l", line(at(fa), (0.24, 62 * s), (0.84, 58 * s), 6), 0.0024)
    for k in range(3):
        L.strip("lowerarm_l", line(at(fa), (0.58 + 0.045 * k, -22), (0.58 + 0.045 * k, 22), 3), 0.006)
    for s in (1, -1):
        L.bolt("knee_l", L.drop(w.kn + V3((0.052 * s, -0.2, 0.0)), (0, 1, 0)), 0.006)
    # Buckles on the straps round the limbs.
    for t in (0.355, 0.745):
        L.buckle("thigh_l", L.on(th, t, 140), 0.026)
    L.buckle("upperarm_l", L.on(ua, 0.83, 30), 0.020)
    for t in (0.845,):
        L.buckle("calf_l", L.on(sh, t, 70), 0.022)
    # A strap over the instep and a heel piece, laid on the boot itself.
    foot = mesh_tree_of(w, ["foot_l", "ball_l", "calf_l"])
    B = Lay.__new__(Lay); B.tree, B.out = foot, L.out
    for y, lift in ((w.an.y - 0.035, 0.10), (w.an.y - 0.070, 0.085)):
        c = V3((w.an.x + 0.006, y, 0.045))
        hits = [B.drop(c + V3((math.cos(D(a)), -0.25 * math.sin(D(a)), math.sin(D(a)))) * 0.16, V3((-math.cos(D(a)), 0.25 * math.sin(D(a)), -math.sin(D(a)))), 0.16) for a in range(-8, 190, 18)]
        B.strip("foot_l", hits, 0.021, "web", 0.0010, 0.004)
        hit = B.drop(c + V3((0.16, 0, 0.055)), (-1, 0, -0.34), 0.2)
        B.buckle("foot_l", hit, 0.018, (0, 1, 0))
    return L.out


def mesh_tree_of(w, bones):
    from geo import bone_bvh
    return bone_bvh(w.V, w.F, w.groups, bones, 0.5)


def pouch_bits(w, parts, angles, t):
    L = Lay(parts)
    for a in angles:
        L.block("pelvis", L.on(w.torso, t - 0.008, a), (0.014, 0.060, 0.004), "dark", sink=0.1, bevel=0.001)
        L.block("pelvis", L.on(w.torso, t - 0.030, a), (0.020, 0.014, 0.007), "steel", sink=0.1, bevel=0.002)
    return L.out


def chest_bits(w, parts, side):
    L, tr, S = Lay(parts), w.torso, "spine_03"
    under = Lay(parts[:-1])                  # without the neck guard, the last piece, which would catch the shoulder straps
    z = lambda up: w.tz(w.sh.z + up)
    at = lambda up, a: L.on(tr, z(up), a)
    for s in (1, -1):
        if side == "p1":
            for up, a in ((-0.035, 13), (-0.028, 56), (-0.180, 13), (-0.150, 58)):
                L.bolt(S, at(up, a * s))
            L.strip(S, line(at, (-0.140, 10 * s), (-0.128, 60 * s), 7), 0.0026)
            L.strip(S, line(at, (-0.140, 34 * s), (-0.186, 34 * s), 4), 0.0026)
            for k in range(3):
                L.strip(S, line(at, (-0.152 - 0.010 * k, 16 * s), (-0.152 - 0.010 * k, 27 * s), 2), 0.005)
        else:
            for up, a in ((-0.034, 52), (-0.130, 54), (-0.190, 20)):
                L.bolt(S, at(up, a * s))
            L.strip(S, line(at, (-0.125, 8 * s), (-0.118, 52 * s), 7), 0.0028)
        # Back plate: a seam down each side and slots.
        L.strip(S, line(at, (0.0, 150 * s), (-0.20, 156 * s), 8), 0.0028)
        for up, a in ((-0.02, 130), (-0.19, 132)):
            L.bolt(S, at(up, a * s))
        L.buckle(S, at(-0.140, 78 * s), 0.030, (0, 1, 0))
        # Webbing over the shoulder plates, with its buckle in front.
        x, top = 0.095 * s, w.sh.z + 0.25
        hits = [under.drop((x, y, top), (0, 0, -1), 0.42) for y in [lerp(-0.085, 0.085, i / 10) for i in range(11)]]
        L.strip(S, hits, 0.030, "web", 0.001, 0.003)
        L.buckle(S, under.drop((x, -0.075, top), (0, 0.15, -1), 0.42), 0.032, (0, 1, 0))
        for b, up in (("spine_02", -0.235), ("spine_01", -0.286)):
            L.bolt(b, at(up, 34 * s), 0.0045)
    # A small radio clipped on the left of the chest, and its lead.
    L.block(S, at(-0.098, 46), (0.034, 0.060, 0.020), "dark", bevel=0.004)
    hit = at(-0.082, 46)
    L.block(S, hit, (0.018, 0.006, 0.004), "steel", sink=0.1, bevel=0.001)
    return L.out


def helm_bits(H, parts, side):
    L = Lay(parts)

    def at(z, a):
        p = H.at(a, z, 0.09)
        d = H.at(a, z, 0.0) - p
        return L.drop(p, d, 0.16)

    def over(a, side_ang):
        """Over the crown from ear to ear, leaning `side_ang` forward."""
        d = V3((math.sin(D(a)), -math.sin(D(side_ang)) * math.cos(D(a)), math.cos(D(a)) * math.cos(D(side_ang))))
        c = H.c + V3((0, 0, 0.02))
        return L.drop(c + d * 0.30, -d, 0.3)
    h = "head"
    for lean in (34, -30):
        for s in (1, -1):
            L.strip(h, [over(s * (14 + i * 7.5), lean) for i in range(9)], 0.0026)
    if side == "p1":
        for s in (1, -1):
            for z, a in ((0.050, 62), (-0.045, 64), (-0.100, 64), (0.056, 30)):
                L.bolt(h, at(z, a * s), 0.0042)
            L.strip(h, line(at, (-0.030, 104 * s), (-0.030, 172 * s), 9), 0.0026)
            L.strip(h, line(at, (-0.030, 120 * s), (-0.096, 120 * s), 5), 0.0026)
            for k in range(3):                       # breathing slots in the jaw
                L.strip(h, line(at, (-0.062 - 0.012 * k, 22 * s), (-0.062 - 0.012 * k, 36 * s), 3), 0.005)
            L.block(h, at(0.040, 112 * s), (0.060, 0.016, 0.010), "dark", bevel=0.002)
            for k in range(4):
                L.block(h, at(0.040, (101 + 7.2 * k) * s), (0.005, 0.020, 0.013), "dark", bevel=0)
        # A rubber seal along the visor.
        L.strip(h, line(at, (0.0375, -72), (0.0375, 72), 18), 0.006, "dark", 0.001, 0.002)
        L.strip(h, [at(-0.026 - 0.020 * max(0, 1 - abs(a) / 78), a) for a in range(-72, 73, 8)], 0.006, "dark", 0.001, 0.002)
    else:
        for s in (1, -1):
            for z, a in ((0.052, 52), (-0.030, 56), (-0.095, 90)):
                L.bolt(h, at(z, a * s), 0.0042)
            L.strip(h, line(at, (0.010, 110 * s), (0.010, 174 * s), 9), 0.0026)
            for k in range(3):
                L.strip(h, line(at, (-0.045 - 0.012 * k, 30 * s), (-0.040 - 0.012 * k, 46 * s), 3), 0.005)
    return L.out


def kit_bits(w, parts, straps):
    """Bolts and a seam on each shoulder; webbing and buckles down the pack."""
    L = Lay([p for p in parts if p.bone.startswith("pad")])
    for s, nm in ((1, "l"), (-1, "r")):
        c = V3(((w.sh.x + 0.004) * s, w.sh.y + 0.006, w.sh.z - 0.012))

        def at(a, b, s=s, c=c):
            """a = front to back, b = from the neck down over the shoulder."""
            o, dn = V3((0.80 * s, 0, 0.60)), V3((0.60 * s, 0, -0.80))
            d = o * math.cos(D(a)) * math.cos(D(b)) + V3((0, 1, 0)) * math.sin(D(a)) + dn * math.cos(D(a)) * math.sin(D(b))
            return L.drop(c + d * 0.30, -d, 0.26)
        for a, b in ((-52, -22), (52, -22), (-50, 20), (50, 20)):
            L.bolt(f"pad_{nm}", at(a, b), 0.006)
        L.strip(f"pad_{nm}", [at(a, -32) for a in range(-56, 57, 14)], 0.0028)
    out = L.out
    if straps:
        L, S = Lay([p for p in parts if p.bone == "spine_03"]), "spine_03"
        x, top, low = straps
        # Only as far as the pack's own depth, so straps never stretch to something beyond it.
        for s in (1, -1):
            hits = [L.drop((x * s, 0.50, lerp(top, low, i / 7)), (0, -1, 0), 0.42) for i in range(8)]
            hits = [h for h in hits if h and h[1].y > 0.5]
            if hits:
                L.strip(S, hits, 0.022, "dark", 0.001, 0.003)
                L.buckle(S, hits[len(hits) // 3], 0.027)
        for k in (0.45, 0.62, 0.79):
            z = lerp(top, low, k)
            hits = [L.drop((lerp(-x - 0.012, x + 0.012, i / 4), 0.50, z), (0, -1, 0), 0.42) for i in range(5)]
            L.strip(S, [h for h in hits if h and h[1].y > 0.5], 0.016, "web", 0.0008, 0.002)
        out = out + L.out
    return out
