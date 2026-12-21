"""Full-body game crew character: MPFB human -> low-poly skinned GLB with one baked texture atlas.

Usage (headless, MPFB must be enabled in the user profile, so never pass --factory-startup):
  blender -b --python tools/characters/fullbody/make_body.py -- --seed 3 --outfit pilot --helmet off \
      --out apps/web/src/assets/crew/pilot_a.glb [--sex male|female] [--headwear cap|headset] [--suit white]
      [--tex 512] [--debug-dir DIR]
  outfits: pilot | medic | deckcrew | patient (= undersuit)

Pipeline
  1. MPFB human (seeded face/body as in the portrait pipeline) with the low-poly MakeHuman proxy
     (male1591 / female1605, ~3.1k tris), low-poly eyes and the 'game_engine' rig.
  2. Fingers are posed into a relaxed curl and frozen into the mesh, finger bones are removed
     (weights merged into the hands) -> 23 bones; the hands are then decimated to 40 %.
  3. The proxy itself becomes the outfit: faces are zoned (skin / suit / glove / boot), smoothed and
     pushed out along the normals (a fitted full-body shell with cuffs, collar, boots and gloves).
  4. Accessories are built hi-res (pilot suit kit, helmet from portraits/gear.py, MakeHuman hair cards)
     and turned into low-poly hulls (voxel remesh + decimate); deck crew get a cap or ear defenders and
     reflective stripes, medics red-cross decals and arm bands.
  5. One UV atlas for everything; Cycles bakes base colour (direct procedural / MakeHuman materials,
     selected-to-active from the hi-res accessories, eyebrows/lashes as an overlay) x ambient occlusion.
  6. Procedural animation clips (anim.py): idle, walk, talk, lie.
  7. GLB export: meshes 'body' (material 'crew') and 'suit' (material 'suit', tintable: the suit is baked
     near-white and its default colour is the material's baseColorFactor).
  8. Post-processing: suit default colour patched into the GLB, metadata in scenes[0].extras.crew, then
     gltfpack -c (quantisation + EXT_meshopt_compression; textures stay WebP). The starter set is built by
     build_crew.sh.
"""
import argparse
import json
import math
import os
import random
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector, noise
from mathutils.bvhtree import BVHTree

from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.locationservice import LocationService
from bl_ext.blender_org.mpfb.services.objectservice import ObjectService

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "portraits"))
import gear  # noqa: E402  (portrait pipeline: procedural pilot kit, helmet, materials)
import spec as specmod  # noqa: E402
from rigpose import RigData, qaxis  # noqa: E402
import anim  # noqa: E402

T0 = time.time()
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--seed", type=int, required=True)
ap.add_argument("--outfit", choices=["pilot", "medic", "deckcrew", "patient", "undersuit"], default="pilot",
                help="patient = undersuit (pilot undersuit, no gear)")
ap.add_argument("--helmet", choices=["auto", "on", "off"], default="auto")
ap.add_argument("--sex", choices=["male", "female"], default=None)
ap.add_argument("--headwear", choices=["auto", "cap", "headset"], default="auto", help="deck crew only")
ap.add_argument("--suit", default=None, help="default suit colour name (see spec.SUIT_DEFAULT), e.g. white")
ap.add_argument("--out", required=True, help="output .glb")
ap.add_argument("--tex", type=int, default=512)
ap.add_argument("--samples", type=int, default=24, help="bake anti-aliasing samples")
ap.add_argument("--debug-dir", default=None, help="write intermediate renders/blend here")
ap.add_argument("--cpu", action="store_true")
args = ap.parse_args(argv)
if args.outfit == "patient":
    args.outfit = "undersuit"

DATA_TARGETS = os.path.join(LocationService.get_mpfb_data("targets"), "target.json")
USER_DATA = LocationService.get_user_data()

ZSKIN, ZSUIT, ZGLOVE, ZBOOT, ZACC = 0, 1, 2, 3, 4   # face zones (ZACC = accessories, never tinted)

OUTFITS = {
    # neck: skin/suit boundary along the neck axis (m, + towards the head)
    "pilot":     dict(neck=-0.006, gloves=True, boot_top=0.30, t_suit=0.014, t_glove=0.004, t_boot=0.011,
                      fold=0.004, cuff=0.005, collar=0.0, base=0.86, accent=0.30, quilt=True),
    "medic":     dict(neck=-0.028, gloves=False, boot_top=0.095, t_suit=0.008, t_glove=0.0, t_boot=0.008,
                      fold=0.003, cuff=0.003, collar=0.007, base=0.90, accent=0.86, quilt=False),
    "deckcrew":  dict(neck=-0.020, gloves=True, boot_top=0.21, t_suit=0.011, t_glove=0.004, t_boot=0.011,
                      fold=0.004, cuff=0.004, collar=0.008, base=0.88, accent=0.55, quilt=False),
    "undersuit": dict(neck=-0.034, gloves=False, boot_top=0.075, t_suit=0.0035, t_glove=0.0, t_boot=0.004,
                      fold=0.0012, cuff=0.0015, collar=0.002, base=0.88, accent=0.80, quilt=False),
}
OF = OUTFITS[args.outfit]


def log(*a):
    print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


# =========================================================================== helpers
def mesh_arrays(ob):
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    mw = np.array(ob.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3], [tuple(p.vertices) for p in me.polygons]


def set_coords(ob, V):
    mw = np.array(ob.matrix_world.inverted())
    loc = np.asarray(V) @ mw[:3, :3].T + mw[:3, 3]
    ob.data.vertices.foreach_set("co", loc.astype(np.float32).ravel())
    ob.data.update()


def obj_from_mesh(name, me):
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def evaluated_copy(objs, name):
    """Join evaluated (modifiers applied) copies of objs into one world-space mesh object."""
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new()
    for o in objs:
        oe = o.evaluated_get(dg)
        me = oe.to_mesh()
        me.transform(o.matrix_world)
        bm.from_mesh(me)
        oe.to_mesh_clear()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return obj_from_mesh(name, me)


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def decimate_to(ob, target):
    n = tri_count(ob)
    if n > target:
        d = ob.modifiers.new("dec", "DECIMATE")
        d.ratio = target / n
        d.use_collapse_triangulate = True
        apply_modifiers(ob)


def lowpoly_hull(objs, name, voxel, target, extra=None, keep=None):
    """Voxel-remesh the union of objs (+ optional closed 'extra' volume objects) into a single closed
    surface, optionally keep only faces passing keep(centroid, normal), then decimate to `target` tris."""
    src = evaluated_copy(list(objs) + list(extra or []), name)
    rm = src.modifiers.new("remesh", "REMESH")
    rm.mode = "VOXEL"
    rm.voxel_size = voxel
    rm.adaptivity = 0.0
    apply_modifiers(src)
    if keep is not None:
        bm = bmesh.new()
        bm.from_mesh(src.data)
        dead = [f for f in bm.faces if not keep(f.calc_center_median(), f.normal)]
        bmesh.ops.delete(bm, geom=dead, context="FACES")
        # drop tiny disconnected crumbs
        bm.faces.ensure_lookup_table()
        seen, islands = set(), []
        for f in bm.faces:
            if f.index in seen:
                continue
            stack, isl = [f], []
            seen.add(f.index)
            while stack:
                g = stack.pop()
                isl.append(g)
                for e in g.edges:
                    for h in e.link_faces:
                        if h.index not in seen:
                            seen.add(h.index)
                            stack.append(h)
            islands.append(isl)
        if islands:
            big = max(len(i) for i in islands)
            crumbs = [f for isl in islands if len(isl) < max(40, big * 0.03) for f in isl]
            bmesh.ops.delete(bm, geom=crumbs, context="FACES")
        bm.to_mesh(src.data)
        bm.free()
    decimate_to(src, target)
    for p in src.data.polygons:
        p.use_smooth = True
    return src


def link_set(objs, visible=True):
    for o in objs:
        o.hide_render = not visible
        o.hide_viewport = False


# =========================================================================== human
def build_human(spec, helmet):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    hi = HumanService._create_default_human_info_dict()
    hi["name"] = "crew"
    hi["phenotype"] = spec["phenotype"]
    hi["targets"] = spec["targets"]
    hi["proxy"] = "female1605/female1605.proxy" if spec["sex"] == "female" else "male1591/male1591.proxy"
    hi["rig"] = "game_engine"
    hi["eyes"] = "low-poly/low-poly.mhclo"
    hi["eyebrows"] = f"{spec['eyebrows']}/{spec['eyebrows']}.mhclo"
    hi["eyelashes"] = f"{spec['eyelashes']}/{spec['eyelashes']}.mhclo"
    hi["hair"] = "" if helmet else f"{spec['hair']}/{spec['hair']}.mhclo"
    hi["skin_mhmat"] = f"{spec['skin']}/{spec['skin']}.mhmat"
    hi["skin_material_type"] = "ENHANCED_SSS"
    hi["eyes_material_type"] = "MAKESKIN"
    ds = HumanService.get_default_deserialization_settings()
    ds["subdiv_levels"] = 0
    basemesh = HumanService.deserialize_from_dict(hi, ds)
    by = {}
    for o in bpy.data.objects:
        by.setdefault(ObjectService.get_object_type(o) if o.type == "MESH" else o.type, []).append(o)
    log("OBJECTS", {k: [o.name for o in v] for k, v in by.items()})
    return basemesh, by


def setup_skin(mat, spec):
    """Skin tone as in the portrait pipeline: HSV after the texture mix inside the (per-character) group."""
    grp = next(n for n in mat.node_tree.nodes if n.type == "GROUP")
    gt = grp.node_tree
    mix = gt.nodes["Mix"]
    bc = gt.nodes["Bright/Contrast"]
    hsv = gt.nodes.new("ShaderNodeHueSaturation")
    hsv.inputs["Hue"].default_value = 0.5 + spec["skin_hue"]
    hsv.inputs["Saturation"].default_value = spec["skin_sat"]
    img = gt.nodes["DiffuseTexture"].image
    px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    rgb = px.reshape(-1, 4)[::5, :3]
    rgb = rgb[rgb.sum(1) > 0.03]
    tex_lum = float(np.median(rgb, 0) @ np.array([0.2126, 0.7152, 0.0722]))
    hsv.inputs["Value"].default_value = spec["skin_target_lum"] / max(tex_lum, 0.05)
    gt.links.new(mix.outputs[0], hsv.inputs["Color"])
    gt.links.new(hsv.outputs[0], bc.inputs["Color"])
    if "colorMixInStrength" in grp.inputs:
        grp.inputs["colorMixInStrength"].default_value = 0.0


def setup_eyes(eyes, tex_name):
    mat = eyes.material_slots[0].material
    path = os.path.join(USER_DATA, "eyes", "materials", f"{tex_name}_eye.png")
    for n in mat.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image is not None and "eye" in n.image.name.lower():
            n.image = bpy.data.images.load(path, check_existing=True)


# =========================================================================== fingers / bones
FINGERS = ("index", "middle", "ring", "pinky", "thumb")


def curl_fingers(arm, meshes):
    """Pose the finger bones into a relaxed curl and freeze the result into the meshes' rest shape."""
    rig = RigData(arm)
    rrel = {}
    curl = {"01": 14, "02": 32, "03": 22}
    for side, s in (("l", 1), ("r", -1)):
        f = rig.dir(f"middle_01_{side}")
        thumbside = (rig.head(f"index_01_{side}") - rig.head(f"pinky_01_{side}")).normalized()
        palm = (f.cross(thumbside) * s).normalized()
        for fi in ("index", "middle", "ring", "pinky"):
            for j, deg in curl.items():
                n = f"{fi}_{j}_{side}"
                ax = rig.dir(n).cross(palm)
                rrel[n] = qaxis(ax, deg * (0.85 if fi == "index" else 1.0 + (0.15 if fi == "pinky" else 0)))
        for j, deg in (("01", 6), ("02", 10), ("03", 12)):
            n = f"thumb_{j}_{side}"
            rrel[n] = qaxis(rig.dir(n).cross(palm), deg)
    rig.apply(rrel)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    for ob in meshes:
        oe = ob.evaluated_get(dg)
        me = oe.to_mesh()
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get("co", co)
        oe.to_mesh_clear()
        if len(co) == len(ob.data.vertices) * 3:
            ob.data.vertices.foreach_set("co", co.astype(np.float32))
            ob.data.update()
    rig.apply({})
    bpy.context.view_layer.update()


def prune_bones(arm, meshes):
    """Merge finger weights into the hands and delete the finger bones."""
    dead = [b.name for b in arm.data.bones if b.name.split("_")[0] in FINGERS]
    for ob in meshes:
        vgs = ob.vertex_groups
        for side in ("l", "r"):
            hand = vgs.get(f"hand_{side}") or vgs.new(name=f"hand_{side}")
            idx = {vgs[n].index for n in dead if n.endswith("_" + side) and n in vgs}
            if not idx:
                continue
            for v in ob.data.vertices:
                w = sum(g.weight for g in v.groups if g.group in idx)
                if w > 0:
                    hand.add([v.index], w, "ADD")
        for n in dead:
            if n in vgs:
                vgs.remove(vgs[n])
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for n in dead:
        arm.data.edit_bones.remove(arm.data.edit_bones[n])
    bpy.ops.object.mode_set(mode="OBJECT")
    log("BONES", len(arm.data.bones), [b.name for b in arm.data.bones])


def bone_names(arm):
    return [b.name for b in arm.data.bones]


def set_rigid(ob, bone):
    for vg in list(ob.vertex_groups):
        ob.vertex_groups.remove(vg)
    ob.vertex_groups.new(name=bone).add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")


def transfer_weights(dst, src, bones):
    """Copy skin weights from src (nearest face, interpolated) onto dst."""
    for vg in list(dst.vertex_groups):
        dst.vertex_groups.remove(vg)
    for b in bones:
        if b in src.vertex_groups:
            dst.vertex_groups.new(name=b)
    m = dst.modifiers.new("dt", "DATA_TRANSFER")
    m.object = src
    m.use_vert_data = True
    m.data_types_verts = {"VGROUP_WEIGHTS"}
    m.vert_mapping = "POLYINTERP_NEAREST"
    m.layers_vgroup_select_src = "ALL"
    m.layers_vgroup_select_dst = "NAME"
    apply_modifiers(dst)


# =========================================================================== outfit shell on the proxy
def taubin(V, F, free, iters, lam=0.5, mu=-0.53):
    n = len(V)
    rows, cols = [], []
    for f in F:
        k = len(f)
        for i in range(k):
            rows += [f[i], f[(i + 1) % k]]
            cols += [f[(i + 1) % k], f[i]]
    key = np.unique(np.array(rows) * n + np.array(cols))
    rows, cols = key // n, key % n
    deg = np.maximum(np.bincount(rows, minlength=n), 1).astype(float)
    V = V.copy()
    w = free.astype(float)[:, None] if free.dtype == bool else free[:, None]
    for _ in range(iters):
        for f in (lam, mu):
            avg = np.zeros_like(V)
            np.add.at(avg, rows, V[cols])
            avg /= deg[:, None]
            V += f * w * (avg - V)
    return V


def zone_faces(V, F, body, nf):
    C, a = np.asarray(nf["C"]), np.asarray(nf["a"])
    zones = np.full(len(F), ZSUIT, int)
    wrist = {s: body.joint(f"joint-{s}-hand") for s in "lr"}
    elbow = {s: body.joint(f"joint-{s}-elbow") for s in "lr"}
    for i, f in enumerate(F):
        c = V[list(f)].mean(0)
        if (c - C) @ a > OF["neck"]:
            zones[i] = ZSKIN
            continue
        side = "l" if c[0] > 0 else "r"
        d = wrist[side] - elbow[side]
        d /= np.linalg.norm(d)
        if (c - wrist[side]) @ d > -0.012 and np.linalg.norm(c - wrist[side]) < 0.24:
            zones[i] = ZGLOVE if OF["gloves"] else ZSKIN
            continue
        if c[2] < OF["boot_top"]:
            zones[i] = ZBOOT
    return zones


def build_outfit_shell(px, body, nf):
    """Turn the proxy into the clothed game body: smooth + inflate the non-skin zones."""
    V, F = mesh_arrays(px)
    zones = zone_faces(V, F, body, nf)
    n = len(V)
    th = {ZSKIN: 0.0, ZSUIT: OF["t_suit"], ZGLOVE: OF["t_glove"], ZBOOT: OF["t_boot"]}
    vz = [set() for _ in range(n)]
    for f, z in zip(F, zones):
        for v in f:
            vz[v].add(int(z))
    thick = np.zeros(n)
    free = np.zeros(n)
    for v in range(n):
        zs = vz[v]
        if not zs:
            continue
        thick[v] = np.mean([th[z] for z in zs])
        if ZSKIN in zs:
            free[v] = 0.0
            if len(zs) > 1:   # neckline / sleeve end at bare hands: collar
                thick[v] = max(th[z] for z in zs) + OF["collar"]
        else:
            free[v] = 1.0
            if ZSUIT in zs and len(zs) > 1:      # cuff where glove / boot meets the suit
                thick[v] = max(th[z] for z in zs) + OF["cuff"]
    # smooth anatomy away under clothes (more on the boots: no toes)
    Vs = taubin(V, F, free, 10)
    boot_v = np.array([ZBOOT in zs and ZSKIN not in zs for zs in vz])
    Vs = taubin(Vs, F, (boot_v & (Vs[:, 2] < 0.12)).astype(float), 12)
    N = gear.vertex_normals(Vs, F)
    # rounded toe box: extra thickness towards the toes, fading out up the foot
    bv0 = np.array([ZBOOT in zs for zs in vz])
    for sgn in (1, -1):
        sel = bv0 & (Vs[:, 2] < 0.10) & (Vs[:, 0] * sgn > 0)
        if sel.sum() < 4:
            continue
        yh, yt = Vs[sel, 1].max(), Vs[sel, 1].min()
        t = np.clip((yh - Vs[:, 1]) / max(1e-4, yh - yt), 0, 1)
        f = np.clip((t - 0.45) / 0.35, 0, 1)
        f = f * f * (3 - 2 * f) * np.clip(1 - Vs[:, 2] / 0.10, 0, 1)
        thick = thick + np.where(sel, OF["t_boot"] * 0.9 * f, 0.0)
    fold = np.array([noise.noise(Vector(p * 7.0)) + 0.5 * noise.noise(Vector(p * 17.0 + 3.3)) for p in Vs])
    suitish = np.array([(ZSUIT in zs) and (ZSKIN not in zs) for zs in vz])
    thick = thick + OF["fold"] * fold * suitish
    V2 = Vs + N * thick[:, None]
    # boots: flat sole on the ground, slightly raised toe box
    bv = np.array([ZBOOT in zs for zs in vz])
    V2[bv, 2] = np.maximum(V2[bv, 2], 0.0)
    set_coords(px, V2)
    # zone attribute + bake materials by zone
    attr = px.data.attributes.new("zone", "INT", "FACE")
    attr.data.foreach_set("value", zones.astype(np.int32))
    log("ZONES", {int(z): int((zones == z).sum()) for z in np.unique(zones)})
    return zones


def decimate_hands(px, body, keep):
    """The proxy's hands (curled fingers) are ~1/3 of its faces but a few pixels on screen: collapse them to
    `keep` of their triangles (only vertices whose faces are all hand faces move, so the cuff seam stays)."""
    V, F = mesh_arrays(px)
    wrist = {s: body.joint(f"joint-{s}-hand") for s in "lr"}
    elbow = {s: body.joint(f"joint-{s}-elbow") for s in "lr"}
    hand_f = np.zeros(len(F), bool)
    for i, f in enumerate(F):
        c = V[list(f)].mean(0)
        sd = "l" if c[0] > 0 else "r"
        d = wrist[sd] - elbow[sd]
        d /= np.linalg.norm(d)
        hand_f[i] = (c - wrist[sd]) @ d > 0.02 and np.linalg.norm(c - wrist[sd]) < 0.24
    inner = np.ones(len(V), bool)
    for f, h in zip(F, hand_f):
        if not h:
            inner[list(f)] = False
    idx = np.nonzero(inner)[0].tolist()
    if not idx:
        return np.asarray([a.value for a in px.data.attributes["zone"].data])
    hand_tris = sum(len(f) - 2 for f, h in zip(F, hand_f) if h)
    total = tri_count(px)
    vg = px.vertex_groups.new(name="__handdec")
    vg.add(idx, 1.0, "REPLACE")
    d = px.modifiers.new("handdec", "DECIMATE")
    d.ratio = (total - hand_tris * (1 - keep)) / total
    d.vertex_group = vg.name
    d.use_collapse_triangulate = False
    arm_mods = [(m, m.show_viewport) for m in px.modifiers if m.type == "ARMATURE"]
    for m, _ in arm_mods:
        m.show_viewport = False
    # apply only the decimate modifier (keep the armature modifier on the object)
    bpy.context.view_layer.objects.active = px
    bpy.ops.object.modifier_apply(modifier=d.name)
    for m, sv in arm_mods:
        m.show_viewport = sv
    px.vertex_groups.remove(px.vertex_groups["__handdec"])
    z = np.empty(len(px.data.polygons), np.int32)
    px.data.attributes["zone"].data.foreach_get("value", z)
    log("HANDS decimated", total, "->", tri_count(px), "tris")
    return z


# =========================================================================== materials for baking
def mat_glove(name, base):
    return gear.mat_simple(name, base, 0.5, spec=0.4, noise_rough=0.2)


def mat_suit_full(name, lm, outfit):
    """Full-body suit albedo in greys (the GLB material multiplies it by the tint colour).

    Object space == world space (rest pose). lm = landmarks from the rig: neck (ring centre), hip_z, knees,
    elbows. Panels: quilted yoke (pilot), knee pads, belt, centre zip, side seams, thigh pockets / chest
    pockets, compression side panels (undersuit)."""
    base, acc = OF["base"], OF["accent"]
    m = bpy.data.materials.new(name)
    nb = gear.NB(m)
    x, y, z, tc = nb.xyz()
    co = tc.outputs["Object"]
    ns = nb.node("ShaderNodeSeparateXYZ")
    nb.set(ns.inputs[0], tc.outputs["Normal"])
    nx, ny, nz_ = ns.outputs[0], ns.outputs[1], ns.outputs[2]
    ax = nb.math("ABSOLUTE", x)
    cz, hz = float(lm["neck"][2]), float(lm["hip_z"])
    lt, gt_, mul, mx_ = (lambda a, b: nb.math("LESS_THAN", a, b)), (lambda a, b: nb.math("GREATER_THAN", a, b)), \
        (lambda a, b: nb.math("MULTIPLY", a, b)), (lambda a, b: nb.math("MAXIMUM", a, b))

    def absd(a, v):
        return nb.math("ABSOLUTE", nb.math("SUBTRACT", a, v))

    def line(a, v, w):
        return lt(absd(a, v), w)
    dark = []    # (mask, value) applied in order
    # side seams: where the surface normal turns sideways (arms, legs, torso)
    seams = lt(nb.math("ABSOLUTE", ny), 0.05)
    # centre front zip (belt -> collar)
    zip_ = mul(mul(lt(ax, 0.0035), lt(y, 0.0)), mul(gt_(z, hz + 0.02), lt(z, cz - 0.02)))
    belt = mul(gt_(z, hz + 0.07), lt(z, hz + 0.115))
    # knee pads: ellipsoid regions in front of the knees
    knees = None
    for k in lm["knees"]:
        dx, dz = absd(x, float(k[0])), absd(z, float(k[2]) + 0.01)
        e = nb.math("ADD", mul(nb.math("POWER", nb.math("DIVIDE", dx, 0.062), 2.0), 1.0),
                    nb.math("POWER", nb.math("DIVIDE", dz, 0.075), 2.0))
        kp = mul(lt(e, 1.0), lt(y, float(k[1]) - 0.01))
        knees = kp if knees is None else mx_(knees, kp)
    # thigh cargo pockets on the outer thighs
    pz0, pz1 = float(lm["knees"][0][2]) + 0.12, float(lm["knees"][0][2]) + 0.29
    pocket = mul(mul(gt_(z, pz0), lt(z, pz1)), gt_(nb.math("ABSOLUTE", nx), 0.55))
    pocket = mul(pocket, lt(z, hz))
    p_edge = mul(mul(gt_(nb.math("ABSOLUTE", nx), 0.55), lt(z, hz)),
                 mx_(line(z, pz0, 0.004), line(z, pz1, 0.004)))
    # chest pockets (medic / deck crew)
    chest = mul(mul(gt_(ax, 0.045), lt(ax, 0.125)), mul(gt_(z, cz - 0.27), lt(z, cz - 0.15)))
    chest = mul(chest, lt(y, 0.0))
    col = (base, base, base)
    if outfit == "pilot":
        yoke = nb.math("SUBTRACT", z, nb.math("MULTIPLY_ADD", ax, 0.35, cz - 0.12))
        above = gt_(yoke, 0.0)
        u = nb.math("SUBTRACT", nb.math("ADD", x, z), y)
        v = nb.math("ADD", nb.math("SUBTRACT", x, z), y)
        k_ = 2 * math.pi / 0.06
        q = nb.math("MINIMUM", nb.math("ABSOLUTE", nb.math("SINE", mul(u, k_))),
                    nb.math("ABSOLUTE", nb.math("SINE", mul(v, k_))))
        quilt = mul(above, lt(q, 0.12))
        dark += [(above, acc), (quilt, acc * 0.7), (line(yoke, 0.0, 0.003), acc * 0.5), (knees, acc),
                 (pocket, base * 0.82), (p_edge, acc * 0.8), (belt, acc * 0.9), (zip_, acc * 0.6),
                 (seams, base * 0.6)]
    elif outfit == "medic":
        dark += [(chest, base * 0.93), (mx_(line(z, cz - 0.27, 0.003), line(z, cz - 0.15, 0.003)), base * 0.75),
                 (belt, base * 0.8), (zip_, base * 0.55), (seams, base * 0.75), (p_edge, base * 0.75)]
    elif outfit == "deckcrew":
        dark += [(knees, acc), (pocket, base * 0.85), (p_edge, acc * 0.8), (chest, base * 0.88),
                 (belt, acc * 0.7), (zip_, acc * 0.6), (seams, base * 0.6)]
    else:   # undersuit: compression side panels + seams
        side = mul(gt_(nb.math("ABSOLUTE", nx), 0.62), lt(z, cz - 0.06))
        dark += [(side, acc * 0.62), (line(nb.math("ABSOLUTE", nx), 0.62, 0.05), acc * 0.45),
                 (zip_, base * 0.6), (seams, base * 0.7)]
    for msk, val in dark:
        col = nb.mix(msk, col, (val, val, val))
    mott = nb.node("ShaderNodeTexNoise", Scale=9.0, Detail=5.0, Roughness=0.55)
    nb.set(mott.inputs["Vector"], co)
    col = nb.mix(nb.math("MULTIPLY", mott.outputs["Fac"], 0.16), col, (0.15, 0.15, 0.15))
    nb.bsdf(**{"Base Color": col, "Roughness": 0.7})
    return m


def mat_hair(name, colour, grey):
    c = Vector(colour).lerp(Vector((0.35, 0.34, 0.33)), min(1.0, grey))
    m = bpy.data.materials.new(name)
    nb = gear.NB(m)
    x, y, z, tc = nb.xyz()
    # streaky strands: anisotropic noise (stretched along Z / back-to-front), darker in the depths
    mp = nb.node("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (90.0, 30.0, 6.0)
    nb.set(mp.inputs["Vector"], tc.outputs["Object"])
    nz = nb.node("ShaderNodeTexNoise", Detail=6.0, Roughness=0.6)
    nb.set(nz.inputs["Vector"], mp.outputs["Vector"])
    f = nb.math("MULTIPLY_ADD", nz.outputs["Fac"], 0.9, 0.55)
    col = nb.mix(1.0, tuple(c), tuple(c))
    mul = nb.node("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    nb.set(mul.inputs["Factor"], 1.0)
    nb.set(mul.inputs["A"], col)
    nb.set(mul.inputs["B"], nb.node("ShaderNodeCombineColor", Red=f, Green=f, Blue=f).outputs[0])
    nb.bsdf(**{"Base Color": mul.outputs["Result"], "Roughness": 0.6})
    return m


def emission_rewire(mat, mode="color"):
    """Replace every Principled BSDF (also inside groups) by an emission of its base colour, so an EMIT
    bake yields albedo. mode='alpha_premul' / 'alpha' for overlay passes (brows/lashes)."""
    def fix_tree(nt, seen):
        if nt is None or nt.name in seen:
            return
        seen.add(nt.name)
        for node in list(nt.nodes):
            if node.type == "GROUP":
                fix_tree(node.node_tree, seen)
            if node.type != "BSDF_PRINCIPLED":
                continue
            em = nt.nodes.new("ShaderNodeEmission")
            em.inputs["Strength"].default_value = 1.0
            bc = node.inputs["Base Color"]
            al = node.inputs["Alpha"]
            src_c = bc.links[0].from_socket if bc.is_linked else None
            src_a = al.links[0].from_socket if al.is_linked else None
            if mode == "color":
                if src_c is not None:
                    nt.links.new(src_c, em.inputs["Color"])
                else:
                    em.inputs["Color"].default_value = bc.default_value
            else:
                av = src_a
                if av is None:
                    mth = nt.nodes.new("ShaderNodeValue")
                    mth.outputs[0].default_value = al.default_value
                    av = mth.outputs[0]
                if mode == "alpha":
                    nt.links.new(av, em.inputs["Color"])
                else:
                    mix = nt.nodes.new("ShaderNodeMix")
                    mix.data_type = "RGBA"
                    mix.inputs["A"].default_value = (0, 0, 0, 1)
                    nt.links.new(av, mix.inputs["Factor"])
                    if src_c is not None:
                        nt.links.new(src_c, mix.inputs["B"])
                    else:
                        mix.inputs["B"].default_value = bc.default_value
                    nt.links.new(mix.outputs["Result"], em.inputs["Color"])
            for l in list(node.outputs["BSDF"].links):
                nt.links.new(em.outputs["Emission"], l.to_socket)
    fix_tree(mat.node_tree, set())
    # Mix shaders with Transparent would dim the emission: bypass them for overlay/colour passes
    nt = mat.node_tree
    out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None)
    if out is None:
        return
    for n in list(nt.nodes):
        if n.type == "MIX_SHADER":
            ins = [n.inputs[1], n.inputs[2]]
            em_in = next((s for s in ins if s.is_linked and s.links[0].from_node.type == "EMISSION"), None)
            if em_in is not None:
                for l in list(n.outputs[0].links):
                    nt.links.new(em_in.links[0].from_socket, l.to_socket)


def flat_emission(mat_name, colour):
    m = bpy.data.materials.new(mat_name)
    nb = gear.NB(m)
    nb.bsdf(**{"Base Color": colour})
    return m


# =========================================================================== accessories
def head_volume(body):
    """Closed copy of the hi-res body surface (for hull remeshing)."""
    return evaluated_copy([body.ob], "headvol")


def build_hair_shell(hair_objs, body, px):
    """Low-poly hair: voxel union of (solidified cards + body); keep the part of the outer surface that lies
    on/over the hair cards (hair, or scalp right under thin hair -> no holes), fill small holes, relax,
    decimate."""
    for h in hair_objs:
        so = h.modifiers.new("solid", "SOLIDIFY")
        so.thickness = 0.005
        so.offset = 1.0
    bvol = evaluated_copy([body.ob], "bodyvol")
    hv = evaluated_copy(hair_objs, "hairsrc")
    hV, hF = mesh_arrays(hv)
    hbvh = BVHTree.FromPolygons([tuple(v) for v in hV], hF)
    bpy.data.objects.remove(hv, do_unlink=True)
    neck_z = body.joint("joint-neck")[2]

    def keep(c, nrm):
        if c.z < neck_z - 0.12:
            return False
        loc, _, _, dist = hbvh.find_nearest(c)
        return loc is not None and dist < 0.0075
    lo = lowpoly_hull(hair_objs, "hair_lo", 0.005, 100000, extra=[bvol], keep=keep)
    bpy.data.objects.remove(bvol, do_unlink=True)
    for h in hair_objs:
        h.modifiers.remove(h.modifiers["solid"])
    bm = bmesh.new()
    bm.from_mesh(lo.data)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=40)
    # the outer boundary (hairline) must survive: holes_fill only closes loops with <= 40 edges
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(lo.data)
    bm.free()
    V, F = mesh_arrays(lo)
    nb_ = np.zeros(len(V), bool)
    bm = bmesh.new()
    bm.from_mesh(lo.data)
    for v in bm.verts:
        nb_[v.index] = not v.is_boundary
    bm.free()
    V = taubin(V, F, nb_.astype(float), 6)
    set_coords(lo, V)
    decimate_to(lo, 800)
    # push the hull slightly out so its hairline edge doesn't z-fight the scalp
    V, F = mesh_arrays(lo)
    N = gear.vertex_normals(V, F)
    set_coords(lo, V + N * 0.0015)
    for p in lo.data.polygons:
        p.use_smooth = True
    log("HAIR shell tris", tri_count(lo))
    return lo


def cull_inside(px, shell, margin=0.004):
    """Delete proxy faces (head zone) completely hidden inside a closed-ish hull/shell."""
    V, F = mesh_arrays(shell)
    bvh = BVHTree.FromPolygons([tuple(v) for v in V], F)
    pv, pf = mesh_arrays(px)
    zones = np.empty(len(pf), np.int32)
    px.data.attributes["zone"].data.foreach_get("value", zones)
    inside = np.zeros(len(pv), bool)
    for i, p in enumerate(pv):
        if p[2] < 1.3:
            continue
        # covered if a ray outward along +normal-ish directions hits the shell close by in most dirs
        loc, nrm, _, dist = bvh.find_nearest(Vector(p))
        if loc is None or dist > 0.03:
            continue
        inside[i] = (Vector(p) - loc).dot(nrm) < -margin
    bm = bmesh.new()
    bm.from_mesh(px.data)
    bm.faces.ensure_lookup_table()
    dead = [bm.faces[i] for i, f in enumerate(pf) if zones[i] == ZSKIN and all(inside[list(f)])]
    log("CULL faces under shell", len(dead))
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(px.data)
    bm.free()


def build_cap(body, hair_lo, colour):
    """Baseball-style cap fitted over head + hair: crown (ellipsoid cut at the brow) and a brim."""
    co = body.co
    ears = co[body.groups["ears"]]
    z_brow = (body.brow_top or body.joint("joint-l-eye")[2] + 0.02) + 0.012
    head = co[body.body_mask & (co[:, 2] > ears[:, 2].min())]
    pts = head
    if hair_lo is not None:
        hv, _ = mesh_arrays(hair_lo)
        pts = np.vstack([pts, hv[hv[:, 2] > z_brow - 0.03]])
    c = np.array([0.0, (head[:, 1].min() + head[:, 1].max()) / 2, z_brow - 0.01])
    up = pts[pts[:, 2] > c[2]]
    r = np.array([np.abs(up[:, 0]).max(), (up[:, 1].max() - up[:, 1].min()) / 2, up[:, 2].max() - c[2]])
    r = r + np.array([0.006, 0.006, 0.006])
    verts, faces = [], []
    nu, nv = 20, 6
    tilt = 0.035  # back edge lower than the brow
    for j in range(nv + 1):
        el = (j / nv) * (math.pi / 2)
        for i in range(nu):
            az = 2 * math.pi * i / nu
            x = math.sin(az) * math.cos(el)
            y = -math.cos(az) * math.cos(el)
            z = math.sin(el)
            dz = -tilt * max(0.0, y) * (1 - j / nv)
            verts.append((c[0] + r[0] * x, c[1] + r[1] * y, c[2] + r[2] * z + dz))
    for j in range(nv):
        for i in range(nu):
            a0, a1 = j * nu + i, j * nu + (i + 1) % nu
            faces.append((a0, a1, a1 + nu, a0 + nu))
    top = len(verts)
    verts.append((c[0], c[1], c[2] + r[2]))
    faces = [f for f in faces if f[2] < nv * nu or True]
    # brim: front arc, slightly drooping
    k0 = len(verts)
    arc = [i for i in range(nu) if abs(((i / nu) * 2 * math.pi + math.pi) % (2 * math.pi) - math.pi) < 1.25]
    arc.sort(key=lambda i: ((i / nu) * 2 * math.pi + math.pi) % (2 * math.pi))
    for t, i in enumerate(arc):
        p = Vector(verts[i])
        out = Vector((p.x - c[0], p.y - c[1], 0)).normalized()
        q = p + out * 0.065 * (0.55 + 0.45 * math.cos(((i / nu) * 2 * math.pi + math.pi) % (2 * math.pi) - math.pi)) \
            + Vector((0, 0, -0.012))
        verts.append(tuple(q))
    for t in range(len(arc) - 1):
        faces.append((arc[t], arc[t + 1], k0 + t + 1, k0 + t))
    ob = gear.new_mesh_obj("cap", verts, faces, [gear.mat_simple("cap_fabric", colour, 0.8, spec=0.3, noise_rough=0.2)])
    # close the crown top with a fan
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    ring = [bm.verts[nv * nu + i] for i in range(nu)]
    tv = bm.verts[top]
    for i in range(nu):
        try:
            bm.faces.new((ring[i], ring[(i + 1) % nu], tv))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    so = ob.modifiers.new("solid", "SOLIDIFY")
    so.thickness = 0.004
    so.offset = 1.0
    apply_modifiers(ob)
    return ob


def build_headset(body, hair_lo):
    """Ear defenders: two cups + headband over the head/hair."""
    co = body.co
    ears = co[body.groups["ears"]]
    mats = [gear.mat_simple("hs_cup", (0.35, 0.30, 0.03), 0.4, coat=0.3),
            gear.mat_simple("hs_band", (0.02, 0.02, 0.022), 0.5)]
    parts = []
    pts = co[body.body_mask & (co[:, 2] > ears[:, 2].min())]
    if hair_lo is not None:
        hv, _ = mesh_arrays(hair_lo)
        pts = np.vstack([pts, hv])
    ears_c = {}
    for s in (-1, 1):
        e = ears[ears[:, 0] * s > 0]
        ec = e.mean(0)
        x_out = max(np.abs(e[:, 0]).max(), np.abs(pts[np.abs(pts[:, 2] - ec[2]) < 0.03][:, 0]).max()) + 0.012
        cup = gear.cylinder(f"cup{s}", 0.038, 0.032, [mats[0]], seg=12, r2=0.034)
        gear.place(cup, Vector((s * (x_out + 0.004), ec[1] + 0.004, ec[2])),
                   Matrix.Rotation(math.pi / 2, 3, "Y"))
        parts.append(cup)
        ears_c[s] = Vector((s * x_out, ec[1] + 0.004, ec[2] + 0.03))
    # headband: arc over the top through the ear centres
    top_z = pts[np.abs(pts[:, 1] - ears_c[1].y) < 0.03][:, 2].max() + 0.008
    arc = []
    for t in np.linspace(-1, 1, 11):
        ang = t * math.pi / 2
        x = math.sin(ang) * ears_c[1].x
        z = ears_c[1].z + math.cos(ang) * (top_z - ears_c[1].z)
        arc.append((x, ears_c[1].y, z))
    band = gear.tube("band", np.array(arc), 0.007, [mats[1]], seg=6, step=0.03)
    parts.append(band)
    for p in parts:
        apply_modifiers(p)
    ob = evaluated_copy(parts, "headset")
    ob.data.materials.clear()
    for m in mats:
        ob.data.materials.append(m)
    # keep per-part materials: cups -> 0, band -> 1 (by z)
    for p in ob.data.polygons:
        p.material_index = 0 if abs(p.center.x) > ears_c[1].x * 0.85 and p.center.z < ears_c[1].z + 0.01 else 1
    for p in parts:
        bpy.data.objects.remove(p, do_unlink=True)
    return ob


def disc_decal(name, bvh, origin, direction, radius, lift, segs, mat):
    """Polygon disc projected onto a surface (raycast from `origin` along `direction`), UV 0..1 in 'mh'."""
    hit = bvh.ray_cast(Vector(origin), Vector(direction).normalized())
    if hit[0] is None:
        return None
    p, n = hit[0], hit[1]
    R = gear.frame_from_z(n, hint=Vector((0, 0, -1)))
    verts, uvs, faces = [tuple(p + n * lift)], [(0.5, 0.5)], []
    for ring in (0.55, 1.0):
        for j in range(segs):
            t = 2 * math.pi * j / segs
            q = p + R @ (Vector((math.cos(t), math.sin(t), 0)) * radius * ring)
            h = bvh.ray_cast(q + n * 0.05, -n)
            q = (h[0] + h[1] * lift) if h[0] is not None else q + n * lift
            verts.append(tuple(q))
            uvs.append((0.5 + 0.5 * ring * math.cos(t), 0.5 + 0.5 * ring * math.sin(t)))
    for j in range(segs):
        faces.append((0, 1 + j, 1 + (j + 1) % segs))
        a0, a1 = 1 + j, 1 + (j + 1) % segs
        faces.append((a0, a0 + segs, a1 + segs, a1))
    ob = gear.new_mesh_obj(name, verts, faces, [mat])
    uv = ob.data.uv_layers.new(name="mh")
    for poly in ob.data.polygons:
        for li in poly.loop_indices:
            uv.data[li].uv = uvs[ob.data.loops[li].vertex_index]
    return ob


def band_decal(name, V, F, zones, centre, axis, half_w, lift, mat, radius=0.13, zone=ZSUIT):
    """Band around a limb: the suit surface between two planes (normal `axis`, +-half_w around `centre`), cut
    exactly with bisect so the edges are clean whatever the proxy's face size, lifted along the normals.
    Only faces on the same side (sign of x) as `centre` within `radius` are used. UV 'mh': u around the
    limb (0..1), v across the band (0..1)."""
    N = gear.vertex_normals(V, F)
    bm = bmesh.new()
    vmap = {}
    for f, z in zip(F, zones):
        if z != zone:
            continue
        c = V[list(f)].mean(0)
        if c[0] * centre[0] <= 0 or abs((c - centre) @ axis) > half_w + 0.09 or np.linalg.norm(c - centre) > radius:
            continue
        vs = []
        for i in f:
            if i not in vmap:
                vmap[i] = bm.verts.new(Vector(V[i] + N[i] * lift))
            vs.append(vmap[i])
        try:
            bm.faces.new(vs)
        except ValueError:
            pass
    for sgn in (1, -1):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(centre + axis * half_w * sgn),
                               plane_no=Vector(axis * sgn), clear_outer=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = obj_from_mesh(name, me)
    ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.use_smooth = True
    uv = ob.data.uv_layers.new(name="mh")
    ref = np.cross(axis, [0, 0, 1.0])
    ref /= np.linalg.norm(ref)
    ref2 = np.cross(axis, ref)
    for poly in ob.data.polygons:
        uvs = []
        for li in poly.loop_indices:
            p = np.array(ob.data.vertices[ob.data.loops[li].vertex_index].co) - centre
            uvs.append([math.atan2(p @ ref2, p @ ref) / (2 * math.pi) + 0.5, (p @ axis) / (2 * half_w) + 0.5])
        us = [q[0] for q in uvs]
        if max(us) - min(us) > 0.5:          # straddles the seam
            for q in uvs:
                if q[0] < 0.5:
                    q[0] += 1.0
        for li, q in zip(poly.loop_indices, uvs):
            uv.data[li].uv = q
    return ob


def mat_cross(name, bg=(0.85, 0.85, 0.83), fg=(0.55, 0.012, 0.01), arm=0.16, half=0.06, ring=None, u_rep=1.0):
    """White field with a red cross centred in UV space (u repeated u_rep times for arm bands)."""
    m = bpy.data.materials.new(name)
    nb = gear.NB(m)
    tc = nb.nt.nodes.new("ShaderNodeTexCoord")
    sep = nb.nt.nodes.new("ShaderNodeSeparateXYZ")
    nb.nt.links.new(tc.outputs["UV"], sep.inputs[0])
    u = nb.math("SUBTRACT", nb.math("FRACT", nb.math("MULTIPLY", sep.outputs[0], u_rep)), 0.5)
    v = nb.math("SUBTRACT", sep.outputs[1], 0.5)
    au, av = nb.math("ABSOLUTE", u), nb.math("ABSOLUTE", v)
    c1 = nb.math("MULTIPLY", nb.math("LESS_THAN", au, arm), nb.math("LESS_THAN", av, half))
    c2 = nb.math("MULTIPLY", nb.math("LESS_THAN", au, half), nb.math("LESS_THAN", av, arm))
    cross = nb.math("MAXIMUM", c1, c2)
    col = nb.mix(cross, bg, fg)
    if ring is not None:
        r = nb.math("SQRT", nb.math("ADD", nb.math("MULTIPLY", u, u), nb.math("MULTIPLY", v, v)))
        col = nb.mix(nb.math("GREATER_THAN", r, ring), col, fg)
    nb.bsdf(**{"Base Color": col, "Roughness": 0.6})
    return m


# =========================================================================== UV atlas
def uv_islands(ob, layer):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    uvl = bm.loops.layers.uv[layer]
    bm.faces.ensure_lookup_table()
    parent = list(range(len(bm.faces)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for e in bm.edges:
        lf = e.link_faces
        if len(lf) != 2:
            continue
        f0, f1 = lf
        def uvs_of(f):
            d = {}
            for l in f.loops:
                d[l.vert.index] = tuple(round(c, 5) for c in l[uvl].uv)
            return d
        u0, u1 = uvs_of(f0), uvs_of(f1)
        if all(u0[v.index] == u1[v.index] for v in e.verts):
            a, b = find(f0.index), find(f1.index)
            if a != b:
                parent[a] = b
    isl = {}
    for f in bm.faces:
        isl.setdefault(find(f.index), []).append(f.index)
    bm.free()
    return list(isl.values())


def build_atlas_uvs(objs, head_scale, head_test):
    """'atlas' UV on all objects: MakeHuman layout copy for the proxy (and eyes), smart projection for
    the rest; equal texel density, head/face islands scaled up, then packed together."""
    for ob in objs:
        me = ob.data
        if "mh" not in me.uv_layers:
            if len(me.uv_layers):
                me.uv_layers[0].name = "mh"
            else:
                me.uv_layers.new(name="mh")
        src = me.uv_layers["mh"]
        at = me.uv_layers.get("atlas") or me.uv_layers.new(name="atlas")
        buf = np.empty(len(me.loops) * 2, np.float32)
        src.data.foreach_get("uv", buf)
        at.data.foreach_set("uv", buf)
        me.uv_layers.active = at
        src.active_render = True
    bpy.ops.object.select_all(action="DESELECT")
    for o in [o for o in objs if o.get("uv_unwrap")]:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.unwrap(method="CONFORMAL", margin=0.0)
        bpy.ops.object.mode_set(mode="OBJECT")
        o.select_set(False)
    smart = [o for o in objs if o.get("uv_smart")]
    for o in smart:
        o.select_set(True)
    if smart:
        bpy.context.view_layer.objects.active = smart[0]
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0,
                                 scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    # enlarge face/head islands
    for ob in objs:
        me = ob.data
        at = me.uv_layers["atlas"]
        buf = np.empty(len(me.loops) * 2, np.float32)
        at.data.foreach_get("uv", buf)
        buf = buf.reshape(-1, 2)
        for isl in uv_islands(ob, "atlas"):
            cs = [Vector(ob.matrix_world @ me.polygons[i].center) for i in isl]
            frac = sum(1 for c in cs if head_test(c)) / len(cs)
            if frac > 0.5:
                loops = [li for i in isl for li in me.polygons[i].loop_indices]
                cen = buf[loops].mean(0)
                buf[loops] = cen + (buf[loops] - cen) * head_scale
        at.data.foreach_set("uv", buf.ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(udim_source="CLOSEST_UDIM", rotate=True, scale=True, merge_overlap=False,
                            margin_method="FRACTION", margin=0.006, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")


# =========================================================================== baking
def bake_setup():
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    if not args.cpu:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "METAL"
            prefs.get_devices()
            for d in prefs.devices:
                d.use = True
            cy.device = "GPU"
        except Exception as e:  # noqa
            log("GPU setup failed", e)
    cy.samples = args.samples
    cy.use_adaptive_sampling = False
    cy.use_denoising = False
    sc.render.bake.margin = 0
    sc.render.bake.use_clear = False
    if not sc.world:
        sc.world = bpy.data.worlds.new("world")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    sc.world.light_settings.distance = 0.10


def new_bake_image(name, size):
    img = bpy.data.images.new(name, size, size, alpha=True, float_buffer=True)
    img.generated_color = (0, 0, 0, 0)
    img.colorspace_settings.name = "Linear Rec.709"
    return img


def set_bake_target(objs, img):
    for ob in objs:
        for slot in ob.material_slots:
            m = slot.material
            if m is None:
                continue
            nt = m.node_tree
            n = nt.nodes.get("__bake__") or nt.nodes.new("ShaderNodeTexImage")
            n.name = "__bake__"
            n.image = img
            for o in nt.nodes:
                o.select = False
            n.select = True
            nt.nodes.active = n


def do_bake(target, img, bake_type="EMIT", sources=None, extrusion=0.0, max_dist=0.0, samples=None):
    sc = bpy.context.scene
    if samples:
        sc.cycles.samples = samples
    set_bake_target([target], img)
    for o in [target] + list(sources or []):
        o.hide_render = False
    bpy.ops.object.select_all(action="DESELECT")
    for s in sources or []:
        s.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    kw = dict(type=bake_type, margin=0, use_clear=False, uv_layer="atlas", target="IMAGE_TEXTURES")
    if sources:
        kw.update(use_selected_to_active=True, cage_extrusion=extrusion, max_ray_distance=max_dist)
    bpy.ops.object.bake(**kw)
    sc.cycles.samples = args.samples
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(img.size[1], img.size[0], 4)


def coverage_mask(objs, size):
    """Which texels each object covers (EMIT bake of white on a flat material)."""
    white = flat_emission("__white__", (1, 1, 1))
    masks = {}
    for ob in objs:
        saved = [s.material for s in ob.material_slots]
        for s in ob.material_slots:
            s.material = white
        img = new_bake_image(f"cov_{ob.name}", size)
        masks[ob.name] = do_bake(ob, img, samples=4)[..., 3] > 0.5
        for s, m in zip(ob.material_slots, saved):
            s.material = m
        bpy.data.images.remove(img)
    return masks


def dilate(rgb, mask, iters=8):
    rgb = rgb.copy()
    m = mask.copy()
    for _ in range(iters):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(m.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sm = np.roll(np.roll(m, dy, 0), dx, 1)
            sr = np.roll(np.roll(rgb, dy, 0), dx, 1)
            acc += sr * sm[..., None]
            cnt += sm
        grow = (~m) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        m = m | grow
    return rgb


def linear_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def save_srgb_png(rgb, path, name):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = "sRGB"
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = linear_to_srgb(rgb)
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    return img


# =========================================================================== GLB post-processing
def read_glb(path):
    import struct
    with open(path, "rb") as f:
        data = f.read()
    magic, ver, total = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, "not a GLB"
    off, chunks = 12, []
    while off < total:
        ln, typ = struct.unpack_from("<II", data, off)
        chunks.append((typ, data[off + 8: off + 8 + ln]))
        off += 8 + ln
    return json.loads(chunks[0][1].decode("utf-8")), [c for c in chunks[1:]]


def write_glb(path, gltf, chunks):
    import struct
    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    body = struct.pack("<II", len(js), 0x4E4F534A) + js
    for typ, d in chunks:
        d = d + b"\0" * ((4 - len(d) % 4) % 4)
        body += struct.pack("<II", len(d), typ) + d
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body)


def patch_glb(path, suit_colour, meta):
    """Default suit tint as the 'suit' material's baseColorFactor, clean mesh names, crew metadata in
    scenes[0].extras.crew."""
    gltf, chunks = read_glb(path)
    for m in gltf.get("materials", []):
        if m.get("name", "").startswith("suit"):
            m["name"] = "suit"
            m.setdefault("pbrMetallicRoughness", {})["baseColorFactor"] = [float(c) for c in suit_colour] + [1.0]
        m.setdefault("pbrMetallicRoughness", {})["metallicFactor"] = 0.0
    for me in gltf.get("meshes", []):
        me["name"] = me.get("name", "").split(".")[0]
    gltf["scenes"][0].setdefault("extras", {})["crew"] = meta
    write_glb(path, gltf, chunks)


def find_gltfpack():
    import shutil
    cands = [os.environ.get("GLTFPACK"), shutil.which("gltfpack"),
             os.path.expanduser("~/.cache/crewtools/node_modules/.bin/gltfpack")]
    return next((c for c in cands if c and os.path.exists(c)), None)


def pack_glb(raw, out):
    """gltfpack -c (not -cc: its newer vertex codec needs meshopt >= 0.23, three r170 ships the 0.18 decoder):
    quantised attributes (KHR_mesh_quantization) + EXT_meshopt_compression; keeps node and material names (bones, 'body'/'suit') and extras. Falls back to the raw GLB."""
    import shutil
    import subprocess
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    gp = find_gltfpack()
    if gp is None:
        log("WARN gltfpack not found (npm i gltfpack in ~/.cache/crewtools or set GLTFPACK): raw GLB written")
        shutil.copyfile(raw, out)
        return
    cmd = [gp, "-i", raw, "-o", out, "-c", "-kn", "-km", "-ke", "-vp", "14", "-vt", "12", "-ar", "12", "-af", "30"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        log("WARN gltfpack failed:", r.stderr[-800:])
        shutil.copyfile(raw, out)


# =========================================================================== main
def main():
    spec = specmod.build_spec(args.seed, DATA_TARGETS, sex=args.sex, outfit=args.outfit)
    if args.headwear != "auto":
        spec["headwear"] = args.headwear
    if args.suit:
        spec["suit_colour_name"] = args.suit
        spec["suit_colour"] = specmod.SUIT_DEFAULT[args.outfit][args.suit]
    g = gear.gear_spec(args.seed)
    helmet = False
    if args.outfit == "pilot":
        helmet = g["helmet"] if args.helmet == "auto" else args.helmet == "on"
    elif args.helmet == "on":
        helmet = True
    spec["helmet"] = helmet
    log("SPEC", json.dumps({k: v for k, v in spec.items() if k != "targets"}))

    basemesh, by = build_human(spec, helmet)
    arm = by["ARMATURE"][0]
    px = by["Proxymeshes"][0]
    eyes = by["Eyes"][0]
    brows = by.get("Eyebrows", [])
    lashes = by.get("Eyelashes", [])
    hair_cards = by.get("Hair", [])
    skin_mat = px.material_slots[0].material
    setup_skin(skin_mat, spec)
    setup_eyes(eyes, spec["eye_texture"])

    body = gear.Body(basemesh, brows[0] if brows else None)
    nf = gear.neck_frame(body)

    curl_fingers(arm, [px])
    prune_bones(arm, [px, eyes])
    bones = bone_names(arm)

    zones = build_outfit_shell(px, body, nf)
    zones = decimate_hands(px, body, 0.4)
    pxV, pxF = mesh_arrays(px)

    # ---------------- bake materials on the proxy by zone
    pal_glove = {"pilot": (0.025, 0.025, 0.027), "deckcrew": (0.045, 0.045, 0.04)}
    pal_boot = {"pilot": (0.018, 0.018, 0.02), "medic": (0.045, 0.045, 0.05), "deckcrew": (0.05, 0.035, 0.022),
                "undersuit": (0.32, 0.32, 0.33)}
    rig0 = RigData(arm)
    lm = {"neck": nf["C"], "hip_z": rig0.head("thigh_l").z,
          "knees": [np.array(rig0.head("calf_l")), np.array(rig0.head("calf_r"))]}
    fabric = mat_suit_full("fabric", lm, args.outfit)
    glove = mat_glove("glove", pal_glove.get(args.outfit, (0.03, 0.03, 0.03)))
    boot = gear.mat_simple("boot", pal_boot[args.outfit], 0.45, spec=0.5, noise_rough=0.15)
    me = px.data
    me.materials.clear()
    for m in (skin_mat, fabric, glove, boot):
        me.materials.append(m)
    zz = np.empty(len(me.polygons), np.int32)
    me.attributes["zone"].data.foreach_get("value", zz)
    me.polygons.foreach_set("material_index", np.clip(zz, 0, 3).astype(np.int32))

    # ---------------- accessories (hi-res sources + low-poly hulls)
    lo_parts = []      # (object, bake mode, sources)  bake mode: 'direct' | 'project'
    hidden_src = []
    suit_bvh = BVHTree.FromPolygons([tuple(v) for v in pxV], pxF)

    hair_lo = None
    if hair_cards and not helmet:
        hair_lo = build_hair_shell(hair_cards, body, px)
        hair_lo.data.materials.append(mat_hair("hair", specmod.HAIR_COLOURS[spec["hair_colour"]][0], spec["grey"]))
        set_rigid(hair_lo, "head")
        hair_lo["uv_unwrap"] = True
        cull_inside(px, hair_lo)
        lo_parts.append((hair_lo, "direct", None))

    if args.outfit == "pilot":
        g["suit"] = "white"
        cam_side = 1
        try:
            kit_parts, nf2, kmats = gear.build_suit_all(body, g, cam_side)
        except Exception as e:  # noqa
            log("WARN gear.build_suit_all failed:", repr(e))
            kit_parts, kmats = [], None
        hires_suit = [p for p in kit_parts if p.name.startswith("suit")]
        kit = [p for p in kit_parts if p not in hires_suit]
        for p in hires_suit:
            bpy.data.objects.remove(p, do_unlink=True)
        for m in list(basemesh.modifiers):
            if m.type == "MASK" and m.vertex_group == "pilot_hidden":
                basemesh.modifiers.remove(m)
        if kit:
            C = Vector(nf["C"])
            centre_kit = [p for p in kit if abs(p.matrix_world.translation.x) < 0.12 or "ring" in p.name
                          or "dam" in p.name or "hose" in p.name]
            arm_kit = [p for p in kit if p not in centre_kit]
            klo = lowpoly_hull(centre_kit, "kit_lo", 0.006, 700)
            klo.data.materials.append(flat_emission("kit_dummy", (0.1, 0.1, 0.1)))
            set_rigid(klo, "spine_03")
            klo["uv_smart"] = True
            lo_parts.append((klo, "project", centre_kit))
            if arm_kit:
                alo = lowpoly_hull(arm_kit, "kit_arm_lo", 0.005, 360)
                alo.data.materials.append(flat_emission("kit_dummy2", (0.1, 0.1, 0.1)))
                transfer_weights(alo, px, bones)
                alo["uv_smart"] = True
                lo_parts.append((alo, "project", arm_kit))
            hidden_src += kit
        if helmet:
            try:
                nf_h = gear.neck_frame(body)
                if kmats is None:
                    kmats = gear.suit_materials(g, nf_h["C"])
                hparts, _top = gear.build_helmet(body, g, nf_h, kmats)
            except Exception as e:  # noqa
                log("WARN gear.build_helmet failed:", repr(e))
                hparts = []
            if hparts:
                hlo = lowpoly_hull([p for p in hparts if not p.hide_render], "helmet_lo", 0.005, 1100)
                hlo.data.materials.append(flat_emission("helm_dummy", (0.1, 0.1, 0.1)))
                set_rigid(hlo, "head")
                hlo["uv_smart"] = True
                cull_inside(px, hlo, margin=0.002)
                lo_parts.append((hlo, "project", [p for p in hparts if not p.hide_render]))
                hidden_src += hparts
    elif args.outfit == "medic":
        # red cross on white: big one on the back, small one on the chest, armbands with crosses
        cz = nf["C"][2]
        for nm, org, dirn, rad in (("chest_cross", (0.085, -0.6, cz - 0.16), (0, 1, 0), 0.042),
                                   ("back_cross", (0.0, 0.6, cz - 0.20), (0, -1, 0), 0.095)):
            d = disc_decal(nm, suit_bvh, org, dirn, rad, 0.003, 16, mat_cross(nm, ring=0.47, arm=0.36, half=0.12))
            if d is not None:
                lo_parts.append((d, "direct", None))
        for s in (-1, 1):
            sd = "l" if s > 0 else "r"
            sh, el = np.array(rig0.head(f"upperarm_{sd}")), np.array(rig0.head(f"lowerarm_{sd}"))
            axis = (el - sh) / np.linalg.norm(el - sh)
            band = band_decal(f"armband{s}", pxV, pxF, zones, sh + (el - sh) * 0.42, axis, 0.04, 0.003,
                              mat_cross(f"band{s}", arm=0.36, half=0.12, u_rep=2.0))
            if len(band.data.polygons):
                lo_parts.append((band, "direct", None))
            else:
                bpy.data.objects.remove(band, do_unlink=True)
    elif args.outfit == "deckcrew":
        if spec["headwear"] == "cap":
            cap = build_cap(body, hair_lo, spec["cap_colour"])
            set_rigid(cap, "head")
            cap["uv_smart"] = True
            lo_parts.append((cap, "direct", None))
        else:
            hs = build_headset(body, hair_lo)
            set_rigid(hs, "head")
            hs["uv_smart"] = True
            lo_parts.append((hs, "direct", None))
        # retro-reflective stripes (untinted): two round each shin, one round each upper arm
        refl = gear.mat_simple("reflective", (0.62, 0.63, 0.58), 0.35, spec=0.6)
        for s in (-1, 1):
            sd = "l" if s > 0 else "r"
            kn, an = np.array(rig0.head(f"calf_{sd}")), np.array(rig0.head(f"foot_{sd}"))
            sh, el = np.array(rig0.head(f"upperarm_{sd}")), np.array(rig0.head(f"lowerarm_{sd}"))
            legax = (kn - an) / np.linalg.norm(kn - an)
            armax = (el - sh) / np.linalg.norm(el - sh)
            for k, (c, ax_, hw) in enumerate(((an + (kn - an) * 0.50, legax, 0.017), (an + (kn - an) * 0.68, legax, 0.017),
                                              (sh + (el - sh) * 0.55, armax, 0.016))):
                band = band_decal(f"refl{s}_{k}", pxV, pxF, zones, c, ax_, hw, 0.0025, refl)
                if len(band.data.polygons):
                    band["uv_smart"] = True
                    lo_parts.append((band, "direct", None))
                else:
                    bpy.data.objects.remove(band, do_unlink=True)

    for ob, mode, _ in lo_parts:
        if not ob.vertex_groups:
            transfer_weights(ob, px, bones)

    # ---------------- atlas UVs
    lo_objs = [px, eyes] + [o for o, _, _ in lo_parts]
    eye_c = Vector(body.joint("joint-l-eye"))
    neck_top = Vector(nf["C"])

    def head_test(c):
        return c.z > neck_top.z + 0.02 and abs(c.x) < 0.12 and c.y < eye_c.y + 0.11
    build_atlas_uvs(lo_objs, 1.6, head_test)
    log("UV atlas done")

    # ---------------- bakes
    bake_setup()
    size = args.tex
    for o in bpy.data.objects:
        if o.type == "MESH":
            o.hide_render = True
    # direct passes
    passes = []
    rewired = set()

    def rewire(objs, mode="color"):
        for ob in objs:
            for s in ob.material_slots:
                if s.material and (s.material.name, mode) not in rewired:
                    emission_rewire(s.material, mode)
                    rewired.add((s.material.name, mode))
    cov = coverage_mask(lo_objs, size)
    direct_objs = [px, eyes] + [o for o, m, _ in lo_parts if m == "direct"]
    rewire(direct_objs)
    for ob in direct_objs:
        ob.hide_render = False
        img = new_bake_image(f"alb_{ob.name}", size)
        passes.append((ob.name, do_bake(ob, img)))
        ob.hide_render = True
    for ob, mode, srcs in lo_parts:
        if mode != "project":
            continue
        rewire(srcs)
        for s in srcs:
            s.hide_render = False
        ob.hide_render = False
        img = new_bake_image(f"alb_{ob.name}", size)
        passes.append((ob.name, do_bake(ob, img, sources=srcs, extrusion=0.03, max_dist=0.06)))
        for s in srcs:
            s.hide_render = True
        ob.hide_render = True
    albedo = np.zeros((size, size, 3), np.float32)
    covered = np.zeros((size, size), bool)
    for name, px_ in passes:
        m = cov[name]
        albedo[m] = px_[m, :3]
        covered |= m
    # brows + lashes overlay onto the face (selected-to-active, premultiplied colour + alpha)
    if brows or lashes:
        ov_src = brows + lashes
        hair_col = Vector(specmod.HAIR_COLOURS[spec["hair_colour"]][0]) * 0.75
        for o in ov_src:
            mat = o.material_slots[0].material
            nt = mat.node_tree
            bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
            col = hair_col if o in brows else Vector((0.012, 0.010, 0.009))
            if bsdf.inputs["Base Color"].is_linked:
                nt.links.remove(bsdf.inputs["Base Color"].links[0])
            bsdf.inputs["Base Color"].default_value = (*col, 1)
            if bsdf.inputs["Alpha"].is_linked:
                src = bsdf.inputs["Alpha"].links[0].from_socket
                k = nt.nodes.new("ShaderNodeMath")
                k.operation = "MULTIPLY"
                k.use_clamp = True
                k.inputs[1].default_value = 1.5 if o in brows else 0.8
                nt.links.new(src, k.inputs[0])
                nt.links.new(k.outputs[0], bsdf.inputs["Alpha"])
        res = {}
        orig = {o.name: o.material_slots[0].material for o in ov_src}
        for mode in ("alpha_premul", "alpha"):
            for o in ov_src:
                mc = orig[o.name].copy()
                emission_rewire(mc, mode)
                o.material_slots[0].material = mc
                o.hide_render = False
            px.hide_render = False
            img = new_bake_image(f"ov_{mode}", size)
            res[mode] = do_bake(px, img, sources=ov_src, extrusion=0.012, max_dist=0.02, samples=16)
            for o in ov_src:
                o.material_slots[0].material = orig[o.name]
                o.hide_render = True
            px.hide_render = True
        a = np.clip(res["alpha"][..., 0], 0, 1)
        m = cov[px.name] & (res["alpha"][..., 3] > 0.5)
        albedo[m] = res["alpha_premul"][m, :3] + albedo[m] * (1 - a[m, None])
    # ambient occlusion (low-poly geometry only)
    for ob in lo_objs:
        ob.hide_render = False
    ao = np.ones((size, size), np.float32)
    for ob in lo_objs:
        img = new_bake_image(f"ao_{ob.name}", size)
        r = do_bake(ob, img, bake_type="AO", samples=48)
        m = cov[ob.name]
        ao[m] = r[m, 0]
    albedo = albedo * (0.30 + 0.70 * ao[..., None])
    albedo = dilate(albedo, covered, 10)
    out_dir = os.path.dirname(os.path.abspath(args.out))
    stem = os.path.splitext(os.path.basename(args.out))[0]
    work = args.debug_dir or os.path.join("/tmp", "crew_build")
    os.makedirs(work, exist_ok=True)
    tex_path = os.path.join(work, f"{stem}_albedo.png")
    atlas = save_srgb_png(albedo, tex_path, f"{stem}_atlas")
    log("BAKE done ->", tex_path)

    # ---------------- final meshes
    for o in hidden_src + hair_cards + brows + lashes + [basemesh]:
        if o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    mat_body = bpy.data.materials.new("crew")
    mat_suit = bpy.data.materials.new("suit")
    for m, rough in ((mat_body, 0.62), (mat_suit, 0.82)):
        nb = gear.NB(m)
        t = nb.node("ShaderNodeTexImage")
        t.image = atlas
        uvn = nb.node("ShaderNodeUVMap")
        uvn.uv_map = "atlas"
        nb.set(t.inputs["Vector"], uvn.outputs["UV"])
        nb.bsdf(**{"Base Color": t.outputs["Color"], "Roughness": rough, "Specular IOR Level": 0.35})
    for ob in lo_objs:
        me = ob.data
        zone = np.full(len(me.polygons), ZACC, np.int32)
        if "zone" in me.attributes:
            me.attributes["zone"].data.foreach_get("value", zone)
        else:
            me.attributes.new("zone", "INT", "FACE")
        me.attributes["zone"].data.foreach_set("value", zone)
        me.materials.clear()
        me.materials.append(mat_body)
        me.materials.append(mat_suit)
        me.polygons.foreach_set("material_index", (zone == ZSUIT).astype(np.int32))
        # drop the MakeHuman UV, keep only the atlas
        if "mh" in me.uv_layers:
            me.uv_layers.remove(me.uv_layers["mh"])
    bpy.ops.object.select_all(action="DESELECT")
    for ob in lo_objs:
        ob.select_set(True)
        ob.modifiers.clear()
    bpy.context.view_layer.objects.active = px
    bpy.ops.object.join()
    crew = px
    crew.name = "body"
    crew.data.name = "body"
    for vg in list(crew.vertex_groups):
        if vg.name not in bones:
            crew.vertex_groups.remove(vg)
    # split the tintable suit into its own object/mesh
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="DESELECT")
    crew.active_material_index = 1
    bpy.ops.object.material_slot_select()
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    suit = next(o for o in bpy.context.selected_objects if o != crew)
    for nm in ("suit", "body"):
        for coll in (bpy.data.meshes, bpy.data.objects, bpy.data.materials):
            d = coll.get(nm)
            if d is not None and d not in (crew, suit, crew.data, suit.data, mat_body, mat_suit):
                d.name = nm + "_unused"
    suit.name = "suit"
    suit.data.name = "suit"
    crew.name = "body"
    crew.data.name = "body"
    for ob, keep in ((crew, mat_body), (suit, mat_suit)):
        ob.data.materials.clear()
        ob.data.materials.append(keep)
        ob.parent = arm
        ob.matrix_parent_inverse = Matrix()
        md = ob.modifiers.new("Armature", "ARMATURE")
        md.object = arm
        if "zone" in ob.data.attributes:
            ob.data.attributes.remove(ob.data.attributes["zone"])
    for ob in (crew, suit):
        if ob.data.validate(clean_customdata=False):
            log("mesh", ob.name, "had invalid geometry (fixed)")
    arm.name = "crew"
    arm.data.name = "crew_rig"
    stats = {"tris_body": tri_count(crew), "tris_suit": tri_count(suit), "bones": len(arm.data.bones)}
    stats["tris"] = stats["tris_body"] + stats["tris_suit"]
    stats["height"] = round(float(max(mesh_arrays(o)[0][:, 2].max() for o in (crew, suit))), 3)
    log("STATS", stats)

    # ---------------- animation
    clips = anim.make_clips(arm, [crew, suit])
    log("CLIPS", clips)

    # ---------------- export
    if args.debug_dir:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(args.debug_dir, f"{stem}.blend"))
    for o in bpy.data.objects:
        o.select_set(o in (arm, crew, suit))
    bpy.context.view_layer.objects.active = arm
    os.makedirs(out_dir, exist_ok=True)
    raw = os.path.join(work, f"{stem}.raw.glb")
    bpy.ops.export_scene.gltf(
        filepath=raw, export_format="GLB", use_selection=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_image_format="WEBP", export_image_quality=88, export_skins=True, export_all_influences=False,
        export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True,
        export_optimize_animation_size=True, export_def_bones=False, export_rest_position_armature=True,
        export_yup=True, export_extras=True, export_morph=False)
    meta = {"seed": args.seed, "outfit": args.outfit, "sex": spec["sex"], "helmet": helmet,
            "suitColor": [round(float(c), 4) for c in spec["suit_colour"]], "clips": clips, **stats}
    with open(os.path.join(work, f"{stem}.meta.json"), "w") as f:
        json.dump(meta, f, indent=1)
    log("EXPORTED", raw, os.path.getsize(raw), "bytes")
    patch_glb(raw, spec["suit_colour"], meta)
    pack_glb(raw, args.out)
    meta["bytes"] = os.path.getsize(args.out)
    with open(os.path.join(work, f"{stem}.meta.json"), "w") as f:
        json.dump(meta, f, indent=1)
    log("WROTE", args.out, meta["bytes"], "bytes")
    print("CREW_META " + json.dumps(meta))


main()
