"""Procedural animation clips for the 23-bone MPFB game_engine rig (fingers removed).

All clips are in place (no root motion) and loop seamlessly (first frame == last frame):
  idle  4.0 s  weight shift between the legs, breathing, slow look around (feet planted by IK)
  walk  1.0 s  1.25 m/s: heel strike / foot roll / toe off with planted feet (treadmill IK), pelvis bob,
               sway, rotation and list, counter-rotating thorax, stabilised head, arm swing
  talk  3.0 s  standing conversation gestures (right hand), nods
  lie   4.0 s  supine on a bed (back surface at y = 0 of the model, head towards -Z in glTF / +Y Blender),
               slow breathing; the head rests ~8 cm higher (pillow)
Axes (Blender): character faces -Y, +X is the character's left, Z up.
"""
import math

import bpy
import numpy as np
from mathutils import Quaternion, Vector

from rigpose import RigData, align, qaxis, two_bone_ik

FPS = 30
WALK_T = 1.0          # s per cycle (two steps)
WALK_STRIDE = 1.25    # m per cycle -> 1.25 m/s
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def rx(d):
    return qaxis(X, d)


def ry(d):
    return qaxis(Y, d)


def rz(d):
    return qaxis(Z, d)


def smooth(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def hermite(p0, p1, m0, m1, s):
    s2, s3 = s * s, s * s * s
    return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * m1


def softmin(vals, k=0.004):
    m = min(vals)
    return m - k * math.log(sum(math.exp(-(v - m) / k) for v in vals))


class Body:
    """Rest-pose measurements of the character needed by the clips."""

    def __init__(self, rig, verts):
        self.rig = rig
        self.v = verts
        self.leg = {}
        for side, s in (("l", 1), ("r", -1)):
            hip, knee, ankle = rig.head(f"thigh_{side}"), rig.head(f"calf_{side}"), rig.head(f"foot_{side}")
            ball, toe = rig.head(f"ball_{side}"), rig.tail(f"ball_{side}")
            near = verts[(np.abs(verts[:, 0] - ankle.x) < 0.07) & (verts[:, 2] < 0.05)]
            heel = Vector((ankle.x, float(near[:, 1].max()) - 0.01, 0.0))
            tip = Vector((toe.x, float(near[:, 1].min()), 0.012))
            self.leg[side] = dict(s=s, hip=hip, knee=knee, ankle=ankle, ball=Vector((ball.x, ball.y, 0.0)),
                                  heel=heel, tip=tip, l1=(knee - hip).length, l2=(ankle - knee).length)


# --------------------------------------------------------------------------- building blocks
def leg_ik(rig, rrel, Rw_pel, Hpos, side, A, Rw_foot, toe_rel, knee_hint):
    """Set thigh/calf/foot/ball Rrel so that the ankle reaches A with foot orientation Rw_foot."""
    hip = Hpos[f"thigh_{side}"]
    l1 = rig.length(f"thigh_{side}", f"calf_{side}")
    l2 = rig.length(f"calf_{side}", f"foot_{side}")
    K, A2, v = two_bone_ik(hip, A, l1, l2, knee_hint, soft=0.999)
    t0 = (rig.head(f"calf_{side}") - rig.head(f"thigh_{side}")).normalized()
    c0 = (rig.head(f"foot_{side}") - rig.head(f"calf_{side}")).normalized()
    t1 = (K - hip).normalized()
    c1 = (A2 - K).normalized()
    fwd0 = Vector((0, -1, 0))
    Rw_thigh = align(t0, fwd0, t1, v)
    Rw_calf = align(c0, fwd0, c1, v)
    rrel[f"thigh_{side}"] = Rw_pel.inverted() @ Rw_thigh
    rrel[f"calf_{side}"] = Rw_thigh.inverted() @ Rw_calf
    rrel[f"foot_{side}"] = Rw_calf.inverted() @ Rw_foot
    rrel[f"ball_{side}"] = toe_rel


def arm_pose(rig, rrel, side, swing, abd, flex, inward=0.3, twist=0.0, hand_flex=8.0, at_side=False):
    """Arm relative to the (unrotated) shoulder: swing>0 forward, abd outwards from vertical, flex = elbow.
    at_side: the palm faces the thigh, thumb forward; the turn is half in the forearm and half at the wrist."""
    s = 1 if side == "l" else -1
    u0 = rig.dir(f"upperarm_{side}")
    l0 = rig.dir(f"lowerarm_{side}")
    n0 = u0.cross(l0).normalized()
    a, b = math.radians(abd), math.radians(swing)
    u1 = rx(-swing) @ Vector((s * math.sin(a), 0, -math.cos(a)))
    h = Vector((-s * inward, -1, 0)).normalized()
    w = (h - u1 * u1.dot(h)).normalized()
    f = math.radians(flex)
    l1 = u1 * math.cos(f) + w * math.sin(f)
    n1 = u1.cross(w).normalized()
    if twist:
        n1 = qaxis(u1, s * twist) @ n1
    Rw_u = align(u0, n0, u1, n1)
    Rw_l, half = align(l0, n0, l1, n1), Quaternion()
    if at_side:
        # In the bind pose the palm faces down and in, across the forearm.
        level = lambda v, d: (v - d * v.dot(d)).normalized()
        palm, want = Rw_l @ level(Vector((-s, 0, -1)), l0), level(Vector((-s, 0.25, 0)), l1)
        half = qaxis(l0, math.degrees(math.atan2(l1.dot(palm.cross(want)), palm.dot(want))) / 2)
        Rw_l = Rw_l @ half
    rrel[f"upperarm_{side}"] = Rw_u
    rrel[f"lowerarm_{side}"] = Rw_u.inverted() @ Rw_l
    rrel[f"hand_{side}"] = half @ (qaxis(n0, -hand_flex) if hand_flex else Quaternion())


def foot_flat(body, side, pos_xy, yaw):
    L = body.leg[side]
    R = rz(yaw)
    P = Vector((pos_xy[0], pos_xy[1], 0.0))
    ref = Vector((L["ankle"].x, L["ankle"].y, 0.0))
    A = P + R @ (L["ankle"] - ref)
    return A, R


def solve_pelvis_z(rig, rrel, off, feet, reach=0.985):
    """Highest pelvis offset (<= off.z) that keeps both ankles reachable (soft)."""
    cands = [off.z]
    _, H = rig.solve(rrel, Vector((off.x, off.y, 0.0)))
    for side, A in feet.items():
        hip = H[f"thigh_{side}"]
        R = (rig.length(f"thigh_{side}", f"calf_{side}") + rig.length(f"calf_{side}", f"foot_{side}")) * reach
        dxy2 = (hip.x - A.x) ** 2 + (hip.y - A.y) ** 2
        cands.append(A.z + math.sqrt(max(1e-6, R * R - dxy2)) - hip.z)
    return softmin(cands)


# --------------------------------------------------------------------------- walk
def walk_foot(body, side, phi):
    """Treadmill foot: -> ankle position, foot world rotation, toe relative rotation."""
    L = body.leg[side]
    s = L["s"]
    beta, h1, h2 = 0.62, 0.10, 0.40
    p_hs, p_to = 16.0, 34.0
    S = WALK_STRIDE
    lead = 0.27
    hip_y = L["hip"].y
    x_shift = s * 0.092 - L["ankle"].x
    yaw = s * 5.0
    y0 = hip_y - lead - L["heel"].y

    def stance(ph):
        d = Vector((x_shift, y0 + S * ph, 0.0))
        if ph < h1:
            p = p_hs * (1 - smooth(0, 1, ph / h1))
            piv = L["heel"]
        elif ph < h2:
            p, piv = 0.0, L["heel"]
        else:
            u = (ph - h2) / (beta - h2)
            p = -p_to * (u ** 1.6)
            piv = L["ball"]
        R = rz(yaw) @ rx(-p)
        P = piv + d
        A = P + R @ (L["ankle"] - piv)
        # toes stay flat on the ground while the heel is up
        toe = R.inverted() @ rz(yaw) if p < 0 else Quaternion()
        return A, R, toe, p

    if phi < beta:
        A, R, toe, _ = stance(phi)
        return A, R, toe
    s_ = (phi - beta) / (1 - beta)
    A0, _, toe0, p0 = stance(beta)
    A1, _, _, p1 = stance(0.0)
    m = S * (1 - beta) * 0.55
    y = hermite(A0.y, A1.y, m, m, s_)
    p = p0 + (p1 - p0) * smooth(0.0, 0.92, s_)
    R = rz(yaw) @ rx(-p)
    z = A0.z + (A1.z - A0.z) * s_ + 0.075 * math.sin(math.pi * s_) ** 1.3 * (1.15 - 0.3 * s_)
    A = Vector((A0.x, y, z))
    # toe / heel clearance
    tip = A + R @ (L["tip"] - L["ankle"])
    heel = A + R @ (L["heel"] - L["ankle"])
    need = 0.018 * math.sin(math.pi * min(1.0, s_ * 1.15))
    low = min(tip.z, heel.z)
    if low < need:
        A.z += need - low
    toe = toe0.slerp(Quaternion(), smooth(0.0, 0.35, s_))
    return A, R, toe


def pose_walk(body, t):
    rig = body.rig
    rrel = {}
    c, s2 = math.cos, math.sin
    tau = 2 * math.pi
    yaw_p = -5.0 * c(tau * t)
    roll = -3.2 * s2(tau * (t + 0.10))
    tilt = 4.0 + 0.8 * c(2 * tau * t)
    Rw_pel = rz(yaw_p) @ ry(roll) @ rx(tilt)
    rrel["pelvis"] = Rw_pel
    off = Vector((0.016 * s2(tau * t), 0.0, -0.030 - 0.011 * c(2 * tau * t)))
    feet = {}
    footdata = {}
    for side, ph in (("l", t), ("r", (t + 0.5) % 1.0)):
        A, R, toe = walk_foot(body, side, ph)
        feet[side] = A
        footdata[side] = (A, R, toe)
    off.z = solve_pelvis_z(rig, rrel, off, feet)
    # spine: counter-rotate the thorax, level the shoulders, slight forward lean
    for n, k in (("spine_01", 0.30), ("spine_02", 0.35), ("spine_03", 0.35)):
        rrel[n] = rz(-2.0 * yaw_p * k) @ ry(-roll * 0.9 * k) @ rx(-1.5 * k)
    rrel["neck_01"] = rz(yaw_p * 0.5) @ rx(-tilt * 0.3)
    rrel["head"] = rz(yaw_p * 0.5) @ rx(-0.6 * c(2 * tau * t))
    Rw, H = rig.solve(rrel, off)
    for side in ("l", "r"):
        A, R, toe = footdata[side]
        knee_hint = rz(yaw_p * 0.5 + (5 if side == "l" else -5)) @ Vector((0, -1, 0))
        leg_ik(rig, rrel, Rw["pelvis"], H, side, A, R, toe, knee_hint)
    # arms swing opposite to the legs, more elbow flexion on the forward swing
    for side, sg in (("l", 1), ("r", -1)):
        a = -17.0 * sg * c(tau * (t - 0.04))
        arm_pose(rig, rrel, side, a, 8.0, 20 + 12 * (a / 17.0), inward=0.35)
    for side, sg in (("l", 1), ("r", -1)):
        rrel[f"clavicle_{side}"] = rz(sg * 2.0 * c(tau * (t - 0.04))) @ ry(sg * 7.0)
    return rrel, off


# --------------------------------------------------------------------------- standing base (idle/talk)
def stand(body, t, shift, look_yaw, look_pitch, breath, arms=True):
    rig = body.rig
    rrel = {}
    tau = 2 * math.pi
    roll = -3.6 * shift
    Rw_pel = rz(1.5 * shift) @ ry(roll) @ rx(3.0)
    rrel["pelvis"] = Rw_pel
    off = Vector((0.024 * shift, 0.004, -0.014 - 0.006 * abs(shift)))
    feet = {}
    fd = {}
    for side, s in (("l", 1), ("r", -1)):
        L = body.leg[side]
        A, R = foot_flat(body, side, (s * 0.115, L["ankle"].y + 0.005), s * 9.0)
        feet[side] = A
        fd[side] = (A, R)
    off.z = solve_pelvis_z(rig, rrel, off, feet, reach=0.99)
    for n, k in (("spine_01", 0.4), ("spine_02", 0.3), ("spine_03", 0.3)):
        rrel[n] = ry(-roll * 0.8 * k) @ rx(-0.5 - (1.4 * breath if n != "spine_01" else 0.0))
    rrel["neck_01"] = rz(look_yaw * 0.4) @ rx(-2.0 + look_pitch * 0.4)
    rrel["head"] = rz(look_yaw * 0.6) @ rx(look_pitch * 0.6) @ ry(roll * 0.3)
    for side, sg in (("l", 1), ("r", -1)):
        rrel[f"clavicle_{side}"] = ry(-sg * 1.6 * breath) @ ry(sg * 4.0)
    Rw, H = rig.solve(rrel, off)
    for side, sg in (("l", 1), ("r", -1)):
        A, R = fd[side]
        leg_ik(rig, rrel, Rw["pelvis"], H, side, A, R, Quaternion(), rz(sg * 9.0) @ Vector((0, -1, 0)))
    if arms:
        for side, sg in (("l", 1), ("r", -1)):
            # Hanging at the sides: upper arm back and clear of the body, forearm forward and in again, hand beside the thigh.
            arm_pose(rig, rrel, side, (-12.0 if sg > 0 else -14.0) + 1.2 * math.sin(tau * t + sg), (17.0 if sg > 0 else 20.0) + 0.8 * breath, (27 if sg > 0 else 33) + 2 * breath,
                     inward=0.8, hand_flex=3.0, at_side=True)
    return rrel, off


def pose_idle(body, t):
    tau = 2 * math.pi
    shift = math.sin(tau * t)
    shift = math.copysign(abs(shift) ** 0.7, shift)          # linger on each leg
    breath = 0.5 - 0.5 * math.cos(tau * t * 1)
    look = 9.0 * math.sin(tau * t - 1.0) + 3.0 * math.sin(2 * tau * t)
    pitch = 1.5 * math.sin(2 * tau * t + 0.5)
    # Weight mostly on one leg: nobody stands quite even.
    return stand(body, t, 0.35 + 0.65 * shift, look, pitch, breath)


def pose_talk(body, t):
    tau = 2 * math.pi
    shift = 0.35 * math.sin(tau * t)
    breath = 0.5 - 0.5 * math.cos(tau * t * 1)
    look = 5.0 * math.sin(tau * t)
    nod = 3.5 * math.sin(3 * tau * t) * (0.6 + 0.4 * math.sin(tau * t))
    rrel, off = stand(body, t, shift, look, nod, breath, arms=False)
    g = math.sin(2 * tau * t)
    rig = body.rig
    arm_pose(rig, rrel, "r", 20 + 9 * g, 14.0, 78 + 16 * math.sin(2 * tau * t + 0.9), inward=0.55, twist=-25 + 15 * g,
             hand_flex=-10 + 12 * math.sin(2 * tau * t + 1.6))
    arm_pose(rig, rrel, "l", 8 + 3 * math.sin(tau * t), 9.0, 26 + 8 * math.sin(3 * tau * t), inward=0.25, at_side=True)
    rrel["spine_03"] = rrel["spine_03"] @ rz(-3.0 * math.sin(tau * t)) @ rx(1.0 * g)
    return rrel, off


# --------------------------------------------------------------------------- lie
def lie_frame(body):
    """Rigid pelvis rotation/offset that puts the character supine with the back on z = 0."""
    rig, v = body.rig, body.v
    head = rig.head("pelvis")
    torso = v[(np.abs(v[:, 0]) < 0.17)]
    lowb = torso[(torso[:, 2] > 0.80) & (torso[:, 2] < 1.02)]
    upb = torso[(torso[:, 2] > 1.22) & (torso[:, 2] < 1.45)]
    bpt = lowb[np.argmax(lowb[:, 1])]
    upt = upb[np.argmax(upb[:, 1])]
    corr = math.degrees(math.atan2(upt[1] - bpt[1], upt[2] - bpt[2]))   # back line lean
    R = rx(-90.0 - corr)
    pts = np.vstack([lowb, upb])
    rel = [R @ (Vector(p) - head) for p in pts]
    zmin = min(r.z for r in rel)
    off = Vector((0.0, -head.y, -zmin - head.z))
    return R, off


def pose_lie(body, t, frame):
    tau = 2 * math.pi
    R, off = frame
    breath = 0.5 - 0.5 * math.cos(tau * t)
    rrel = {"pelvis": R}
    rrel["spine_01"] = rx(0.5)
    rrel["spine_02"] = rx(-0.8 * breath)
    rrel["spine_03"] = rx(-1.2 * breath)
    rrel["neck_01"] = rx(9.0)
    rrel["head"] = rx(6.0) @ rz(4.0 * math.sin(tau * t)) @ ry(3.0)
    for side, sg in (("l", 1), ("r", -1)):
        rrel[f"thigh_{side}"] = rz(sg * 10.0) @ ry(-sg * 3.5) @ rx(-3.0)
        rrel[f"calf_{side}"] = rx(5.0)
        rrel[f"foot_{side}"] = rx(28.0) @ rz(sg * 6.0)
        rrel[f"clavicle_{side}"] = ry(sg * 3.0 - sg * 0.8 * breath)
        arm_pose(body.rig, rrel, side, -9.0, 11.0 + 0.5 * breath, 12.0, inward=0.15, twist=10)
    return rrel, off


# --------------------------------------------------------------------------- baking to actions
def bake_clip(arm, rig, name, seconds, fn):
    n = int(round(seconds * FPS))
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    for f in range(n + 1):
        t = (f % n) / n
        rrel, off = fn(t)
        rig.apply(rrel, off)
        rig.key(f)
    return {"name": name, "frames": n + 1, "duration": seconds}


def make_clips(arm, meshes):
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    sc = bpy.context.scene
    sc.render.fps = FPS
    rig = RigData(arm)
    vs = []
    for ob in meshes:
        co = np.empty(len(ob.data.vertices) * 3)
        ob.data.vertices.foreach_get("co", co)
        mw = np.array(ob.matrix_world)
        vs.append(co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3])
    body = Body(rig, np.vstack(vs))
    lf = lie_frame(body)
    clips = [
        bake_clip(arm, rig, "idle", 4.0, lambda t: pose_idle(body, t)),
        bake_clip(arm, rig, "walk", WALK_T, lambda t: pose_walk(body, t)),
        bake_clip(arm, rig, "talk", 3.0, lambda t: pose_talk(body, t)),
        bake_clip(arm, rig, "lie", 4.0, lambda t: pose_lie(body, t, lf)),
    ]
    clips[1]["speed"] = WALK_STRIDE / WALK_T
    arm.animation_data.action = None
    rig.apply({})
    sc.frame_start, sc.frame_end = 0, 120
    return clips
