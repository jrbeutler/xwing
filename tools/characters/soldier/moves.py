"""The soldiers' clips, posed by IK: the gun leads and the hands follow it, feet stay where they are planted.

Axes (Blender): the soldier faces -Y, +X is their left, Z up. A pose is a dict of numbers (see STAND), so clips can blend poses
before solving. Clips that hide have the cover straight ahead, its face about 0.75 m from the origin; _l has the left
shoulder to it (looking along it to the right), _r the right shoulder.
"""
import math

import bpy
from mathutils import Matrix, Quaternion, Vector

from anim import hermite, rx, ry, rz, smooth
from rigpose import RigData, align, two_bone_ik

FPS = 30
V = Vector
TAU = 2 * math.pi
RUN_T, RUN_STRIDE = 0.60, 3.30          # seconds and metres for two steps
LUG_T, LUG_STRIDE = 0.66, 2.35          # the same, with someone over the shoulder

STAND = dict(
    pel=(0, 0.01, 0.925), pelr=(4, 0, -14),                 # hips: place; lean forward, lean left, turn left (degrees)
    spine=(4, 0, -6),                                       # the same, spread over the back, on top of the hips
    head=(2, 0, 0),                                         # the same, in the world
    fl=(0.15, -0.20, 0, 6, 0, 1), fr=(-0.15, 0.02, 0, -28, 0, 1),   # ball of each foot; turn; heel up; 1 = toes stay flat
    kl=(0.15, -1, 0), kr=(-0.35, -1, 0),                    # the way each knee points
    gun=(-0.15, -0.225, 1.17), gunr=(38, -24, 0), gc=1,     # grip place, turn/up/roll; gc 1 = fixed to the chest, 0 = to the world
    el=(0.75, 0.1, -1), er=(-0.8, 0.45, -1),                # the way each elbow points
    lw=1, lhp=(0.4, 0, 1), lhr=(0, 0, 0),                   # left hand: 1 = on the gun, 0 = at lhp
    rw=1, rhp=(-0.4, 0, 1), rhr=(0, 0, 0),                  # right hand likewise
    lat=(0, 0, 0), pg=0,                                    # left hand on the gun: moved along it; 1 = round a pistol's grip
    cl=(8, 0), cr=(0, 0))                                   # collar bones: forward, up


def tup(v):
    return tuple(v) if isinstance(v, (tuple, list, Vector)) else v


def P(b=STAND, **k):
    return {**b, **{n: tup(v) for n, v in k.items()}}


def mix(a, b, t):
    out = {}
    for k in a:
        x, y = a[k], b[k]
        out[k] = tuple(p + (q - p) * t for p, q in zip(x, y)) if isinstance(x, tuple) else x + (y - x) * t
    return out


def turned(p, deg, to=(0, 0)):
    """The whole pose turned left about the origin, then moved."""
    R, d = rz(deg), V((to[0], to[1], 0))
    q = dict(p)
    for k in ("pel", "lhp", "rhp"):
        q[k] = tuple(R @ V(p[k]) + d)
    for k in ("kl", "kr", "el", "er"):
        q[k] = tuple(R @ V(p[k]))
    for k in ("fl", "fr"):
        f = p[k]
        q[k] = (*(R @ V(f[:3]) + d), f[3] + deg, f[4], f[5])
    for k in ("pelr", "head"):
        q[k] = (p[k][0], p[k][1], p[k][2] + deg)
    if p["gc"] < 0.5:
        q["gun"] = tuple(R @ V(p["gun"]) + d)
        q["gunr"] = (p["gunr"][0] + deg, *p["gunr"][1:])
    for k in ("lhr", "rhr"):
        q[k] = (p[k][0] + deg, *p[k][1:])
    return q


def lean(r):
    return rz(r[2]) @ rx(r[0]) @ ry(r[1])


def bearing(r):
    return rz(r[0]) @ rx(-r[1]) @ ry(r[2])


class Solver:
    def __init__(self, arm, hands, fore):
        self.arm, self.rig = arm, RigData(arm)
        self.palm = {}
        for s, d, n, at in (("r", V((0.0, -0.94, -0.34)), V((1, 0, 0)), V((0, 0.012, -0.018))), ("l", V((-0.72, -0.60, 0.10)), V((0.10, 0.10, 1)), V((0.004, -fore[0], fore[1] - 0.004)))):
            h = hands[s]
            R = align(h["d"], h["n"], d, n)            # rest hand -> hand on the gun, in the gun's axes
            self.palm[s] = (R, at - R @ (h["palm"] - h["wrist"]), h)
        h = hands["l"]
        R = align(h["d"], h["n"], V((-0.30, -0.88, -0.30)), V((-1, 0.30, 0.05)))
        self.wrap = (R, V((0.036, -0.022, -0.050)) - R @ (h["palm"] - h["wrist"]))

    def solve(self, p):
        rig, q = self.rig, {}
        q["pelvis"] = lean(p["pelr"])
        sp = lean(p["spine"])
        for n, k in (("spine_01", 0.35), ("spine_02", 0.35), ("spine_03", 0.30)):
            q[n] = Quaternion().slerp(sp, k)
        off = V(p["pel"]) - rig.head("pelvis")
        for s, sg in (("l", 1), ("r", -1)):
            f, u = p[f"c{s}"]
            q[f"clavicle_{s}"] = rz(-sg * f) @ ry(-sg * u)
        Rw, H = rig.solve(q, off)
        head = lean(p["head"])
        nk = Rw["spine_03"].slerp(head, 0.45)
        q["neck_01"], q["head"] = Rw["spine_03"].inverted() @ nk, nk.inverted() @ head
        # Legs.
        for s in ("l", "r"):
            f = p[f"f{s}"]
            R = rz(f[3]) @ rx(f[4])
            ball = rig.head(f"ball_{s}"); ball.z = 0
            A = V(f[:3]) + R @ (rig.head(f"foot_{s}") - ball)
            toe = Quaternion().slerp(rx(-max(-20, min(60, f[4]))), f[5]) if f[4] > 0 else Quaternion()
            self.limb(q, Rw["pelvis"], H[f"thigh_{s}"], ("thigh", "calf", "foot"), s, A, R, V(p[f"k{s}"]), V((0, -1, 0)))
            q[f"ball_{s}"] = toe
        # The gun, fixed to the chest or in the world.
        g0, G0 = V(p["gun"]), bearing(p["gunr"])
        c = p["gc"]
        g1 = H["spine_03"] + Rw["spine_03"] @ (g0 - rig.head("spine_03"))
        g, G = g0.lerp(g1, c), G0.slerp(Rw["spine_03"] @ G0, c)
        for s in ("r", "l"):
            R, at, h = self.palm[s]
            if s == "l":
                R, at = R.slerp(self.wrap[0], p["pg"]), at.lerp(self.wrap[1], p["pg"]) + V(p["lat"])
            on, w = p[f"{s}w"], 1.0
            Rh, W = G @ R, g + G @ at
            if on < 1:
                # Free: rhr/lhr turn the hand from hanging straight ahead, palm inward.
                free = bearing(p[f"{s}hr"]) @ align(h["d"], h["n"], V((0, -1, 0)), V((-1 if s == "l" else 1, 0, 0)))
                Rh, W = free.slerp(Rh, on), V(p[f"{s}hp"]).lerp(W, on)
            del w
            u0, l0 = rig.dir(f"upperarm_{s}"), rig.dir(f"lowerarm_{s}")
            self.limb(q, Rw[f"clavicle_{s}"], H[f"upperarm_{s}"], ("upperarm", "lowerarm", "hand"), s, W, Rh, V(p[f"e{s}"]), -(l0 - u0 * l0.dot(u0)))
        for s in ("l", "r"):
            q[f"pad_{s}"] = Quaternion().slerp(q[f"upperarm_{s}"], 0.62)
            q[f"elbow_{s}"] = Quaternion().slerp(q[f"lowerarm_{s}"], 0.5)
            q[f"knee_{s}"] = Quaternion().slerp(q[f"calf_{s}"], 0.5)
        Rw, H = rig.solve(q, off)
        q["gun"] = Rw["hand_r"].inverted() @ G
        shift = Rw["hand_r"].inverted() @ (g - H["hand_r"]) - (rig.head("gun") - rig.head("hand_r"))
        held = dict(r=self.palm["r"][1], l=self.palm["l"][1].lerp(self.wrap[1], p["pg"]) + V(p["lat"]))
        self.miss = max((H[f"hand_{s}"] - (g + G @ held[s])).length * p[f"{s}w"] for s in "lr")
        self.H = H
        return q, off, shift

    def limb(self, q, Rp, root, names, s, A, Rend, hint, bend0):
        """Two-bone IK. bend0 = which way the middle joint points at rest."""
        a, b, c = (f"{n}_{s}" for n in names)
        rig = self.rig
        K, A2, v = two_bone_ik(root, A, rig.length(a, b), rig.length(b, c), hint, soft=0.998)
        a0, b0 = (rig.head(b) - rig.head(a)).normalized(), (rig.head(c) - rig.head(b)).normalized()
        a1, b1 = (K - root).normalized(), (A2 - K).normalized()
        Ra = align(a0, bend0, a1, v)
        # Turn the lower bone by the bend alone, then share the hand's twist with it as a forearm does.
        Rb = align(b0, bend0, b1, v)
        if names[0] == "upperarm":
            rel = Rend @ Rb.inverted()
            tw = Quaternion((rel.w, *(b1 * V((rel.x, rel.y, rel.z)).dot(b1))))
            if tw.magnitude > 1e-4:
                tw.normalize()
                Rb = Quaternion().slerp(tw, 0.6) @ Rb
        q[a] = Rp.inverted() @ Ra
        q[b] = Ra.inverted() @ Rb
        q[c] = Rb.inverted() @ Rend

    def key(self, p, frame):
        q, off, shift = self.solve(p)
        for pb in self.arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            B = self.rig.bones[pb.name]["B"]
            r = B.inverted() @ q.get(pb.name, Quaternion()) @ B
            last = self.last.get(pb.name)
            if last and last.dot(r) < 0:
                r = -r
            self.last[pb.name] = r
            pb.rotation_quaternion = r
            pb.location = B.inverted() @ off if pb.name == "pelvis" else B.inverted() @ shift if pb.name == "gun" else (0, 0, 0)
            pb.keyframe_insert("rotation_quaternion", frame=frame, group=pb.name)
            if pb.name in ("pelvis", "gun"):
                pb.keyframe_insert("location", frame=frame, group=pb.name)


# ------------------------------------------------------------------------------- poses
AIM = P(pel=(0.0, 0.03, 0.895), pelr=(5, 0, -30), spine=(5, -2, -4), head=(8, -13, -2), fl=(0.15, -0.27, 0, 2, 0, 1), fr=(-0.13, 0.17, 0, -48, 0, 1), kl=(0.2, -1, 0), kr=(-0.7, -1, 0),
        gun=(-0.105, -0.325, 1.405), gunr=(0, 0, 0), gc=0, el=(0.55, 0.0, -1), er=(-1, 0.25, -0.55), cl=(10, 4), cr=(4, 6))
# Behind something low, the gun just over its top.
AIM_LOW = P(AIM, pel=(0.02, -0.02, 0.665), pelr=(16, 0, -26), spine=(8, -2, -8), head=(6, -13, -2), fl=(0.17, -0.30, 0, 6, 0, 1), fr=(-0.17, 0.24, 0, -40, 34, 1), kl=(0.35, -1, 0), kr=(-0.55, -1, 0), gun=(-0.105, -0.40, 1.155))
KNEEL = P(pel=(0.0, 0.03, 0.345), pelr=(18, 0, -6), spine=(24, 0, -8), head=(4, 0, 8), fl=(0.15, -0.36, 0, 4, 0, 1), fr=(-0.12, 0.20, 0, -4, 62, 1), kl=(0.18, -1, 0.3), kr=(-0.20, -1, -0.4),
          gun=(-0.13, -0.27, 1.19), gunr=(24, 20, -8), gc=1, el=(0.8, 0.1, -1), er=(-0.8, 0.4, -1), cl=(6, 0), cr=(6, 0))
CURLED = P(KNEEL, pel=(0.0, 0.05, 0.335), pelr=(26, 0, -4), spine=(34, 0, -4), head=(52, 0, 6), gun=(-0.10, -0.235, 1.22), gunr=(34, 42, -8), cl=(12, 8), cr=(12, 8))
WALL = P(pel=(0.0, 0.02, 0.90), pelr=(2, 0, 0), spine=(3, 0, 4), head=(3, 0, 14), fl=(0.13, -0.18, 0, 8, 0, 1), fr=(-0.13, 0.10, 0, -14, 0, 1), kl=(0.12, -1, 0), kr=(-0.25, -1, 0), gun=(-0.125, -0.245, 1.17), gunr=(26, 58, 0), gc=1, el=(0.6, 0.1, -1), er=(-0.8, 0.35, -1))
WALL_IN = P(WALL, pel=(0.0, 0.06, 0.70), pelr=(16, 0, 0), spine=(18, 0, 2), head=(34, 0, 4), fl=(0.15, -0.20, 0, 8, 0, 1), fr=(-0.14, 0.14, 0, -14, 22, 1), gun=(-0.11, -0.225, 1.20), gunr=(24, 72, 0), cl=(8, 8), cr=(8, 8))


def against(p, side, away, tilt=0.0, more=0):
    """Turn a pose to have one shoulder to the cover ahead: side 1 = the left one, facing right along it."""
    q = turned(p, -(84 - more) if side > 0 else 84 - more, (0, -away))
    # Lean on it: the hips stay out a little, the shoulders go in.
    q["pelr"] = (p["pelr"][0], p["pelr"][1] + side * tilt, q["pelr"][2])
    return q


def breathe(p, t, k=1.0, sway=1.0, look=0.0):
    b = 0.5 - 0.5 * math.cos(TAU * t)
    q = dict(p)
    q["spine"] = (p["spine"][0] - 1.5 * k * b, p["spine"][1], p["spine"][2] + 0.8 * sway * math.sin(TAU * t))
    q["pel"] = (p["pel"][0] + 0.006 * sway * math.sin(TAU * t), p["pel"][1], p["pel"][2] - 0.004 * k * b)
    s = math.sin(TAU * t)
    q["head"] = (p["head"][0] - 0.6 * k * b, p["head"][1], p["head"][2] + look * math.copysign(abs(s) ** 0.6, s))
    if p["gc"] < 0.5:
        q["gun"] = (p["gun"][0] + 0.0015 * s, p["gun"][1], p["gun"][2] + 0.003 * b)
    q["cl"] = (p["cl"][0], p["cl"][1] + 1.5 * k * b); q["cr"] = (p["cr"][0], p["cr"][1] + 1.5 * k * b)
    return q


def run(t, duty=0.34, S=RUN_STRIDE, y0=-0.36, lift=0.36, kick=96):
    """Two steps at S metres: foot down, roll, push off, heel up behind, knee through."""
    c, s = math.cos, math.sin

    def foot(ph, x, sg):
        yaw = sg * 4
        if ph < duty:
            u = ph / duty
            y = y0 + S * ph
            heel = -8 * (1 - smooth(0, 0.25, u)) + 52 * smooth(0.42, 1.0, u) ** 1.2
            return (x, y, 0.006, yaw, heel, 1)
        u = (ph - duty) / (1 - duty)
        ye = y0 + S * duty
        m = S * (1 - duty)
        y = hermite(ye, y0, m * 0.42, m * 0.55, u)
        z = 0.006 + lift * math.sin(math.pi * min(1, u * 1.02) ** 0.72) ** 1.4 * (1 - 0.35 * u) + 0.0
        heel = hermite(52, -8, 190, -10, u) if u < 1 else -8
        heel = min(kick, heel)
        return (x * (1 - 0.15 * s(math.pi * u)), y, z, yaw, heel, 1 - smooth(0, 0.3, u))
    fl, fr = foot(t % 1, 0.085, 1), foot((t + 0.5) % 1, -0.085, -1)
    # Lowest in mid stance, highest in flight; hips turn with the leading leg and the chest against them.
    bob = c(2 * TAU * (t - duty * 0.5))
    w = c(TAU * (t - 0.02))
    return P(pel=(0.014 * c(TAU * (t - duty / 2)), 0.0, 0.868 - 0.034 * bob), pelr=(13, 3.0 * c(TAU * (t - duty / 2)), -10 * w), spine=(9, -3.0 * c(TAU * (t - duty / 2)), 19 * w - 6), head=(6, 0, 1.5 * w),
             fl=fl, fr=fr, kl=(0.08, -1, 0.15), kr=(-0.08, -1, 0.15), gun=(-0.13, -0.285, 1.155 - 0.012 * bob), gunr=(40 + 3 * w, 22 + 2.5 * bob, 0), gc=1, el=(0.9, 0.3, -0.8), er=(-0.8, 0.6, -0.8))


def keyed(keys):
    """[(second, pose)] -> function of 0..1, easing between them."""
    T = keys[-1][0]

    def f(t):
        x = t * T
        for (a, p), (b, q) in zip(keys, keys[1:]):
            if x <= b:
                return mix(p, q, smooth(a, b, x))
        return keys[-1][1]
    return f, T


# Throwing with the left hand; the gun stays in the right.
CARRY = P(gun=(-0.24, -0.22, 1.10), gunr=(8, 30, -10))
T_OFF = P(CARRY, lw=0, lhp=(0.22, -0.30, 1.15), lhr=(-20, 0, 0), pelr=(4, 0, 10), spine=(4, 0, 8))
T_BACK = P(CARRY, lw=0, pel=(0.05, 0.10, 0.88), pelr=(-4, 4, 38), spine=(-10, 8, 22), head=(-4, 0, 6), fl=(0.17, 0.16, 0, 50, 0, 1), fr=(-0.12, -0.26, 0, -4, 0, 1), lhp=(0.42, 0.30, 1.62), lhr=(20, 70, 0), el=(1, 0.4, -0.3), gun=(-0.24, -0.24, 1.12), cl=(-12, 14))
T_GO = P(T_BACK, pel=(-0.02, -0.10, 0.90), pelr=(12, 0, -16), spine=(14, -8, -20), head=(0, 0, 0), fl=(0.17, 0.16, 0, 12, 48, 1), lhp=(0.20, -0.52, 1.80), lhr=(-8, 10, 0), el=(1, -0.2, 0.1), cl=(16, 14))
T_THRU = P(T_GO, pel=(-0.02, -0.12, 0.88), pelr=(18, 0, -26), spine=(20, -4, -22), lhp=(-0.04, -0.50, 1.08), lhr=(-30, -40, 0), el=(1, -0.3, -0.4))
# Falling back, to lie propped on the pack; and forward, face down.
F_HIT = P(STAND, pel=(0.0, 0.08, 0.86), pelr=(-14, 6, 4), spine=(-16, 6, 12), head=(-20, 8, 10), gun=(-0.26, -0.26, 1.16), gunr=(30, 34, -20), lw=0, lhp=(0.42, -0.20, 1.18), lhr=(10, 10, 0), fr=(-0.16, 0.22, 0, -28, 0, 1))
F_SIT = P(F_HIT, pel=(0.02, 0.34, 0.34), pelr=(-34, 6, 6), spine=(16, 4, 6), head=(2, 6, 8), fl=(0.18, -0.28, 0, 10, -6, 0), fr=(-0.18, -0.20, 0, -16, 0, 1), kl=(0.3, -0.6, 1), kr=(-0.4, -0.6, 1), lhp=(0.42, 0.40, 0.42), lhr=(10, -30, 0), el=(1, 0.6, 0.2),
          rw=0, rhp=(-0.46, 0.20, 0.52), rhr=(-10, -20, 0), er=(-1, 0.6, 0.1), gc=0, gun=(-0.50, 0.05, 0.40), gunr=(20, 5, -60))
WOUNDED = P(F_SIT, pel=(0.02, 0.36, 0.135), pelr=(-80, 4, 5), spine=(13, 2, 4), head=(-44, 8, 10), fl=(0.20, -0.36, 0.0, 8, 0, 0), fr=(-0.20, -0.52, 0.06, -34, -62, 0), kl=(0.15, -0.5, 1), kr=(-0.7, -0.2, 1), lw=0, lhp=(0.08, 0.10, 0.35), lhr=(-104, 0, -86), el=(1, 0.3, 0.25), rw=0, rhp=(-0.52, 0.34, 0.075), rhr=(24, -4, 84), er=(-1, 0.5, 0.25), gun=(-0.62, 0.12, 0.075), gunr=(16, 0, -84))
F_KNEES = P(STAND, pel=(0.0, -0.06, 0.46), pelr=(12, -4, -8), spine=(26, -4, 6), head=(38, -8, 4), fl=(0.14, 0.28, 0, 4, 66, 1), fr=(-0.13, 0.32, 0, -6, 68, 1), kl=(0.12, -1, -0.5), kr=(-0.12, -1, -0.5), lw=0, lhp=(0.36, -0.42, 0.55), lhr=(0, -50, 0), rw=0, rhp=(-0.34, -0.36, 0.62), rhr=(0, -50, 0), gc=0, gun=(-0.40, -0.50, 0.45), gunr=(20, -20, -50))
DEAD = P(F_KNEES, pel=(0.0, -0.18, 0.155), pelr=(88, 0, -4), spine=(-4, 0, 6), head=(86, 4, 42), fl=(0.17, 0.83, 0.075, 20, 158, 0), fr=(-0.27, 0.72, 0.075, -34, 158, 0), kl=(0.6, 0, -0.5), kr=(-1, 0, -0.1), lhp=(0.40, -0.98, 0.07), lhr=(-8, 0, -88), el=(1, 0.3, 0), rhp=(-0.46, -0.42, 0.07), rhr=(12, 0, 88), er=(-1, 0.3, 0), gun=(-0.52, -0.80, 0.07), gunr=(28, 0, -86))
# Over a comrade's shoulder: folded at the waist about the origin, face down.
CARRIED = P(STAND, pel=(0, 0.14, 0.04), pelr=(62, 0, 0), spine=(74, 0, 0), head=(150, 0, 0), fl=(0.10, 0.52, -0.62, 0, 60, 0), fr=(-0.10, 0.48, -0.66, 0, 60, 0), kl=(0, -1, -0.6), kr=(0, -1, -0.6), lw=0, lhp=(0.16, -0.36, -0.66), lhr=(0, -90, 0), el=(1, 0.4, 0), rw=0, rhp=(-0.16, -0.36, -0.66), rhr=(0, -90, 0), er=(-1, 0.4, 0), gc=1, gun=(-0.05, 0.24, 1.20), gunr=(0, 80, 90))


# From the hip, for the cannon; and with it held up under the arm to clear something low.
AIM_HIP = P(AIM, pel=(0.0, 0.04, 0.875), pelr=(2, 0, -34), spine=(6, -2, 2), head=(7, -4, 0), fl=(0.18, -0.29, 0, 4, 0, 1), fr=(-0.16, 0.20, 0, -50, 0, 1), gun=(-0.215, -0.15, 1.045), gunr=(1, 2, 0), el=(0.8, 0.1, -1), er=(-0.7, 1, -0.2), cl=(12, 0), cr=(-4, 0))
AIM_HIP_LOW = P(AIM_HIP, pel=(0.02, 0.0, 0.735), pelr=(10, 0, -30), spine=(6, -2, 0), head=(6, -4, 0), fl=(0.18, -0.30, 0, 6, 0, 1), fr=(-0.18, 0.25, 0, -44, 26, 1), kl=(0.35, -1, 0), kr=(-0.6, -1, 0), gun=(-0.215, -0.24, 1.105))
# Braced to keep firing: wide, low and leaning into it.
BRACE = P(AIM, pel=(0.0, -0.03, 0.80), pelr=(12, 0, -32), spine=(9, -2, -4), head=(8, -13, -2), fl=(0.19, -0.42, 0, 4, 0, 1), fr=(-0.17, 0.32, 0, -54, 8, 1), kl=(0.3, -1, 0), kr=(-0.7, -1, 0), gun=(-0.105, -0.41, 1.29))
BRACE_HIP = P(AIM_HIP, pel=(0.0, -0.02, 0.785), pelr=(9, 0, -34), spine=(10, -2, 2), fl=(0.21, -0.42, 0, 4, 0, 1), fr=(-0.19, 0.32, 0, -54, 8, 1), kl=(0.3, -1, 0), kr=(-0.7, -1, 0), gun=(-0.215, -0.25, 0.965))
# Both hands on a pistol, arms out.
PISTOL = P(AIM, pel=(0.0, 0.02, 0.895), pelr=(5, 0, -12), spine=(7, 0, 4), head=(9, -2, 0), fl=(0.15, -0.22, 0, 2, 0, 1), fr=(-0.15, 0.14, 0, -30, 0, 1), kr=(-0.45, -1, 0), gun=(-0.035, -0.50, 1.455), gunr=(0, 0, 0), pg=1, el=(0.75, 0.0, -1), er=(-0.75, 0.0, -1), cl=(12, 2), cr=(12, 2))
PISTOL_LOW = P(PISTOL, pel=(0.02, -0.02, 0.655), pelr=(16, 0, -14), spine=(8, 0, 2), head=(6, -2, 0), fl=(0.17, -0.30, 0, 6, 0, 1), fr=(-0.17, 0.24, 0, -36, 34, 1), kl=(0.35, -1, 0), kr=(-0.5, -1, 0), gun=(-0.035, -0.56, 1.185))
# Drawing it: the long gun over the right shoulder, then down to the hip.
SLING = P(STAND, spine=(2, 0, -14), head=(4, 0, 4), gun=(-0.21, 0.02, 1.50), gunr=(20, 96, 0), er=(-1, -0.1, 0.1), lw=0, lhp=(0.10, -0.30, 1.24), lhr=(-40, 20, 0), cr=(-6, 10))
HIP = P(STAND, spine=(5, -4, -2), head=(6, 0, 0), rw=0, rhp=(-0.275, -0.02, 0.915), rhr=(0, -66, 0), er=(-0.6, 1, 0), lw=0, lhp=(0.08, -0.34, 1.26), lhr=(-40, 14, 0), gun=(-0.27, -0.06, 0.84), gunr=(0, -80, 0))
OUT = P(HIP, rw=1, gc=1, gun=(-0.10, -0.32, 1.26), gunr=(8, 8, 0), lhp=(0.09, -0.36, 1.27), lhr=(-40, 6, 0))
GUN_UP = P(STAND, lw=1, pg=1, gc=0, gun=(-0.035, -0.50, 1.455), gunr=(0, 0, 0), el=(0.75, 0, -1), er=(-0.75, 0, -1), cl=(12, 2), cr=(12, 2), spine=(5, 0, 4))
# Reloading: the gun up and tipped to show its belly, the left hand down to the belt and back.
R_UP = P(STAND, spine=(6, 0, -2), head=(16, 0, 10), gun=(-0.14, -0.295, 1.22), gunr=(24, 32, -30), lat=(0.01, 0.17, -0.075))
R_OUT = P(R_UP, gun=(-0.14, -0.30, 1.235), gunr=(26, 36, -34), lat=(0.06, 0.15, -0.24))
R_BELT = P(R_UP, spine=(8, 3, -4), lw=0, lhp=(0.255, -0.09, 1.04), lhr=(-14, -62, -10), el=(1, 0.7, -0.2), head=(22, 0, 14))
R_IN = P(R_UP, lat=(0.0, 0.18, -0.055), gun=(-0.14, -0.29, 1.245), gunr=(24, 36, -26), spine=(3, 0, -4))
S_UP = P(R_UP, gunr=(30, 12, -58), lat=(0.03, 0.17, -0.085))
S_IN = P(S_UP, lat=(0.0, 0.13, -0.015), gun=(-0.14, -0.29, 1.235))
D_UP = P(STAND, spine=(9, 2, 2), head=(18, 0, 10), gun=(-0.19, -0.27, 1.10), gunr=(22, 6, -12))
D_ON = P(D_UP, lw=0, lhp=(0.080, -0.235, 1.07), lhr=(-14, 0, 14), el=(1, 0.4, -0.2))
D_OUT = P(D_ON, lhp=(0.33, -0.27, 1.02), lhr=(-4, -16, 10), spine=(9, 6, 8))
D_BELT = P(D_ON, lhp=(0.29, -0.04, 0.98), lhr=(0, -50, 0), spine=(9, 6, 8), el=(1, 0.8, 0))
# Signals and starts.
SIG_UP = P(CARRY, lw=0, lhp=(0.36, -0.16, 1.70), lhr=(10, 84, 0), el=(1, -0.2, -0.5), head=(-2, 0, 8), spine=(1, -2, 4), cl=(4, 16))
SIG_GO = P(CARRY, lw=0, lhp=(0.24, -0.53, 1.50), lhr=(-6, 6, 0), el=(1, 0, -0.6), spine=(8, 0, -10), head=(4, 0, 0), cl=(16, 6))
START = P(STAND, spine=(-9, 0, 2), head=(-12, 0, 0), gun=(-0.13, -0.30, 1.31), gunr=(14, 10, 0), cl=(4, 14), cr=(4, 14))
READY = P(STAND, spine=(8, 0, -4), head=(8, 0, 0), gun=(-0.115, -0.33, 1.335), gunr=(6, 0, 0), cl=(8, 6), cr=(6, 8))
# Treating someone: standing, with the left hand out to them (the game brings it to the very place); themselves; and kneeling over them.
H_BELT = P(CARRY, lw=0, lhp=(0.255, -0.09, 1.04), lhr=(-10, -62, -10), el=(1, 0.7, -0.2), spine=(6, 2, 2), head=(16, 0, 14))
H_OUT = P(CARRY, lw=0, lhp=(0.10, -0.50, 1.32), lhr=(-10, 4, -30), el=(1, 0.1, -0.7), spine=(12, 0, -14), head=(12, 0, 0), cl=(16, 2))
H_SELF = P(CARRY, lw=0, lhp=(0.045, -0.31, 1.24), lhr=(-84, 4, 0), el=(1, -0.2, -0.3), spine=(9, 0, -8), head=(24, 0, -14), cl=(14, 4))
GROUND = dict(gc=0, gun=(-0.42, -0.16, 0.060), gunr=(12, 0, -84))
OVER = P(KNEEL, pel=(0.0, 0.0, 0.40), pelr=(26, 0, -4), spine=(30, 0, -2), head=(36, 0, 0), fl=(0.17, -0.34, 0, 8, 0, 1), fr=(-0.13, 0.24, 0, -4, 62, 1), kl=(0.45, -1, 0.3), kr=(-0.25, -1, -0.4), el=(0.9, 0.1, -0.2), er=(-0.9, 0.1, -0.2), cl=(12, 0), cr=(12, 0))
K_DOWN = P(OVER, **GROUND, lw=0, lhp=(0.24, -0.22, 0.52), lhr=(-10, -40, 0))
K_WORK = P(K_DOWN, rw=0, lhp=(0.085, -0.44, 0.44), lhr=(-16, -38, -50), rhp=(-0.13, -0.43, 0.42), rhr=(18, -34, 60))
K_PRESS = P(K_WORK, pel=(0.0, -0.03, 0.40), spine=(36, 0, -4), lhp=(0.075, -0.47, 0.375), rhp=(-0.12, -0.46, 0.375))
# Setting the charge: down on a knee, both hands to its sides, then a finger to its switch.
C_HOLD = P(OVER, **GROUND, pel=(0.0, 0.0, 0.42), pelr=(12, 0, -4), spine=(14, 0, -2), head=(16, 0, 0), lw=0, rw=0, lhp=(0.135, -0.30, 0.66), lhr=(-4, 4, 0), rhp=(-0.135, -0.30, 0.66), rhr=(4, 4, 0))
C_DOWN = P(C_HOLD, rw=1, lhp=(0.20, -0.16, 0.62), lhr=(0, -30, 0))
C_SET = P(C_HOLD, pel=(0.0, -0.05, 0.42), spine=(24, 0, -2), head=(18, 0, 0), lhp=(0.135, -0.475, 0.60), rhp=(-0.135, -0.475, 0.60))
C_TAP = P(C_SET, rhp=(-0.055, -0.43, 0.66), rhr=(10, -14, 40), spine=(24, 0, 3), head=(24, 0, 0))
# Someone over the left shoulder: that arm round their legs, the gun low in the right hand.
LOAD = P(STAND, pel=(-0.015, 0.02, 0.905), pelr=(7, -3, -8), spine=(9, -6, -2), head=(6, 4, -4), fl=(0.17, -0.18, 0, 8, 0, 1), fr=(-0.17, 0.05, 0, -26, 0, 1), gun=(-0.275, -0.13, 0.995), gunr=(12, -24, 0), er=(-0.7, 1, 0), lw=0, lhp=(0.265, -0.355, 1.21), lhr=(-78, 6, 0), el=(1, -0.2, -0.7), cl=(6, 8))
LOAD_LOW = P(LOAD, pel=(-0.01, 0.02, 0.455), pelr=(8, -2, -4), spine=(10, -5, -2), head=(8, 4, -6), fl=(0.14, 0.32, 0, 4, 62, 1), fr=(-0.17, -0.34, 0, -8, 0, 1), kl=(0.25, -1, -0.5), kr=(-0.35, -1, 0.3), gun=(-0.285, -0.17, 1.06), gunr=(16, -6, 0), lhp=(0.265, -0.365, 0.76))
L_REACH = P(LOAD_LOW, pel=(0.0, -0.02, 0.44), pelr=(26, 0, 0), spine=(34, 0, 6), head=(30, 0, 0), gc=0, gun=(-0.36, -0.36, 0.42), gunr=(16, -14, 0), lhp=(0.22, -0.52, 0.36), lhr=(-30, -34, 0), el=(1, 0.1, -0.1), kr=(-0.6, -1, 0.3))
L_HEAVE = P(LOAD_LOW, pel=(0.0, 0.0, 0.50), pelr=(20, -4, 0), spine=(20, -8, 4), head=(12, 6, 0), gc=0, gun=(-0.36, -0.30, 0.62), gunr=(14, -12, 0), lhp=(0.27, -0.40, 0.72))
L_UP = P(LOAD, pel=(0.0, -0.02, 0.72), pelr=(20, -4, -4), spine=(14, -8, 0), gc=0, gun=(-0.32, -0.22, 0.80), lhp=(0.27, -0.42, 0.98))
CARRIED_LOW = P(CARRIED, fl=(0.10, 0.72, -0.70, 0, 40, 0), fr=(-0.10, 0.66, -0.74, 0, 40, 0), lhp=(0.18, -0.42, -0.60), rhp=(-0.16, -0.40, -0.62), lhr=(0, -60, 0), rhr=(0, -60, 0))


def up(p, **k):
    """The same for someone crouching, whose chest leans well forward: the gun higher and muzzle up, or it points at the ground."""
    return P(p, gun=(p["gun"][0], p["gun"][1] - 0.02, p["gun"][2] + 0.07), gunr=(p["gunr"][0], p["gunr"][1] + 36, p["gunr"][2]), spine=(p["spine"][0] - 9, p["spine"][1], p["spine"][2]), **k)


def lugging(t):
    """Running with someone over the shoulder: shorter, lower steps with more weight in them."""
    r = run(t, 0.42, LUG_STRIDE, -0.36, 0.20, 74)
    bob, w = math.cos(2 * TAU * (t - 0.21)), math.cos(TAU * (t - 0.02))
    k = {n: LOAD[n] for n in ("gun", "gunr", "gc", "er", "lw", "lhr", "el", "cl", "cr")}
    z = 0.835 - 0.040 * bob
    return P(r, **k, pel=(0.035 * math.cos(TAU * (t - 0.21)), 0.0, z), pelr=(13, 5.0 * math.cos(TAU * (t - 0.21)) - 2, -7 * w), spine=(12, -5 * math.cos(TAU * (t - 0.21)) - 5, 8 * w), head=(8, 2, 1.5 * w), lhp=(0.265, -0.42, z + 0.30))


def moment(keys, marks=None, off=None, over=True):
    """A single action. `over`: only the arms, with the back and head moved from where they are, on top of any stance.
    marks = when things happen in it; off = (from, to) while the left hand is away from the gun."""
    f, T = keyed(keys)
    return (T, f, False, dict(over=over, marks=marks or {}, off=off or (0, T)))


def make(arm, hands, gun_meta):
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    bpy.context.scene.render.fps = FPS
    # Legs are shorter on the woman: lower the hips in proportion, and everything held with them.
    sv = Solver(arm, hands, gun_meta["rifle"]["fore"])
    ref = 0.957
    k = sv.rig.head("pelvis").z / ref
    dz = sv.rig.head("upperarm_l").z - 1.444

    def fit(p):
        q = dict(p)
        q["pel"] = (*p["pel"][:2], p["pel"][2] * k)
        q["gun"] = (*p["gun"][:2], p["gun"][2] + dz * min(1, max(0, p["gun"][2])))
        q["lhp"] = (*p["lhp"][:2], p["lhp"][2] * k) if p["lhp"][2] > 0.6 else p["lhp"]
        return q
    recoil = P(AIM, gun=(AIM["gun"][0], AIM["gun"][1] + 0.034, AIM["gun"][2] + 0.008), gunr=(0.4, 2.6, 0), spine=(2, -2, -8), head=(6, -13, -2), cr=(-6, 7))
    jolt = P(STAND, spine=(-12, 5, -16), head=(-12, 6, -8), cl=(-8, 10), cr=(-10, 8))
    thr, thr_t = keyed([(0, STAND), (0.16, T_OFF), (0.46, T_BACK), (0.60, T_GO), (0.78, T_THRU), (1.15, STAND)])
    fb, fb_t = keyed([(0, STAND), (0.16, F_HIT), (0.52, F_SIT), (0.80, WOUNDED), (0.95, WOUNDED)])
    ff, ff_t = keyed([(0, STAND), (0.14, F_HIT), (0.50, F_KNEES), (0.86, DEAD), (1.0, DEAD)])
    rc, rc_t = keyed([(0, AIM), (0.05, recoil), (0.22, AIM)])
    ht, ht_t = keyed([(0, STAND), (0.08, jolt), (0.42, STAND)])

    def groan(t):
        q = breathe(WOUNDED, t, 2.0, 0.3)
        q["kl"] = (0.15 + 0.12 * math.sin(TAU * t), *WOUNDED["kl"][1:])
        q["head"] = (WOUNDED["head"][0] - 4 * math.sin(TAU * t), WOUNDED["head"][1], WOUNDED["head"][2] + 7 * math.sin(TAU * t))
        return q
    clips = {"idle": (3.6, lambda t: breathe(STAND, t, 1, 1, 12), True), "run": (RUN_T, run, True), "aim": (2.6, lambda t: breathe(AIM, t, 0.7, 0.4), True), "aim_low": (2.6, lambda t: breathe(AIM_LOW, t, 0.7, 0.4), True)}
    for n, s in (("l", 1), ("r", -1)):
        low, curl, wall, tight = against(KNEEL, s, 0.30, 6), against(CURLED, s, 0.30, 5), against(WALL, s, 0.36, 5), against(WALL_IN, s, 0.36, 4)
        if s < 0:        # looking along it the other way
            low["head"], wall["head"] = (low["head"][0], low["head"][1], low["head"][2] - 16), (wall["head"][0], wall["head"][1], wall["head"][2] - 28)
        clips[f"low_{n}"] = (3.4, lambda t, p=low: breathe(p, t, 1, 0.4, 9), True)
        clips[f"curl_{n}"] = (2.4, lambda t, p=curl: breathe(p, t, 1.5, 0.3, 2), True)
        clips[f"high_{n}"] = (3.4, lambda t, p=wall: breathe(p, t, 1, 0.4, 9), True)
        clips[f"tight_{n}"] = (2.4, lambda t, p=tight: breathe(p, t, 1.5, 0.3, 2), True)
    clips.update(throw=(thr_t, thr, False), recoil=(rc_t, rc, False), hit=(ht_t, ht, False), fall_back=(fb_t, fb, False), fall_front=(ff_t, ff, False), wounded=(2.8, groan, True), dead=(0.1, lambda t: DEAD, True), carried=(0.1, lambda t: CARRIED, True))
    still = lambda p, k=0.7: (2.6, lambda t: breathe(p, t, k, 0.4), True)
    clips.update(aim_hip=still(AIM_HIP), aim_hip_low=still(AIM_HIP_LOW), brace=still(BRACE), brace_hip=still(BRACE_HIP), pistol=still(PISTOL), pistol_low=still(PISTOL_LOW),
                 carry=(3.0, lambda t: breathe(LOAD, t, 1.6, 0.6), True), carry_low=(3.0, lambda t: breathe(LOAD_LOW, t, 1.6, 0.4), True), carry_run=(LUG_T, lugging, True), carried_low=(0.1, lambda t: CARRIED_LOW, True))
    hip_kick = P(AIM_HIP, gun=(-0.215, -0.105, 1.052), gunr=(1.6, 3.4, 0), spine=(3, -2, -2), head=(6, -4, 0))
    pop = P(PISTOL, gun=(-0.035, -0.465, 1.480), gunr=(0, 11, 0), spine=(5, 0, 4))
    eased = P(STAND, spine=(-5, 0, -8), head=(-9, 0, 2), cl=(4, 9), cr=(0, 9))
    clips.update(
        recoil_hip=moment([(0, AIM_HIP), (0.04, hip_kick), (0.15, AIM_HIP)], over=False), recoil_pistol=moment([(0, PISTOL), (0.04, pop), (0.20, PISTOL)], over=False),
        relief=moment([(0, STAND), (0.12, P(STAND, spine=(7, 0, -6), head=(9, 0, 0))), (0.40, eased), (0.75, STAND)], over=False),
        reload=moment([(0, STAND), (0.16, R_UP), (0.28, R_OUT), (0.50, R_BELT), (0.58, R_BELT), (0.80, P(R_UP, lat=(0.03, 0.17, -0.16))), (0.88, R_IN), (0.94, R_UP), (1.10, STAND)], dict(drop=0.28, take=0.54, give=0.87), (0.02, 0.94)),
        reload_shell=moment([(0, STAND), (0.18, R_BELT), (0.24, R_BELT), (0.42, S_UP), (0.48, S_IN), (0.66, R_BELT), (0.70, R_BELT), (0.88, S_UP), (0.94, S_IN), (1.12, STAND)], dict(take=0.21, give=0.48, take2=0.68, give2=0.94), (0.02, 0.98)),
        reload_low=moment([(0, STAND), (0.16, up(R_UP)), (0.28, up(R_OUT)), (0.50, up(R_BELT)), (0.58, up(R_BELT)), (0.80, up(R_UP, lat=(0.03, 0.17, -0.16))), (0.88, up(R_IN)), (0.94, up(R_UP)), (1.10, STAND)], dict(drop=0.28, take=0.54, give=0.87), (0.02, 0.94)),
        reload_shell_low=moment([(0, STAND), (0.18, up(R_BELT)), (0.24, up(R_BELT)), (0.42, up(S_UP)), (0.48, up(S_IN)), (0.66, up(R_BELT)), (0.70, up(R_BELT)), (0.88, up(S_UP)), (0.94, up(S_IN)), (1.12, STAND)], dict(take=0.21, give=0.48, take2=0.68, give2=0.94), (0.02, 0.98)),
        reload_drum=moment([(0, STAND), (0.16, D_ON), (0.32, D_OUT), (0.52, D_BELT), (0.58, D_BELT), (0.84, P(D_ON, lhp=(0.14, -0.235, 1.07))), (0.91, D_ON), (1.0, P(D_ON, gun=(-0.19, -0.26, 1.12))), (1.18, STAND)], dict(pull=0.18, drop=0.34, take=0.56, give=0.91), (0.02, 1.0)),
        draw=moment([(0, STAND), (0.20, SLING), (0.36, HIP), (0.41, HIP), (0.52, OUT), (0.66, GUN_UP)], dict(stow=0.20, grab=0.39), (0.0, 0.66)),
        signal=moment([(0, STAND), (0.27, SIG_UP), (0.38, SIG_UP), (0.54, SIG_GO), (0.64, SIG_GO), (0.90, STAND)], off=(0.02, 0.76)),
        alert=moment([(0, STAND), (0.12, START), (0.22, START), (0.38, READY), (0.62, READY), (0.90, STAND)], off=(0.0, 0.0)),
        heal=moment([(0, STAND), (0.20, H_BELT), (0.25, H_BELT), (0.48, H_OUT), (0.80, H_OUT), (1.05, STAND)], dict(take=0.22, press=0.50, done=0.80, give=0.92), (0.02, 0.95)),
        heal_self=moment([(0, STAND), (0.20, H_BELT), (0.25, H_BELT), (0.46, H_SELF), (0.76, H_SELF), (1.00, STAND)], dict(take=0.22, press=0.48, done=0.76, give=0.88), (0.02, 0.90)),
        treat=moment([(0, STAND), (0.30, K_DOWN), (0.46, K_WORK), (0.56, K_PRESS), (0.70, K_WORK), (0.80, K_PRESS), (0.98, K_WORK), (1.14, K_DOWN), (1.50, STAND)], dict(take=0.36, press=0.56, done=0.98, give=1.02), over=False),
        plant=moment([(0, STAND), (0.30, C_DOWN), (0.44, C_HOLD), (0.64, C_SET), (0.72, C_SET), (0.86, C_TAP), (0.98, C_TAP), (1.14, C_DOWN), (1.50, STAND)], dict(take=0.40, set=0.66, live=0.90), over=False),
        lift=moment([(0, STAND), (0.32, L_REACH), (0.44, L_REACH), (0.66, L_HEAVE), (0.80, LOAD_LOW), (1.02, L_UP), (1.26, LOAD)], dict(grab=0.42, up=0.80), over=False))
    meta = {}
    arm.animation_data_create()
    for name, (T, fn, loop, *more) in clips.items():
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data.action = act
        # Slow ones are stored three times too fast, for a third of the keys; `rate` says how to play them.
        rate = 3 if loop and T > 1 else 1
        n, worst = max(1, int(round(T * FPS / rate))), 0
        sv.last = {}
        for f in range(n + 1):
            sv.key(fit(fn((f % n) / n if loop else f / n)), f)
            worst = max(worst, sv.miss)
        meta[name] = dict(duration=T, loop=loop, rate=1 / rate)
        if more:
            meta[name].update(more[0])
        if name in ("run", "carry_run"):
            meta[name]["speed"] = RUN_STRIDE / RUN_T if name == "run" else LUG_STRIDE / LUG_T
        low = min((sv.H[x].z, x) for x in sv.H if x != "Root")
        print(f"[ clip s] {name:11s} hands off the gun by {worst * 100:.1f} cm, lowest {low[1]} {low[0]:.3f}, head {sv.H['head'].z:.2f}")
    arm.animation_data.action = None
    return meta
