"""The crew in detail (apps/web/src/war/crewFine.ts): the same skeleton and clips as make_body.py's, with a full head and hands in their own
skin, strands of hair, eyelids and a mouth that move, and clothes that were settled over the body.

  blender -b --python tools/characters/fullbody/fine.py -- --id medic --out DIR [--preview DIR] [--no-export]

-> DIR/<id>.glb, with no pictures in it, and DIR/<id>_{skin,face,folds}.webp: skin; brows, lashes, eye and hair together (grey: the game
colours hair); and the cloth's folds as in ../soldier/cloth.py. Meshes are named by what they are made of (`web`, `hide`...), and by piece
where one can be taken off (`web-belt`). In the vertex colours green is wear and blue how open to the light; on skin, red is scalp under hair.
Shapes: `blink`, `open` (the mouth) and `smile`. See build_fine.sh."""
import argparse
import gzip
import math
import os
import subprocess
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "portraits"), os.path.join(HERE, "..", "soldier")]
import anim  # noqa: E402
import base  # noqa: E402
import cloth  # noqa: E402
from detail import Lay  # noqa: E402
from lean import lean  # noqa: E402
from geo import Part, box, finish, hose, tube  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--id", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--preview")
ap.add_argument("--blend", help="save the finished person here (portrait.py takes the clothes from it)")
ap.add_argument("--no-export", action="store_true")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
V3, T0 = Vector, time.time()


def log(*a):
    print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


# Who they are. `race` is how MakeHuman mixes a face; `face` scales how far the seed's features may go.
W, A, B = {"caucasian": 1, "asian": 0, "african": 0}, {"caucasian": 0.15, "asian": 0.85, "african": 0}, {"caucasian": 0.1, "asian": 0, "african": 0.9}
MIX = {"caucasian": 0.55, "asian": 0.2, "african": 0.25}
CAST = {
    "pilot_m": dict(seed=11, sex="male", kit="pilot", years=30, race=MIX, skin="young_caucasian_male", hair="short02", hue=(0.06, 0.035, 0.02), eye="brown", muscle=0.66, weight=0.47, height=0.6),
    "pilot_f": dict(seed=3, sex="female", kit="pilot", years=29, race=MIX, skin="young_caucasian_female", hair="ponytail01", hue=(0.07, 0.035, 0.018), eye="brownlight", muscle=0.6, weight=0.45, height=0.62),
    "admiral": dict(seed=27, sex="male", kit="officer", years=58, race=W, skin="old_caucasian_male", hair="short04", hue=(0.42, 0.41, 0.40), eye="grey", muscle=0.55, weight=0.56, height=0.6),
    "medic": dict(seed=21, sex="female", kit="medic", years=36, race=A, skin="middleage_asian_female", hair="braid01", hue=(0.02, 0.016, 0.014), eye="brown", muscle=0.5, weight=0.45, height=0.55),
    "deck_a": dict(seed=5, sex="male", kit="deck", years=41, race=B, skin="middleage_african_male", hair="short01", hue=(0.02, 0.017, 0.015), eye="brown", muscle=0.72, weight=0.6, height=0.58),
    "deck_b": dict(seed=8, sex="female", kit="tech", years=27, race=W, skin="young_caucasian_female2", hair="short01", hue=(0.20, 0.09, 0.035), eye="green", muscle=0.55, weight=0.46, height=0.56),
    "patient": dict(seed=14, sex="male", kit="patient", years=31, race=MIX, skin="young_caucasian_male2", hair="short01", hue=(0.05, 0.03, 0.018), eye="blue", muscle=0.64, weight=0.48, height=0.58),
}
me_ = CAST[args.id]
KIT = me_["kit"]
OF = {  # make_body's own numbers for the shell: where the neck is cut, and how thick each part is
    "pilot": dict(neck=0.0, gloves=True, boot_top=0.30, t_suit=0.006, t_glove=0.004, t_boot=0.012),
    "officer": dict(neck=0.0, gloves=False, boot_top=0.24, t_suit=0.0055, t_glove=0, t_boot=0.010),
    "medic": dict(neck=0.0, gloves=False, boot_top=0.14, t_suit=0.005, t_glove=0, t_boot=0.010),
    "deck": dict(neck=0.0, gloves=True, boot_top=0.25, t_suit=0.006, t_glove=0.004, t_boot=0.012),
    "tech": dict(neck=0.0, gloves=False, boot_top=0.20, t_suit=0.0055, t_glove=0, t_boot=0.011),
    "patient": dict(neck=0.0, gloves=False, boot_top=0.07, t_suit=0.004, t_glove=0, t_boot=0.005),
}[KIT]

mb = base.load_make_body(me_["sex"], {"officer": "deckcrew", "deck": "deckcrew", "tech": "deckcrew", "patient": "undersuit"}.get(KIT, KIT), me_["seed"])
gear, arrays = mb["gear"], mb["mesh_arrays"]
ZSKIN, ZSUIT, ZGLOVE, ZBOOT = 0, 1, 2, 3
UNITS = os.path.join(mb["LocationService"].get_mpfb_data("targets"), "expression", "units", "caucasian")


def copy_of(ob):
    """A plain copy as it stands, with its weights, and which of the original's points each one is."""
    for m in ob.modifiers:
        m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    m = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    m.transform(ob.matrix_world)
    out = mb["obj_from_mesh"](ob.name + "_plain", m)
    for g in ob.vertex_groups:
        out.vertex_groups.new(name=g.name)
    at = m.attributes.new("was", "INT", "POINT")
    at.data.foreach_set("value", np.arange(len(m.vertices), dtype=np.int32))
    for m in ob.modifiers:
        m.show_viewport = True
    return out


def only(ob, keep):
    """Delete all but some faces."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep[f.index]], context="FACES")
    bm.to_mesh(ob.data)
    bm.free()


def prep():
    s = mb["specmod"].build_spec(me_["seed"], mb["DATA_TARGETS"], sex=me_["sex"], outfit="undersuit")
    s["phenotype"].update(age=mb["specmod"].age_to_macro(me_["years"]), race=me_["race"], muscle=me_["muscle"], weight=me_["weight"], height=me_["height"], proportions=0.85, cupsize=0.4)
    for t in s["targets"]:
        t["value"] = round(t["value"] * me_.get("face", 0.5), 3)
    s["targets"] = lean(s["targets"], me_["sex"], me_.get("cut"))
    s.update(skin=me_["skin"], hair=me_["hair"], eye_texture=me_["eye"], skin_hue=0.0, skin_sat=1.0)
    return s


spec = prep()
basemesh, by = mb["build_human"](spec, False)
arm, px, eyes = by["ARMATURE"][0], by["Proxymeshes"][0], by["Eyes"][0]
brows, lashes, hair = by["Eyebrows"][0], by["Eyelashes"][0], by["Hair"][0]
skin_mat = px.material_slots[0].material
mb["setup_eyes"](eyes, me_["eye"])
body = gear.Body(basemesh, brows)
nf = gear.neck_frame(body)
NC, NA = V3(nf["C"]), V3(nf["a"])
whole = copy_of(basemesh)
whole.modifiers.new("Armature", "ARMATURE").object = arm


def hang_hands():
    """Hands at rest: each finger curls more than the one before, and they lie together, the thumb beside them."""
    rig = mb["RigData"](arm); rel, q = {}, mb["qaxis"]
    for side, s in (("l", 1), ("r", -1)):
        f = rig.dir(f"middle_01_{side}"); palm = (f.cross((rig.head(f"index_01_{side}") - rig.head(f"pinky_01_{side}")).normalized()) * s).normalized()
        for fi, deg in (("index", (16, 24, 14)), ("middle", (22, 32, 18)), ("ring", (27, 37, 21)), ("pinky", (31, 38, 22))):
            for j, a in enumerate(deg):
                n = f"{fi}_0{j + 1}_{side}"; d = rig.dir(n)
                rel[n] = q(d.cross(palm), a)
                if not j:
                    rel[n] = q(d.cross(f), 0.7 * math.degrees(d.angle(f))) @ rel[n] if d.angle(f) > 0.01 else rel[n]
        for j, a in enumerate((26, 14, 16)):
            n = f"thumb_0{j + 1}_{side}"; d = rig.dir(n)
            rel[n] = q(d.cross(f), a) @ q(d.cross(palm), (16, 8, 8)[j])
    return rel


# curl_fingers, with this pose in place of its own.
RD = mb["RigData"]; pose = hang_hands(); real = RD.apply
RD.apply = lambda self, rel, *a, **k: real(self, pose if rel else rel, *a, **k)
mb["curl_fingers"](arm, [px, whole]); RD.apply = real
mb["prune_bones"](arm, [px, whole, eyes])
bones = mb["bone_names"](arm)
rig = mb["RigData"](arm)
H = lambda n: V3(rig.head(n))
log("human")

# ------------------------------------------------------------------------------- the clothes
CUT = OF.pop("neck")
mb["OF"].update(neck=0.03, fold=0.0, cuff=0.0, collar=0.0, **OF)
px.modifiers.clear()
zones = mb["build_outfit_shell"](px, body, nf)
bm = bmesh.new()
bm.from_mesh(px.data)
zl = bm.faces.layers.int["zone"]
bmesh.ops.subdivide_edges(bm, edges=list({e for f in bm.faces if f[zl] not in (ZGLOVE, ZSKIN) for e in f.edges}), cuts=1, use_grid_fill=True, smooth=0.7)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[zl] == ZSKIN], context="FACES")
# Only round the neck: on some the shoulders come up as high.
ring_ = lambda v: math.hypot((v.co - NC).dot(V3(nf["u"])) / nf["rx"], (v.co - NC).dot(V3(nf["w"])) / nf["ry"])
by = [f for f in bm.faces if min(map(ring_, f.verts)) < 1.55 and (f.calc_center_median() - NC).length < 0.16]
bmesh.ops.bisect_plane(bm, geom=list({v for f in by for v in f.verts}) + list({e for f in by for e in f.edges}) + by, plane_co=NC + NA * CUT, plane_no=NA, clear_outer=True)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
bm.to_mesh(px.data)
bm.free()
zones = np.empty(len(px.data.polygons), np.int32)
px.data.attributes["zone"].data.foreach_get("value", zones)

spine, pelvis = H("spine_02"), H("pelvis")
sh, el, wr = H("upperarm_l"), H("lowerarm_l"), H("hand_l")
hipz, kn, an = H("thigh_l"), H("calf_l"), H("foot_l")
WAIST, NECK = pelvis.z + 0.075, NC.z
trunk_mid = lambda z: V3((0, (spine.y + pelvis.y) / 2, z))
S = lambda s, v: V3((v.x * s, v.y, v.z))


def ring(L, mid, axis, r=0.35, n=32, front=(0, -1, 0), a0=0.0, a1=360.0, lean=0.0):
    """Landings all round something, from outside in."""
    axis = V3(axis).normalized()
    f = (V3(front) - axis * V3(front).dot(axis)).normalized()
    s = axis.cross(f)
    hits = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        d = f * math.cos(a) + s * math.sin(a)
        h = L.drop(mid + d * r + axis * lean * math.cos(a), -d, r)
        if h:
            hits.append(h)
    return hits


def outward(L, frm, d, reach=0.13):
    h = L.drop(frm, d, reach)
    return h and (h[0], -h[1])


def about(L, mid, axis, n=32):
    """Landings round a limb, from its bone outward."""
    axis = V3(axis).normalized()
    f = (V3((0, -1, 0)) - axis * -axis.y).normalized(); q = axis.cross(f)
    return [h for h in (outward(L, mid, f * math.cos(a) + q * math.sin(a)) for a in np.linspace(0, math.tau, n + 1)) if h]


def front(L, x, z):
    return L.drop((x, -0.6, z), (0, 1, 0), 0.75)


def rear(L, x, z):
    return L.drop((x, 0.7, z), (0, -1, 0), 0.75)


def side(L, s, y, z):
    return L.drop((s * 0.5, y, z), (-s, 0, 0), 0.5)


def harness(L):
    """The straps that hold the cloth to the body, as (bone, landings, width)."""
    out = []
    if KIT != "patient":
        out.append(("pelvis", ring(L, trunk_mid(WAIST), (0, 0, 1)), 0.044 if KIT in ("deck", "pilot") else 0.034))
    if KIT == "pilot":
        for s in (1, -1):
            x = 0.085 * s
            over = [front(L, x, z) for z in np.linspace(WAIST, sh.z - 0.02, 9)] + [L.drop((x, y, NECK + 0.3), (0, 0, -1), 0.5) for y in np.linspace(sh.y - 0.055, sh.y + 0.065, 6)] + [rear(L, x * (1 - 0.35 * k), sh.z - 0.02 - k * (sh.z - 0.02 - WAIST)) for k in np.linspace(0, 1, 9)]
            out.append(("spine_03", over, 0.036))
            t = H("thigh_l").lerp(kn, 0.24)
            out.append(("thigh_l" if s > 0 else "thigh_r", about(L, S(s, t), S(s, kn - hipz)), 0.032))
    return out


hold = Lay([Part(px, None, None)])
for b, hits, wide in harness(hold):
    hold.strip(b, hits, wide, "web", 0.0015, 0.004)
# Something far off, so that there is always a piece to miss.
plates = [p.ob for p in hold.out] or [box("dark", "pelvis", (0.01, 0.01, 0.01), (3, 3, 3)).ob]
fine = cloth.settle(px, zones, plates, frames=26, excess={"patient": 0.09, "medic": 0.13, "officer": 0.07}.get(KIT, 0.14), loose=0.003,
                     grain=(0.0095, 0.0048), bend=0.03, weight=1.0, most={"officer": 0.012}.get(KIT, 0.018), crisp=0.62)
# The folds are in the cloth's own shape, not only in its picture: px becomes the fine cloth, thinned out where it is flat.
px.data = fine.data.copy()
d_ = px.modifiers.new("d", "DECIMATE"); d_.ratio = 15000 / sum(len(p.vertices) - 2 for p in px.data.polygons); d_.use_collapse_triangulate = True
mb["apply_modifiers"](px)
zones = np.empty(len(px.data.polygons), np.int32); px.data.attributes["zone"].data.foreach_get("value", zones)
log("thinned to", len(px.data.polygons))
for o in plates:
    bpy.data.objects.remove(o, do_unlink=True)
U_, W_ = np.array(nf["u"]), np.array(nf["w"])
for o in (px, fine):
    P, _ = arrays(o)
    q = P - np.array(NC); h = q @ np.array(NA); x, y = q @ U_, q @ W_
    r_ = np.hypot(x / (nf["rx"] + 0.007), y / (nf["ry"] + 0.007))
    k = np.clip((h - CUT + 0.050) / 0.042, 0, 1) * np.clip((1.75 - r_) / 0.45, 0, 1)
    k = k * k * (3 - 2 * k)
    f = 1 + k * (np.minimum(1, 1 / np.maximum(r_, 1e-3)) - 1)
    mb["set_coords"](o, P + np.outer(x * (f - 1), U_) + np.outer(y * (f - 1), W_))
log("cloth")

# ------------------------------------------------------------------------------- what is sewn and buckled on
parts = []      # (piece or "", Part)
under = Part(px, None, None)


def add(new, name=""):
    parts.extend((name, p) for p in new)


def on_cloth():
    return Lay([under])


def patch(hit_of, w, h, mat="sewn", thick=0.0035, nu=5, nv=5, up=0.0012, bevel=0.0012, name="", round_=0.0):
    """Cloth sewn on: hit_of(u, v) in -0.5..0.5 gives the landing."""
    vs, n, m, ok = [], nu + 1, nv + 1, True
    for j in range(m):
        for i in range(n):
            u, v = i / nu - 0.5, j / nv - 0.5
            if round_ and abs(u) == 0.5 and abs(v) == 0.5:
                u *= 1 - round_; v *= 1 - round_
            q = hit_of(u * w, v * h)
            if q is None:
                ok = False
                break
            vs.append(q[0] + q[1] * up)
    if not ok:
        return
    fs = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(nv) for i in range(nu)]
    q = hit_of(0, 0)
    nr = (vs[fs[len(fs) // 2][1]] - vs[fs[len(fs) // 2][0]]).cross(vs[fs[len(fs) // 2][2]] - vs[fs[len(fs) // 2][0]])
    if nr.dot(q[1]) < 0:
        fs = [f[::-1] for f in fs]
    add([finish(vs, fs, mat, "skin", thick, bevel)], name)


def armholes(L):
    for s in (1, -1):
        mid = S(s, sh.lerp(el, 0.02))
        seam(L, [h for h in about(L, mid, (s, 0.1 , -0.22), 48) if (h[0] - mid).length < 0.115])
        seam(L, [outward(L, S(s, hipz.lerp(kn, t)), (-s, 0, 0)) for t in np.linspace(0.4, 1, 14)])


def pocket(hit_of, w, h, flap=0.3, mat="sewn", name=""):
    patch(hit_of, w, h, mat, 0.005, 6, 6, 0.001, 0.0018, name, 0.06)
    patch(lambda u, v: hit_of(u * 1.05, h / 2 + 0.004 - (0.5 - v / (h * flap)) * h * flap), w, h * flap, mat, 0.0035, 6, 2, 0.006, 0.0012, name)
    L = on_cloth()
    q = hit_of(0, h / 2 - h * flap * 0.72)
    if q:
        L.bolt("skin", (q[0] + q[1] * 0.010, q[1]), 0.0052, "steel")
        add(L.out, name)


def on_front(L, x, z):
    return lambda u, v: front(L, x + u, z + v)


def limb_at(L, a, b, t, ang, s):
    """Landings on a limb from a to b, `ang` degrees from the front toward the outside."""
    a, b = S(s, a), S(s, b)
    ax = (b - a).normalized()
    f = (V3((0, -1, 0)) - ax * -ax.y).normalized()
    o = V3((s, 0, 0)); o = (o - ax * o.dot(ax)).normalized()

    def at(u, v):
        r = 0.085
        g = math.radians(ang) + u / r
        d = f * math.cos(g) + o * math.sin(g)
        return outward(L, a.lerp(b, t) - ax * v, d)
    return at


def loop_band(L, a, b, t, s, wide, mat, name="", thick=0.0022, high=0.0012, n=28, r=0.16):
    a, b = S(s, a), S(s, b)
    ax, rows = (b - a).normalized(), []
    m = max(1, round(wide / 0.022))
    for j in range(m + 1):
        hits = about(L, a.lerp(b, t) + ax * wide * (j / m - 0.5), ax, n)
        if len(hits) == n + 1:
            rows.append([p + q * high for p, q in hits[:-1]])
    vs = [v for row in rows for v in row]
    fs = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(rows) - 1) for i in range(n)]
    if fs:
        q = [vs[i] for i in fs[0]]
        if (q[1] - q[0]).cross(q[2] - q[0]).dot(q[0] - a.lerp(b, t)) < 0:
            fs = [f[::-1] for f in fs]
        add([finish(vs, fs, mat, "skin", thick, min(0.0012, thick / 3))], name)


def stand(rows, mat="sewn", thick=0.0035, name="", n=40, gap=0.0):
    """A collar: rows of (height along the neck, how far out from it, how much further at the front)."""
    vs = []
    u, w, rx, ry = V3(nf["u"]), V3(nf["w"]), nf["rx"], nf["ry"]
    for h, off, fwd in rows:
        for i in range(n + 1):
            a = gap + (math.tau - 2 * gap) * i / n
            # The neck leans: a collar sits lower in front.
            c = math.cos(a)
            vs.append(NC + NA * (h - 0.018 * max(0, c)) + u * math.sin(a) * (rx + off) + w * c * (ry + off + fwd * max(0, c)))
    fs = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(len(rows) - 1) for i in range(n)]
    p = finish(vs, fs, mat, "skin", 0, 0)
    bm = bmesh.new(); bm.from_mesh(p.ob.data); bm.normal_update()
    if sum((f.normal.dot(f.calc_center_median() - NC)) for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(p.ob.data); bm.free()
    so = p.ob.modifiers.new("s", "SOLIDIFY"); so.thickness, so.offset = thick, 0
    mb["apply_modifiers"](p.ob)
    for q in p.ob.data.polygons:
        q.use_smooth = True
    add([p], name)


def soles(mat="dark", high=0.026, out=0.006):
    foot = arrays(px)[0]
    for s in (1, -1):
        f = foot[(foot[:, 0] * s > 0.03) & (foot[:, 2] < 0.10)]
        y0, y1 = f[:, 1].min(), f[:, 1].max()
        st = np.linspace(y0 + 0.012, y1 - 0.012, 10)
        rows = [f[(abs(f[:, 1] - y) < 0.03) & (f[:, 2] < 0.05)] for y in st]
        a, b = [(r[:, 0].min() - out, y) for r, y in zip(rows, st)], [(r[:, 0].max() + out, y) for r, y in zip(rows, st)]
        tip = lambda k, y: [(a[k][0] + (b[k][0] - a[k][0]) * q, y) for q in (0.25, 0.75)]
        loop = tip(0, y0 - 0.012) + b + tip(-1, y1 + 0.008)[::-1] + a[::-1]
        n = len(loop)
        vs = [V3((x, y, z)) for z in (0.0, high) for x, y in loop]
        add([finish(vs, [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], mat, "skin", 0, 0.004, closed=True)])


def laces(L, n=6, top=None):
    """Up the front of each boot."""
    for s in (1, -1):
        a = S(s, an)
        k = Lay([under])
        for i in range(n):
            z = 0.075 + i * 0.019
            hits = [L.drop((a.x + x, a.y - 0.25, z + 0.02 - (0.0 if i else 0.01)), (0, 1, -0.25 if i < 2 else 0), 0.35) for x in (-0.018, -0.006, 0.006, 0.018)]
            if all(hits):
                k.strip("skin", hits, 0.0045, "dark", 0.0012, 0.0022)
                for h in (hits[0], hits[-1]):
                    k.bolt("skin", h, 0.0038, "steel")
        add(k.out)


def zip_(L, z0, z1, flap=True, x=0.0):
    k = Lay([under])
    hits = [front(L, x, z) for z in np.linspace(z0, z1, 14)]
    if flap:
        patch(lambda u, v: front(L, x + u, (z0 + z1) / 2 + v), 0.030, z1 - z0, "sewn", 0.0022, 3, 16, 0.0008, 0.0006)
        hits = [(p + n * 0.0032, n) for p, n in filter(None, hits)]
    k.out.clear()
    for w_, m, hi in ((0.0062, "dark", 0.0004), (0.0034, "steel", 0.0012)):
        q = Lay([under]); q.drop = lambda *a, **kw: None       # lie where they are told, not on the cloth again
        q.strip("skin", hits, w_, m, hi)
        add(q.out)
    top = hits[-1]
    add([box("steel", "skin", (0.006, 0.0026, 0.016), top[0] + top[1] * 0.004 - V3((0, 0, 0.012)), bevel=0.0008)])


def seam(L, hits, name=""):
    k = Lay([under]); k.strip("skin", hits, 0.0022, "stitch", 0.0006); add(k.out, name)


L = on_cloth()
K = Lay([under])
for b, hits, wide in harness(L):
    K.strip("skin", hits, wide, "web", 0.0016, 0.0035)
add(K.out, "belt")
soft = KIT in ("medic", "patient", "tech")
if KIT != "patient":
    soles(high=0.024 if KIT in ("medic", "tech") else 0.03)
    for s in (1, -1):
        loop_band(L, kn, an, 1 - (OF["boot_top"] - an.z) / (kn.z - an.z), s, 0.026, "hide", thick=0.006, high=0.001, r=0.14)
    if KIT in ("pilot", "deck", "tech"):
        laces(L)
if KIT != "patient":
    belt = front(L, 0, WAIST)
    k = Lay([under]); big = KIT in ("pilot", "deck")
    k.block("skin", (belt[0] + belt[1] * 0.004, belt[1]), (0.052 if big else 0.040, 0.046 if big else 0.036, 0.007), "steel" if KIT != "pilot" else "dark", sink=0.1)
    k.block("skin", (belt[0] + belt[1] * 0.010, belt[1]), (0.030, 0.022, 0.003), "dark" if KIT != "pilot" else "steel", sink=0.1, bevel=0.001)
    add(k.out, "belt")
# Cuffs, where sleeves end.
for s in (1, -1):
    if OF["gloves"]:
        loop_band(L, el, wr, 0.90, s, 0.050, "hide", thick=0.005, r=0.11)
        loop_band(L, el, wr, 0.84, s, 0.014, "web", thick=0.003, high=0.006, r=0.11)
    else:
        loop_band(L, el, wr, 0.955, s, 0.034, "sewn", thick=0.004, r=0.11)

chest = sh.z - 0.105
if KIT == "pilot":
    stand([(-0.030, 0.022, 0.004), (-0.010, 0.016, 0.004), (0.006, 0.0125, 0.004), (0.024, 0.011, 0.004), (0.030, 0.0095, 0.003)], "sewn", 0.005)
    # The ring a helmet locks to.
    for h, r, m in ((-0.014, 0.0085, "steel"), (0.000, 0.0050, "dark"), (-0.029, 0.0070, "dark")):
        pts = [NC + NA * (h - 0.018 * max(0, math.cos(a))) + V3(nf["u"]) * math.sin(a) * (nf["rx"] + 0.030) + V3(nf["w"]) * math.cos(a) * (nf["ry"] + 0.032) for a in np.linspace(0, math.tau, 41)]
        vs, fs = [], []
        for i, p in enumerate(pts[:-1]):
            t = (pts[(i + 1) % 40] - pts[i - 1]).normalized(); x = (p - NC).normalized(); y = t.cross(x).normalized()
            vs += [p + (x * math.cos(c) + y * math.sin(c)) * r for c in np.linspace(0, math.tau, 9)[:-1]]
            fs += [(i * 8 + c, i * 8 + (c + 1) % 8, (i + 1) % 40 * 8 + (c + 1) % 8, (i + 1) % 40 * 8 + c) for c in range(8)]
        add([finish(vs, fs, m, "spine_03", 0, 0, closed=True)], "kit")
    zip_(L, WAIST + 0.03, NECK - 0.085)
    top = Lay([under] + [p for n, p in parts if n == "belt"])
    k = Lay([under])
    k.strip("skin", [top.drop((x, -0.6, chest - 0.045), (0, 1, 0), 0.75) for x in np.linspace(-0.10, 0.10, 9)], 0.030, "web", 0.001, 0.0035)
    for s in (1, -1):
        for z, w_ in ((chest - 0.045, 0.040), (WAIST + 0.075, 0.034)):
            q = top.drop((0.085 * s, -0.6, z), (0, 1, 0), 0.75)
            k.buckle("skin", q and (q[0] + q[1] * 0.003, q[1]), w_)
    # Life support: a box on the chest, its lights and dials, and hoses round to the back.
    c = top.drop((0.0, -0.6, chest - 0.052), (0, 1, 0), 0.75)
    n = V3((0, -1, 0.12)).normalized(); Y = V3((0, 0.12, 1)).normalized(); X = V3((1, 0, 0)); R = Matrix((X, Y, n)).transposed(); at = lambda x, y, z: c[0] + X * x + Y * y + n * z
    k.out += [box("dark", "spine_03", (0.128, 0.098, 0.030), at(0, 0, 0.016), R, taper=(0.93, 0.91), bevel=0.007, seg=2), box("paint", "spine_03", (0.104, 0.046, 0.007), at(0, 0.017, 0.032), R, bevel=0.003),
              box("glass", "spine_03", (0.050, 0.026, 0.004), at(-0.018, 0.018, 0.036), R, bevel=0.001), box("steel", "spine_03", (0.132, 0.007, 0.010), at(0, -0.014, 0.026), R, bevel=0.002)]
    k.out += [tube("dark", "spine_03", at(x, -0.028, 0.028), at(x, -0.028, 0.041), 0.0085, 0.0075, 12, 0.0015) for x in (-0.038, -0.013)]
    k.out += [box(m, "spine_03", (0.008, 0.005, 0.004), at(x, y, 0.036), R, bevel=0.001) for x, y, m in ((0.026, 0.026, "lamp"), (0.026, 0.016, "lamp"), (0.040, 0.026, "warn"), (0.040, 0.016, "lamp"))]
    k.out += [box("steel", "spine_03", (0.016, 0.006, 0.012), at(x, -0.028, 0.036), R, bevel=0.0015) for x in (0.016, 0.040)]
    for s in (1, -1):
        rim = top.drop((0.145 * s, -0.5, chest + 0.005), (0, 1, 0), 0.8); wing = side(L, s, spine.y - 0.01, chest - 0.09); hinder = rear(L, 0.10 * s, chest - 0.06)
        pts = [at(0.058 * s, -0.020, 0.018), at(0.092 * s, -0.034, 0.022)] + [q[0] + q[1] * 0.017 for q in (front(L, 0.125 * s, chest - 0.105), ) if q]
        for y, z in ((-0.7, chest - 0.118), (-0.15, chest - 0.125), (0.45, chest - 0.128), (1.0, chest - 0.120)):
            q = outward(L, V3((0.02 * s, spine.y, z)), V3((s, y, 0)).normalized(), 0.3)
            pts += [q[0] + q[1] * 0.013] if q else []
        k.out.append(hose("rubber", "spine_03", pts, 0.0095, 10, 26))
        k.out.append(tube("steel", "spine_03", pts[0], pts[0].lerp(pts[1], 0.28), 0.0125, 0.0125, 12, 0.0015))
    add(k.out, "kit")
    for s in (1, -1):
        pocket(limb_at(L, hipz, kn, 0.55, 62, s), 0.105, 0.150)
        patch(limb_at(L, hipz, an, 0.505, 0, s), 0.120, 0.150, "pad", 0.006, 6, 7, 0.001, 0.002, round_=0.12)
        pocket(limb_at(L, kn, an, 0.30, 50, s), 0.075, 0.105)
        patch(limb_at(L, sh, el, 0.42, 88, s), 0.070, 0.070, "badge" if s > 0 else "sash", 0.002, 4, 4, 0.0012, 0.0006, round_=0.10)
    patch(on_front(L, -0.136, chest + 0.012), 0.056, 0.020, "badge", 0.0018, 4, 2, 0.0012, 0.0005)
if KIT in ("deck", "tech"):
    stand([(-0.046, 0.026, 0.006), (-0.026, 0.015, 0.006), (0.000, 0.0105, 0.006), (0.014, 0.0100, 0.006)], "sewn", 0.004, gap=0.16)
    stand([(0.014, 0.0110, 0.007), (0.016, 0.0150, 0.009), (-0.006, 0.0215, 0.010), (-0.026, 0.0290, 0.012)], "sewn", 0.0035, gap=0.34)
    stand([(-0.055, 0.007, 0.0), (-0.020, 0.0045, 0.0), (0.004, 0.0040, 0.0)], "vest", 0.002)
    zip_(L, WAIST + 0.03, NECK - 0.075)
    for s in (1, -1):
        pocket(on_front(L, 0.085 * s, chest - 0.040), 0.090, 0.105)
        pocket(limb_at(L, hipz, kn, 0.56, 72, s), 0.110, 0.145)
        patch(limb_at(L, hipz, an, 0.505, 0, s), 0.130, 0.190, "pad" if KIT == "deck" else "sewn", 0.005, 6, 8, 0.001, 0.002, round_=0.08)
        patch(limb_at(L, sh, el, 0.40, 88, s), 0.064, 0.064, "badge", 0.002, 4, 4, 0.0012, 0.0006, round_=0.10)
        if KIT == "deck":
            for t in (0.42, 0.56):
                loop_band(L, kn, an, t, s, 0.030, "bright", "bands", 0.0012, r=0.14)
            loop_band(L, sh, el, 0.74, s, 0.030, "bright", "bands", 0.0012, r=0.13)
    patch(on_front(L, -0.085, chest + 0.030), 0.066, 0.018, "badge", 0.0018, 4, 2, 0.0012, 0.0005)
    k = Lay([under] + [p for n, p in parts if n == "belt"])
    hips = ring(k, trunk_mid(WAIST - 0.012), (0, 0, 1), n=48)
    n_ = len(hips)
    for a, w_, h_, d_ in ((0.14, 0.060, 0.085, 0.034), (0.235, 0.046, 0.065, 0.030), (0.80, 0.072, 0.080, 0.036)) if KIT == "deck" else ((0.20, 0.050, 0.070, 0.026),):
        q = hips[int(a * (n_ - 1))]
        q = (q[0] - V3((0, 0, 0.022)), V3((q[1].x, q[1].y, 0)).normalized())
        k.block("skin", q, (w_, h_, d_), "web", sink=0.18, bevel=0.006); k.block("skin", (q[0] + q[1] * d_ * 0.8 + V3((0, 0, h_ * 0.30)), q[1]), (w_ * 1.04, h_ * 0.42, 0.006), "web", bevel=0.002)
        k.bolt("skin", (q[0] + q[1] * (d_ * 0.8 + 0.006) + V3((0, 0, h_ * 0.18)), q[1]), 0.005)
    if KIT == "deck":
        # A spanner and a torch hanging from the belt.
        q = hips[int(0.72 * (n_ - 1))]; o = q[0] + q[1] * 0.018
        k.out += [tube("steel", "skin", o + V3((0, 0, 0.02)), o - V3((0, 0, 0.15)), 0.0065, 0.0055, 8), box("steel", "skin", (0.028, 0.009, 0.030), o - V3((0, 0, 0.158)), bevel=0.003), box("web", "skin", (0.020, 0.024, 0.030), o, bevel=0.003)]
        q = hips[int(0.30 * (n_ - 1))]; o = q[0] + q[1] * 0.020
        k.out += [tube("dark", "skin", o + V3((0, 0, 0.03)), o - V3((0, 0, 0.09)), 0.013, 0.013, 12), tube("steel", "skin", o - V3((0, 0, 0.09)), o - V3((0, 0, 0.115)), 0.015, 0.018, 12)]
    add(k.out, "belt")
if KIT == "medic":
    stand([(-0.050, 0.026, 0.004), (-0.028, 0.013, 0.004), (0.002, 0.0085, 0.004), (0.016, 0.0080, 0.004)], "sewn", 0.0035, gap=0.05)
    stand([(-0.055, 0.006, 0.0), (-0.020, 0.0040, 0.0), (0.020, 0.0038, 0.0)], "vest", 0.002)
    zip_(L, WAIST + 0.03, NECK - 0.070, x=0.0)
    for s in (1, -1):
        loop_band(L, sh, el, 0.50, s, 0.085, "white", "band", 0.0022, r=0.13)
        at = limb_at(L, sh, el, 0.50, 88, s)
        for w_, h_ in ((0.046, 0.0155), (0.0155, 0.046)):
            patch(lambda u, v, at=at: (lambda q: q and (q[0] + q[1] * 0.0034, q[1]))(at(u, v)), w_, h_, "cross", 0.0012, 4, 4, 0.0004 if w_ < h_ else 0.0002, 0, "band")
        pocket(on_front(L, 0.085 * s, WAIST - 0.095), 0.090, 0.090, 0.25)
        pocket(limb_at(L, hipz, kn, 0.62, 74, s), 0.100, 0.120)
    pocket(on_front(L, -0.080, chest - 0.045), 0.080, 0.090, 0.22)
    patch(on_front(L, 0.082, chest - 0.030), 0.060, 0.060, "white", 0.0018, 4, 4, 0.0012, 0.0005, round_=0.12)
    for w_, h_ in ((0.042, 0.0140), (0.0140, 0.042)):
        patch(lambda u, v: (lambda q: q and (q[0] + q[1] * 0.0032, q[1]))(front(L, 0.082 + u, chest - 0.030 + v)), w_, h_, "cross", 0.0012, 4, 4, 0.0004 if w_ < h_ else 0.0002, 0)
    k = Lay([under])
    q = front(L, -0.098, chest - 0.006)
    k.out += [tube("steel", "spine_03", q[0] + q[1] * 0.011 + V3((x, 0, 0.022)), q[0] + q[1] * 0.011 + V3((x, 0, -0.03)), 0.0038, 0.0038, 8, 0.0008) for x in (0, 0.011)]
    # A stethoscope round the neck.
    down = lambda s, zs: [q[0] + q[1] * 0.009 for q in (front(L, s * 0.064, z) for z in zs) if q]
    over = lambda s: [q[0] + q[1] * 0.008 for q in (L.drop((s * 0.068, y, NECK + 0.3), (0, 0, -1), 0.5) for y in (sh.y - 0.045, sh.y - 0.01, sh.y + 0.025)) if q]
    nape = [NC + NA * 0.0 + V3(nf["u"]) * math.sin(a) * (nf["rx"] + 0.024) + V3(nf["w"]) * math.cos(a) * (nf["ry"] + 0.026) for a in np.linspace(math.radians(140), math.radians(220), 4)]
    k.out.append(hose("rubber", "spine_03", down(1, np.linspace(chest - 0.10, chest + 0.03, 5)) + over(1) + nape + over(-1)[::-1] + down(-1, np.linspace(chest + 0.03, chest - 0.085, 5)), 0.0042, 8, 110))
    e = front(L, 0.064, chest - 0.108)
    k.out.append(tube("steel", "spine_03", e[0] + e[1] * 0.004, e[0] + e[1] * 0.014, 0.019, 0.016, 18, 0.0015))
    add(k.out, "kit")
if KIT == "officer":
    stand([(-0.050, 0.026, 0.005), (-0.026, 0.013, 0.005), (0.002, 0.0090, 0.005), (0.026, 0.0085, 0.005)], "sewn", 0.0045, gap=0.035)
    stand([(-0.02, 0.0045, 0.0), (0.031, 0.0045, 0.002)], "white", 0.0015, gap=0.05)
    patch(lambda u, v: front(L, 0.012 + u + 0.016 * (v + 0.5), (WAIST + NECK - 0.07) / 2 + v), 0.058, NECK - 0.07 - WAIST - 0.01, "sewn", 0.0028, 4, 16, 0.001, 0.001)
    k = Lay([under] + [p for n, p in parts[-1:]])
    for i in range(5):
        q = k.drop((0.020, -0.6, WAIST + 0.060 + i * (NECK - 0.16 - WAIST) / 4), (0, 1, 0), 0.75)
        k.bolt("skin", q, 0.0085, "gold")
    for s in (1, -1):
        # Boards on the shoulders, and rank on the collar and cuffs.
        ax = [L.drop((x * s, sh.y + 0.006, NECK + 0.3), (0, 0, -1), 0.5) for x in np.linspace(nf["rx"] + 0.032, sh.x + 0.004, 6)]
        k.strip("skin", ax, 0.052, "navy", 0.002, 0.006)
        k.strip("skin", [(p + n * 0.007, n) for p, n in filter(None, ax)], 0.040, "gold", 0.001, 0.0015)
        for i in (1, 2, 3):
            p, n = ax[i + 1]
            k.bolt("skin", (p + n * 0.0095, n), 0.0065, "steel")
        pocket(on_front(L, 0.082 * s, chest - 0.050), 0.088, 0.100, 0.32)
        for t in (0.80, 0.865):
            loop_band(L, el, wr, t, s, 0.010 if t > 0.82 else 0.006, "gold", thick=0.0012, r=0.11)
        for a_ in (-0.5, 0.5):
            c_ = math.radians(24) * s; p = NC + NA * (0.008 - 0.016) + V3(nf["u"]) * math.sin(c_) * (nf["rx"] + 0.0115) + V3(nf["w"]) * math.cos(c_) * (nf["ry"] + 0.0170); n = (V3(nf["u"]) * math.sin(c_) + V3(nf["w"]) * math.cos(c_)).normalized()
        k.block("skin", (p, n), (0.017, 0.024, 0.0025), "gold", sink=0.1, bevel=0.001)
    for r_ in range(3):
        for c_ in range(3):
            q = L.drop((0.056 + c_ * 0.026, -0.6, chest + 0.030 + r_ * 0.0095), (0, 1, 0), 0.75)
            k.block("skin", q, (0.0245, 0.0085, 0.0035), ("badge", "cross", "gold", "navy", "white", "sash")[(r_ * 2 + c_) % 6], sink=0.0, bevel=0.0006)
    add(k.out, "kit")
if KIT == "patient":
    stand([(-0.022, 0.013, 0.002), (-0.008, 0.0100, 0.002), (0.006, 0.0085, 0.002)], "sewn", 0.0035)
    seam(L, [front(L, x, chest + 0.01 + 0.35 * abs(x)) for x in np.linspace(-0.15, 0.15, 17)])
    k = Lay([under])
    k.strip("skin", ring(L, trunk_mid(WAIST - 0.02), (0, 0, 1)), 0.030, "sewn", 0.0008, 0.0025)
    loop_band(L, el, wr, 0.90, 1, 0.012, "white", "tag", 0.0016, 0.004, r=0.11)
    add(k.out)
armholes(L)
if KIT != "patient":
    for s in (1, -1):
        seam(L, [limb_at(L, hipz, an, t, 90, s)(0, 0) for t in np.linspace(0.06, 0.92, 26)])
        seam(L, [limb_at(L, sh, el, t, 100, s)(0, 0) for t in np.linspace(0.05, 0.9, 12)]); seam(L, [limb_at(L, el, wr, t, 100, s)(0, 0) for t in np.linspace(0.08, 0.78, 10)])
log("sewn", len(parts))

# ------------------------------------------------------------------------------- the head and hands
Vw, Fw = arrays(whole)
names = {g.index: g.name for g in whole.vertex_groups}
solid = np.zeros(len(Vw), bool)
for v in whole.data.vertices:
    solid[v.index] = any(names[g.group] == "body" and g.weight > 0.5 for g in v.groups)
mid = np.array([Vw[list(f)].mean(0) for f in Fw])
q_ = mid - np.array(NC); h_ = q_ @ np.array(NA)
head_f = (h_ > 0.01) | ((h_ > -0.05) & (np.hypot((q_ @ np.array(nf["u"])) / nf["rx"], (q_ @ np.array(nf["w"])) / nf["ry"]) < 1.22))
hand_f = np.zeros(len(Fw), bool)
if not OF["gloves"]:
    for s in (1, -1):
        w_, e_ = np.array(S(s, wr)), np.array(S(s, el)); d = (w_ - e_) / np.linalg.norm(w_ - e_)
        hand_f |= ((mid - w_) @ d > -0.045) & (np.linalg.norm(mid - w_, axis=1) < 0.25)
keep = np.array([all(solid[list(f)]) for f in Fw]) & (head_f | hand_f)
only(whole, keep)
skin = whole
skin.data.materials.clear(); skin.data.materials.append(skin_mat)
for g in list(skin.vertex_groups):
    if g.name not in bones:
        skin.vertex_groups.remove(g)
# The skin that runs on under the clothes stays just beneath them.
V, F = arrays(skin)
N = gear.vertex_normals(V, F)
d = (V - np.array(NC)) @ np.array(NA)
deep = np.clip((-0.020 - d) / 0.02, 0, 1) * (V[:, 2] > NC.z - 0.2) * (np.abs(V[:, 0]) < 0.2)
mb["set_coords"](skin, V - N * (0.004 * deep)[:, None])
was = np.empty(len(skin.data.vertices), np.int32); skin.data.attributes["was"].data.foreach_get("value", was)
rest = {}
for o in (eyes, brows, lashes, hair):
    c = copy_of(o)
    c.data.materials.clear()
    mat = o.material_slots[0].material
    mb["set_rigid"](c, "head")
    rest[o.name] = (c, mat)
(eye_o, eye_m), (brow_o, brow_m), (lash_o, lash_m), (hair_o, hair_m) = (rest[o.name] for o in (eyes, brows, lashes, hair))
WHOLE_HAIR = None
log("skin", len(skin.data.polygons), "faces; hair", len(hair_o.data.polygons))


# Shapes: MakeHuman's are in decimetres, y up.
def unit(name):
    out = np.zeros((len(body.co), 3))
    with gzip.open(os.path.join(UNITS, name + ".target.gz"), "rt") as f:
        for line in f:
            q = line.split()
            if len(q) == 4 and q[0].isdigit() and int(q[0]) < len(out):
                x, y, z = (float(c) for c in q[1:])
                out[int(q[0])] = (x, -z, y)
    return out * 0.1


SHAPES = {"blink": (("eye-left-closure", 1.0), ("eye-right-closure", 1.0)), "open": (("mouth-open", 0.55), ("mouth-part-later", 0.3)), "smile": (("mouth-corner-puller", 0.55), ("eye-left-slit", 0.2), ("eye-right-slit", 0.2))}
Vs, _ = arrays(skin)
tree_ = BVHTree.FromPolygons([tuple(v) for v in Vs], [tuple(p.vertices) for p in skin.data.polygons])
shapes = {}
for name, us in SHAPES.items():
    shapes[name] = sum(unit(u) * k for u, k in us)[was]
for o in (skin, brow_o, lash_o):
    o.shape_key_add(name="Basis")
    P, _ = arrays(o)
    if o is skin:
        near = None
    else:
        # What sits on the skin goes with the nearest of it.
        from mathutils.kdtree import KDTree
        kd = KDTree(len(Vs))
        for i, v in enumerate(Vs):
            kd.insert(v, i)
        kd.balance()
        near = [[(i, 1 / (d + 0.0015)) for _, i, d in kd.find_n(p, 4)] for p in P]
    for name, D_ in shapes.items():
        k = o.shape_key_add(name=name, from_mix=False)
        for i in range(len(P)):
            m = D_[i] if near is None else sum(D_[j] * w for j, w in near[i]) / sum(w for _, w in near[i])
            k.value = 0
            if abs(m).sum() > 1e-6:
                k.data[i].co = V3(P[i] + m)
log("shapes", {k: round(float(np.abs(v).max() * 1000), 1) for k, v in shapes.items()})

# ------------------------------------------------------------------------------- pictures
os.makedirs(args.out, exist_ok=True)
SIZE = 1024
bpy.context.scene.cycles.device = "CPU"
mb["args"].cpu = True
mb["build_atlas_uvs"]([skin], 1.7, lambda c: c.z > NC.z + 0.02 and c.y < eye_o.data.vertices[0].co.y + 0.10)
mb["bake_setup"]()
for o in bpy.data.objects:
    o.hide_render = True
skin.hide_render = False
# Its own colours, and where little light gets in: round the eyes, the ears and under the chin.
mb["emission_rewire"](skin_mat)
alb = mb["do_bake"](skin, mb["new_bake_image"]("alb", SIZE), samples=12)
eye_o.hide_render = False
ao = mb["do_bake"](skin, mb["new_bake_image"]("ao", SIZE), bake_type="AO", samples=40)
cover = alb[..., 3] > 0.5
face = (alb[..., :3][cover]); TONE = np.median(face, 0)
rgb = alb[..., :3] * (0.45 + 0.55 * ao[..., :1])
rgb = mb["dilate"](rgb, cover, 10)


def save(a, path, q=88):
    im = bpy.data.images.new("out", a.shape[1], a.shape[0], alpha=a.shape[2] == 4); im.colorspace_settings.name = "sRGB"; im.alpha_mode = "STRAIGHT"
    px_ = np.ones((*a.shape[:2], 4), np.float32); px_[..., :a.shape[2]] = a
    im.pixels.foreach_set(px_.ravel())
    im.filepath_raw, im.file_format = path, "WEBP"
    im.save(quality=q)
    log(os.path.basename(path), os.path.getsize(path) // 1024, "KB")


save(mb["linear_to_srgb"](rgb), os.path.join(args.out, f"{args.id}_skin.webp"))


def picture(mat, size):
    """The colour and cover of a material's own picture, at a size."""
    im = next(n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image and "normal" not in n.image.name.lower())
    im = im.copy(); im.scale(*size)
    a = np.empty(size[0] * size[1] * 4, np.float32); im.pixels.foreach_get(a)
    return a.reshape(size[1], size[0], 4)


# One sheet for brows, lashes and an eye along the bottom, and hair above.
sheet = np.zeros((1024, 1024, 4), np.float32)
hp = picture(hair_m, (1024, 768)); g = hp[..., :3] @ np.array([0.3, 0.55, 0.15]); on = hp[..., 3] > 0.5
g = np.clip(g / max(1e-3, np.percentile(g[on], 60)) * 0.5, 0, 1)
sheet[256:] = np.stack([g, g, g, hp[..., 3]], -1)
sheet[:256, :512] = picture(brow_m, (512, 256)); sheet[:256, 512:768] = picture(lash_m, (256, 256)); sheet[:256, 768:] = picture(eye_m, (256, 256)); sheet[:256, 768:, 3] = 1
sheet[:256, :512, :3] = 0.5; sheet[:256, 512:768, :3] = 0.02
save(sheet, os.path.join(args.out, f"{args.id}_face.webp"), 86)
for o, (x, y, w_, h_) in ((hair_o, (0, 0.25, 1, 0.75)), (brow_o, (0, 0, 0.5, 0.25)), (lash_o, (0.5, 0, 0.25, 0.25)), (eye_o, (0.75, 0, 0.25, 0.25))):
    uv = o.data.uv_layers[0].data
    a = np.empty(len(uv) * 2, np.float32); uv.foreach_get("uv", a); a = a.reshape(-1, 2)
    print("UV", o.name, a.min(0), a.max(0))
    a = np.clip(a, 0.002, 0.998) * (w_, h_) + (x, y)
    uv.foreach_set("uv", a.astype(np.float32).ravel())
for o in bpy.data.objects:
    o.hide_render = False
# What is worn over the cloth presses it down.
over = cloth.mesh_tree([p.ob for _, p in parts if p.mat != "stitch"]); P, _ = arrays(px); nor = cloth.normals(px.data); E_ = cloth.links(px.data); push = np.zeros(len(P))
for i in range(len(P)):
    n = V3(nor[i]); h = over.ray_cast(V3(P[i]) + n * 0.0005, -n, 0.014)
    if h[0] is not None and abs(h[1].dot(n)) > 0.5:
        push[i] = min(0.016, h[3] + 0.0025)
for _ in range(2):
    near = push.copy(); np.maximum.at(near, E_[:, 0], push[E_[:, 1]] * 0.6); np.maximum.at(near, E_[:, 1], push[E_[:, 0]] * 0.6); push = near
# (Not at the neck, where the collar stands on its edge.)
push *= np.clip((np.linalg.norm(P - np.array(NC), axis=1) - 0.11) / 0.03, 0, 1)
mb["set_coords"](px, P - nor * push[:, None])
cloth.bake(px, fine, os.path.join(args.out, f"{args.id}_folds.webp"), 1024)
# Where the settled cloth has doubled over itself the picture turns away from the surface: lean those back. (Blue is how open each place is.)
from PIL import Image
at = os.path.join(args.out, f"{args.id}_folds.webp")
n_ = np.asarray(Image.open(at).convert("RGB")).astype(float) / 127.5 - 1
r_ = np.hypot(n_[..., 0], n_[..., 1])[..., None]; n_[..., :2] *= np.minimum(1, 0.75 / np.maximum(r_, 1e-3))
Image.fromarray(((n_ + 1) * 127.5).round().clip(0, 255).astype(np.uint8)).save(at, quality=90, method=6)
at_folds = at
log("folds baked")
bpy.data.objects.remove(fine, do_unlink=True)

# ------------------------------------------------------------------------------- hats and the like
if KIT in ("deck", "tech"):
    cap = (mb["build_cap"](body, None, (0.1, 0.1, 0.1)), "hat") if KIT == "deck" else (mb["build_headset"](body, None), "headset")
    ob = cap[0]
    if KIT == "deck":
        # Rounder, with its panels' seams and a button.
        sub = ob.modifiers.new("s", "SUBSURF"); sub.levels = 1; mb["apply_modifiers"](ob)
        P, _ = arrays(ob); z0 = np.percentile(P[:, 2], 25); P[:, 2] = np.where(P[:, 2] > z0, z0 + (P[:, 2] - z0) * 0.9, P[:, 2])
        # It has to clear the skull all round.
        Hv, Hf = arrays(skin); skull = BVHTree.FromPolygons([tuple(v) for v in Hv], Hf); c_ = V3((0, float(np.median(Hv[Hv[:, 2] > z0][:, 1])), z0 - 0.01))
        for i_, v in enumerate(P):
            d = V3(v) - c_; far = d.length; d.normalize()
            hit = skull.ray_cast(c_ + d * 0.4, -d, 0.4)
            if hit[0] is not None and v[2] > z0 - 0.02:
                P[i_] = c_ + d * max(far, (hit[0] - c_).length + 0.008)
        mb["set_coords"](ob, P)
        ob.data.materials.clear()
        parts.append(("hat", Part(ob, "cap", "head")))
        # No hair where the cap is.
        hv, hf = arrays(hair_o); WHOLE_HAIR = (hv, hf); zc = np.array([hv[list(f)].mean(0)[2] for f in hf]); only(hair_o, zc < z0 - 0.004)
        q = Lay([Part(ob, None, None)]); top = max((v.co for v in ob.data.vertices), key=lambda c: c.z).copy()
        for a in range(6):
            a = math.radians(30 + a * 60)
            q.strip("head", [q.drop((top.x + math.sin(a) * r, top.y - math.cos(a) * r, top.z + 0.1), (0, 0, -1), 0.3) for r in np.linspace(0.006, 0.094, 9)], 0.003, "dark", 0.0008)
        q.bolt("head", (top, V3((0, 0, 1))), 0.008, "dark")
        b_ = q.drop((0, top.y - 0.4, top.z - 0.045), (0, 1, 0), 0.5); q.block("head", b_, (0.032, 0.020, 0.003), "badge", sink=0.1, bevel=0.001)
        add(q.out, "hat")
    else:
        for i, m in enumerate(("paint", "dark")):
            c = ob.copy(); c.data = ob.data.copy(); bpy.context.scene.collection.objects.link(c)
            only(c, [p.material_index == i for p in c.data.polygons]); c.data.materials.clear()
            parts.append(("headset", Part(c, m, "head")))
        V, _ = arrays(ob); cup = V[V[:, 0] > V[:, 0].max() - 0.02].mean(0)
        mouth = V3((0.030, body.joint("joint-mouth")[1] - 0.030, body.joint("joint-mouth")[2] - 0.004)) if "joint-mouth" in body.groups else V3((0.03, cup[1] - 0.11, cup[2] - 0.065))
        add([hose("dark", "head", [V3(cup) + V3((0, -0.02, -0.02)), V3((cup[0] - 0.005, cup[1] - 0.06, cup[2] - 0.05)), mouth + V3((0.02, 0.004, 0))], 0.0026, 6, 14), tube("dark", "head", mouth + V3((0.022, 0.004, 0)), mouth, 0.006, 0.0075, 8)], "headset")
        bpy.data.objects.remove(ob, do_unlink=True)

# ------------------------------------------------------------------------------- light and wear on each point, weights, and out
exec(compile(open(os.path.join(HERE, "..", "soldier", "build.py")).read().split("# ------------------------------------------------------------------------------- shading per vertex")[1].split("# ------------------------------------------------------------------------------- materials")[0], "shade", "exec"))
occ = tree([px, skin, hair_o] + [p.ob for _, p in parts])  # noqa: F821
for _, p in parts:
    shade(p.ob, occ, 0.06)  # noqa: F821
shade(px, occ, 0.12)  # noqa: F821
for o in (skin, brow_o, lash_o, hair_o, eye_o):
    n = len(o.data.vertices); col = np.ones((n, 4), np.float32); col[:, 1] = 0
    if o is skin:
        hv, hf = WHOLE_HAIR or arrays(hair_o); ht = BVHTree.FromPolygons([tuple(v) for v in hv], hf); P, _ = arrays(o)
        brow_z = body.brow_top + 0.012
        for i, p in enumerate(P):
            if p[2] > NC.z + 0.03:
                q = ht.find_nearest(V3(p))
                col[i, 0] = 1 - min(1, max(0, (q[3] - 0.006) / 0.012)) if p[2] > brow_z or p[1] > body.joint("joint-l-eye")[1] + 0.075 else 0
            else:
                col[i, 0] = 0
    if o is hair_o:
        # Darker where it lies close to the head.
        P, _ = arrays(o); c = np.array(body.joint("joint-l-eye")); c[0] = 0; c[1] += 0.085; c[2] += 0.03
        r = np.linalg.norm(P - c, axis=1); col[:, 2] = np.clip((r - np.percentile(r, 5)) / max(1e-4, np.percentile(r, 75) - np.percentile(r, 5)), 0, 1)
    at = o.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT"); at.data.foreach_set("color", col.ravel()); o.data.color_attributes.active_color = at
log("shaded")
for _, p in parts:
    if p.bone in bones:
        mb["set_rigid"](p.ob, p.bone)
    else:
        mb["transfer_weights"](p.ob, px, bones)
zones = np.empty(len(px.data.polygons), np.int32); px.data.attributes["zone"].data.foreach_get("value", zones)
LOOK = dict(skin=(0.6, 0.4, 0.3), eye=(0.8, 0.8, 0.8), brow=(0.05, 0.04, 0.03), lash=(0.01, 0.01, 0.01), hair=me_["hue"], suit=(0.25, 0.1, 0.03), sewn=(0.25, 0.1, 0.03), vest=(0.05, 0.05, 0.06), pad=(0.05, 0.05, 0.05), web=(0.1, 0.1, 0.07), hide=(0.04, 0.035, 0.03),
            dark=(0.02, 0.02, 0.02), rubber=(0.02, 0.02, 0.02), steel=(0.5, 0.5, 0.5), paint=(0.5, 0.5, 0.45), glass=(0.01, 0.03, 0.05), lamp=(0.1, 0.6, 1), warn=(1, 0.4, 0.05), badge=(0.1, 0.2, 0.5), sash=(0.5, 0.05, 0.03), white=(0.7, 0.7, 0.7), cross=(0.5, 0.01, 0.01),
            bright=(0.6, 0.6, 0.5), gold=(0.6, 0.4, 0.08), navy=(0.02, 0.03, 0.08), cap=(0.03, 0.035, 0.05), stitch=(0.02, 0.02, 0.02))
MATS = {}


def material(n):
    if n not in MATS:
        m = MATS[n] = bpy.data.materials.new("x_" + n); m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*LOOK[n], 1)
    return MATS[n]


groups = {}
for name, p in parts:
    groups.setdefault(p.mat + ("-" + name if name in ("hat", "headset", "bands", "belt", "kit", "band", "tag") else ""), []).append(p.ob)
shell = {}
for i, n in ((ZSUIT, "suit"), (ZBOOT, "hide"), (ZGLOVE, "hide")):
    if (zones == i).any():
        c = px.copy(); c.data = px.data.copy(); bpy.context.scene.collection.objects.link(c); only(c, zones == i); shell.setdefault(n, []).append(c)
bpy.data.objects.remove(px, do_unlink=True)
for n, obs in shell.items():
    groups[n] = obs + groups.get(n, [])
groups.update(skin=[skin], brow=[brow_o], lash=[lash_o], hair=[hair_o], eye=[eye_o])
for o in list(bpy.data.objects):
    if o.type == "MESH" and not any(o in g for g in groups.values()):
        bpy.data.objects.remove(o, do_unlink=True)
final = []
for n, obs in groups.items():
    for o in obs:
        o.data.materials.clear(); o.data.materials.append(material(n.split("-")[0])); o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
        for a in ("zone", "was"):
            if a in o.data.attributes:
                o.data.attributes.remove(o.data.attributes[a])
        # Only the layout that is used.
        want = "atlas" if n == "skin" else None
        for l in list(o.data.uv_layers):
            if (want and l.name != want) or n.split("-")[0] not in ("suit", "skin", "hair", "brow", "lash", "eye"):
                o.data.uv_layers.remove(l)
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    o = obs[0]; o.name = o.data.name = n
    for g in list(o.vertex_groups):
        if g.name not in bones:
            o.vertex_groups.remove(g)
    for p in o.data.polygons:
        p.use_smooth = True
    o.parent, o.matrix_parent_inverse = arm, Matrix()
    o.modifiers.clear(); o.modifiers.new("Armature", "ARMATURE").object = arm
    final.append(o)
arm.name = "crew"; arm.data.name = "crew_rig"
count = {o.name: mb["tri_count"](o) for o in final}
log("TRIS", sum(count.values()), count)
clips = anim.make_clips(arm, [o for o in final if o.name in ("skin", "suit", "hide", "dark")])
tall = max(arrays(o)[0][:, 2].max() for o in final)

if args.preview:
    sc = bpy.context.scene
    os.makedirs(args.preview, exist_ok=True)
    for n in ("hair", "brow", "lash", "eye"):
        m = MATS[n]; nt = m.node_tree; t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(os.path.join(args.out, f"{args.id}_face.webp")); p = nt.nodes["Principled BSDF"]
        if n == "eye":
            nt.links.new(t.outputs["Color"], p.inputs["Base Color"]); p.inputs["Roughness"].default_value = 0.1
        else:
            nt.links.new(t.outputs["Alpha"], p.inputs["Alpha"])
            if n == "hair":
                x = nt.nodes.new("ShaderNodeMix"); x.data_type, x.blend_type = "RGBA", "MULTIPLY"; x.inputs["Factor"].default_value = 1; x.inputs["A"].default_value = (*[c * 2 for c in me_["hue"]], 1); nt.links.new(t.outputs["Color"], x.inputs["B"]); nt.links.new(x.outputs["Result"], p.inputs["Base Color"])
    m = MATS["skin"]; nt = m.node_tree; t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(os.path.join(args.out, f"{args.id}_skin.webp")); nt.links.new(t.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    sc.render.engine = "CYCLES"; sc.cycles.samples, sc.cycles.use_denoising = 24, True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.25, 0.27, 0.3, 1)
    for loc, e, sz in (((1.6, -2.4, 2.6), 120, 0.8), ((-2.2, 1.6, 2.2), 120, 0.6)):
        ld = bpy.data.lights.new("l", "AREA"); ld.energy, ld.size = e, sz; lo = bpy.data.objects.new("l", ld); sc.collection.objects.link(lo); lo.location = loc; lo.rotation_euler = (V3((0, 0, 1.2)) - V3(loc)).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 70
    ez = float(body.joint("joint-l-eye")[2])
    for tag, at, frm, wh in (("full", (0, 0, 0.92), (1.3, -5.0, 1.3), (420, 840)), ("back", (0, 0, 0.92), (-2.2, 4.7, 1.5), (420, 840)), ("bust", (0, 0, ez - 0.13), (0.45, -1.55, ez), (720, 840)), ("face", (0, -0.03, ez - 0.02), (0.12, -0.72, ez), (720, 840))):
        cam.location = frm; cam.rotation_euler = (V3(at) - V3(frm)).to_track_quat("-Z", "Y").to_euler(); sc.render.resolution_x, sc.render.resolution_y = wh
        sc.render.image_settings.file_format = "PNG"; sc.render.filepath = os.path.join(args.preview, f"{args.id}_{tag}.png"); bpy.ops.render.render(write_still=True)
    log("previewed")
if args.blend:
    nt = MATS["suit"].node_tree; t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(os.path.abspath(at_folds)); t.image.colorspace_settings.name = "Non-Color"; t.image.pack()
    n_ = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(t.outputs["Color"], n_.inputs["Color"]); nt.links.new(n_.outputs["Normal"], nt.nodes["Principled BSDF"].inputs["Normal"])
    sc = bpy.context.scene; sc["neck"] = list(NC); sc["neck_r"] = [nf["rx"], nf["ry"]]
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend)); log("SAVED", args.blend)
if args.no_export:
    sys.exit(0)
raw = os.path.join(args.out, args.id + ".raw.glb")
for o in bpy.data.objects:
    o.select_set(o is arm or o in final)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=raw, export_format="GLB", use_selection=True, export_apply=False, export_texcoords=True, export_normals=True, export_materials="EXPORT", export_image_format="NONE", export_vertex_color="ACTIVE", export_all_vertex_colors=False,
                          export_skins=True, export_all_influences=False, export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True, export_optimize_animation_size=True, export_rest_position_armature=True, export_yup=True,
                          export_extras=True, export_morph=True, export_morph_normal=False, export_morph_animation=False)
gl, chunks = mb["read_glb"](raw)
for m in gl["meshes"]:
    m["name"] = m["name"].split(".")[0]
gl["scenes"][0].setdefault("extras", {})["crew"] = {"seed": me_["seed"], "outfit": KIT, "sex": me_["sex"], "helmet": False, "suitColor": [0.2, 0.2, 0.2], "tris": sum(count.values()), "bones": len(bones), "tall": round(float(tall), 3), "tone": [round(float(c), 4) for c in TONE], "hair": me_["hue"]}
mb["write_glb"](raw, gl, chunks)
gp = mb["find_gltfpack"]()
assert gp, "gltfpack not found"
to = os.path.join(args.out, args.id + ".glb")
subprocess.run([gp, "-i", raw, "-o", to, "-c", "-kn", "-km", "-ke", "-kv", "-vp", "14", "-vtf", "-vn", "8", "-vc", "8", "-ar", "12", "-af", "30"], check=True)
os.remove(raw)
log("WROTE", to, os.path.getsize(to) // 1024, "KB")
