"""Build the ground missions' soldiers: one skinned body with armour kits for eight classes, and the guns.

  blender -b --python tools/characters/soldier/build.py -- --sex male --out soldier_m.glb [--guns guns.glb] [--preview DIR]

See build.sh (makes everything) and ../README.md. Never pass --factory-startup: MPFB lives in the user profile."""
import argparse
import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "fullbody"), os.path.join(HERE, "..", "portraits")]
import base  # noqa: E402
import guns  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--sex", choices=["male", "female"], default="male")
ap.add_argument("--out", required=True)
ap.add_argument("--guns", default=None)
ap.add_argument("--folds", default=None, help="write the cloth's folds as a picture here (.webp)")
ap.add_argument("--preview", default=None, help="write preview pictures here")
ap.add_argument("--only", default="", help="preview only these, comma separated: classes and clip names")
ap.add_argument("--no-export", action="store_true")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
T0 = time.time()
CLASSES = ["assault", "heavy", "sharpshooter", "medic", "comms", "trooper", "raider", "gunner", "captain"]
SIDE = {c: "p1" if i < 5 else "p2" for i, c in enumerate(CLASSES)}
GUN_OF = dict(assault="shotgun", heavy="cannon", sharpshooter="sniper", medic="rifle", comms="rifle", trooper="rifle", raider="shotgun", gunner="cannon", captain="rifle")


def log(*a):
    print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


# ------------------------------------------------------------------------------- shading per vertex
def rays(n=40):
    out, g = [], math.pi * (3 - math.sqrt(5))
    for i in range(n):
        r = math.sqrt((i + 0.5) / n)
        out.append((r * math.cos(i * g), r * math.sin(i * g), math.sqrt(1 - r * r)))
    return [Vector(v) for v in out]


RAYS = rays()


def tree(obs):
    V, F, k = [], [], 0
    for o in obs:
        V += [o.matrix_world @ v.co for v in o.data.vertices]
        F += [[i + k for i in p.vertices] for p in o.data.polygons]
        k = len(V)
    return BVHTree.FromPolygons(V, F)


def shade(ob, occluders, reach=0.16):
    """Soft shadow in the creases and worn, paler edges, on each vertex."""
    me = ob.data
    n = len(me.vertices)
    worn = np.zeros(n)
    cnt = np.zeros(n)
    nor = [v.normal.copy() for v in me.vertices]
    for e in me.edges:
        a, b = e.vertices
        d = (me.vertices[b].co - me.vertices[a].co)
        if d.length < 1e-6:
            continue
        d.normalize()
        worn[a] -= d.dot(nor[a]); worn[b] += d.dot(nor[b])
        cnt[a] += 1; cnt[b] += 1
    worn = np.clip((worn / np.maximum(cnt, 1) - 0.12) / 0.25, 0, 1)
    col = np.ones((n, 4), np.float32)
    for v in me.vertices:
        z = nor[v.index]
        if z.length < 0.5:
            continue
        x = z.orthogonal().normalized(); y = z.cross(x)
        o, dark = v.co + z * 0.0015, 0.0
        for r in RAYS:
            hit = occluders.ray_cast(o, x * r.x + y * r.y + z * r.z, reach)
            if hit[0] is not None:
                dark += 1 - (hit[3] / reach) ** 1.0
        ao = 1 - dark / len(RAYS)
        # Red is both together, for the plain look; the detailed one wants them apart: wear in green, light in blue.
        col[v.index, :3] = min(1.0, (0.12 + 0.88 * ao ** 1.25) * (0.80 + 0.42 * worn[v.index])), worn[v.index], ao
    at = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    at.data.foreach_set("color", col.ravel())
    me.color_attributes.active_color = at


# ------------------------------------------------------------------------------- materials (the game replaces them by name)
LOOK = dict(suit=((0.10, 0.12, 0.15), 0.85, 0), trim=((0.5, 0.6, 0.7), 0.45, 0.2), glove=((0.03, 0.03, 0.035), 0.6, 0), armour=((0.30, 0.42, 0.55), 0.45, 0.2), accent=((0.7, 0.10, 0.07), 0.45, 0.1), sash=((0.7, 0.10, 0.07), 0.85, 0), web=((0.030, 0.034, 0.042), 0.85, 0), dark=((0.030, 0.034, 0.042), 0.5, 0.3), gun=((0.075, 0.085, 0.095), 0.4, 0.5),
            steel=((0.30, 0.32, 0.35), 0.32, 0.8), lamp=((0.2, 0.7, 1.0), 0.3, 0), visor=((0.01, 0.03, 0.05), 0.08, 0.6), cross=((0.65, 0.02, 0.02), 0.5, 0))
MATS = {}


def material(name):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    c, ro, me_ = LOOK[name]
    p.inputs["Roughness"].default_value, p.inputs["Metallic"].default_value = ro, me_
    at = nt.nodes.new("ShaderNodeVertexColor"); at.layer_name = "Col"
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 1
    mix.inputs["A"].default_value = (*c, 1)
    red = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(at.outputs["Color"], red.inputs[0]); nt.links.new(red.outputs[0], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], p.inputs["Base Color"])
    if name == "lamp":
        p.inputs["Emission Color"].default_value, p.inputs["Emission Strength"].default_value = (*c, 1), 4
    MATS[name] = m
    return m


def weigh(part, V, W, B):
    """Fix a piece to its bone."""
    ob, bone = part.ob, part.bone
    if bone is None:
        return
    n = len(ob.data.vertices)
    if bone.startswith("sole"):
        s = bone[-1]
        ball = B[f"ball_{s}"].y
        f, b = ob.vertex_groups.new(name=f"foot_{s}"), ob.vertex_groups.new(name=f"ball_{s}")
        for v in ob.data.vertices:
            k = min(1, max(0, (ball + 0.02 - v.co.y) / 0.04))
            f.add([v.index], 1 - k, "REPLACE"); b.add([v.index], k, "REPLACE")
        return
    ob.vertex_groups.new(name=bone).add(list(range(n)), 1.0, "REPLACE")


def join(parts, name):
    """Pieces -> one object for each material, named <name>__<material>."""
    by = {}
    for p in parts:
        by.setdefault(p.mat, []).append(p.ob)
    out = []
    for mat, obs in by.items():
        for o in obs:
            o.data.materials.clear(); o.data.materials.append(material(mat))
        bpy.ops.object.select_all(action="DESELECT")
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        o = obs[0]
        o.name = o.data.name = f"{name}__{mat}"
        if mat not in ("suit", "glove"):
            w = o.modifiers.new("wn", "WEIGHTED_NORMAL")
            w.keep_sharp, w.weight = True, 60
            bpy.ops.object.modifier_apply(modifier="wn")
        out.append(o)
    return out


def tris(obs):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in obs)


# ------------------------------------------------------------------------------- build
def soldier():
    import armour
    b = base.build(args.sex)
    mb, arm, px, rig = b["mb"], b["arm"], b["body"], b["rig"]
    V, F = mb["mesh_arrays"](px)
    names = {g.index: g.name for g in px.vertex_groups}
    groups = [{names[g.group]: g.weight for g in v.groups} for v in px.data.vertices]
    w = armour.Wearer(V, F, groups, mb["RigData"](arm), b["hands"], b["head"])
    log("body", len(V), "head", b["head"], "sh", tuple(round(c, 3) for c in w.sh))
    sets = {"limbs": armour.limbs(w), "chest_p1": armour.torso(w, "p1"), "chest_p2": armour.torso(w, "p2")}
    # Helmets and class kits are the same for both, so only the man's file has them (and the clips).
    if args.sex == "male" or args.preview:
        helm, H = {}, {}
        for s in ("p1", "p2"):
            helm[s], H[s] = armour.helmet(w, s)
        sets.update(helm_p1=helm["p1"], helm_p2=helm["p2"], **{f"kit_{k}": v for k, v in armour.kits(w, H).items()})
    log("pieces", {k: len(v) for k, v in sets.items()})

    import cloth
    fine = cloth.settle(px, b["zones"], [p.ob for k in ("limbs", "chest_p1", "chest_p2") for p in sets[k]])
    log("cloth settled")
    if args.folds:
        cloth.bake(px, fine, args.folds)
        log("folds baked")
    if os.environ.get("KEEP_FINE"):
        fine.name = "FINE"
    else:
        bpy.data.objects.remove(fine, do_unlink=True)

    # Joints that turn half as far as a shoulder or knee, and the gun in the right hand.
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    for s in ("l", "r"):
        for n, parent, at in ((f"pad_{s}", f"clavicle_{s}", eb[f"upperarm_{s}"]), (f"knee_{s}", f"thigh_{s}", eb[f"calf_{s}"]), (f"elbow_{s}", f"upperarm_{s}", eb[f"lowerarm_{s}"])):
            e = eb.new(n)
            e.head, e.tail, e.roll = at.head, at.head.lerp(at.tail, 0.2), at.roll
            e.parent = eb[parent]
            if n.startswith("knee"):
                # Turning about a point above and before the joint draws the cap in as the leg folds, and the flesh with it.
                e.head += Vector((0, -0.015, 0.024)); e.tail += Vector((0, -0.015, 0.024))
    e = eb.new("gun")
    hr = b["hands"]["r"]
    e.head = hr["palm"]; e.tail = hr["palm"] + Vector((0, 0.1, 0)); e.parent = eb["hand_r"]
    bpy.ops.object.mode_set(mode="OBJECT")

    heads = {x.name: x.head_local.copy() for x in arm.data.bones}
    # The body's own zones become materials.
    body = []
    zone = b["zones"]
    px.data.attributes.remove(px.data.attributes["zone"])
    px.data.materials.clear()
    for m in ("suit", "glove"):
        px.data.materials.append(material(m))
    px.data.polygons.foreach_set("material_index", np.isin(zone, (2, 3)).astype(np.int32))
    shared = [p.ob for k in ("limbs",) for p in sets[k]]
    everyone = [px] + shared
    shade(px, tree(everyone + [p.ob for p in sets["chest_p1"]]))
    for k, parts in sets.items():
        near = [px] + shared
        if k.startswith("kit_"):
            s = SIDE[k[4:]]
            near += [p.ob for p in sets[f"chest_{s}"] + sets[f"helm_{s}"]]
        elif k != "limbs":
            near += [p.ob for p in sets["chest_p1"]] if k == "helm_p1" else [p.ob for p in sets["chest_p2"]] if k == "helm_p2" else []
        t = tree(near + ([p.ob for p in parts] if k != "limbs" else []))
        for p in parts:
            shade(p.ob, t)
            weigh(p, V, groups, heads)
    log("shaded")
    bpy.ops.object.select_all(action="DESELECT")
    px.select_set(True); bpy.context.view_layer.objects.active = px
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.separate(type="MATERIAL"); bpy.ops.object.mode_set(mode="OBJECT")
    out = {"body": []}
    for o in list(bpy.context.selected_objects):
        m = o.data.materials[o.data.polygons[0].material_index].name
        o.data.materials.clear(); o.data.materials.append(material(m))
        o.data.polygons.foreach_set("material_index", [0] * len(o.data.polygons))
        o.name = o.data.name = f"body__{m}"
        for p in o.data.polygons:
            p.use_smooth = True
        out["body"].append(o)
    for k, parts in sets.items():
        out[k] = join(parts, k)
    for obs in out.values():
        for o in obs:
            o.parent = arm
            o.modifiers.new("Armature", "ARMATURE").object = arm
    log("tris", {k: tris(v) for k, v in out.items()})
    del body
    return arm, out, b, mb


def gun_parts():
    out, meta = {}, {}
    for k, f in {**guns.ALL, **guns.PROPS}.items():
        parts, m = f() if k in guns.ALL else (f(), None)
        if m:
            meta[k] = m
        t = tree([p.ob for p in parts])
        for p in parts:
            shade(p.ob, t, 0.06)
        out[k] = join(parts, f"gun_{k}")
    log("guns", {k: tris(v) for k, v in out.items()})
    return out, meta


def export(path, objects, extras, anim):
    raw = path + ".raw.glb"
    for o in bpy.data.objects:
        o.hide_viewport = False; o.hide_set(False)
        o.select_set(o in objects)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(filepath=raw, export_format="GLB", use_selection=True, export_texcoords=True, export_normals=True, export_materials="EXPORT", export_vertex_color="ACTIVE", export_all_vertex_colors=False,
                              export_skins=True, export_all_influences=False, export_animations=anim, export_animation_mode="ACTIONS", export_force_sampling=True, export_optimize_animation_size=True, export_rest_position_armature=True, export_yup=True, export_extras=True, export_morph=False)
    mb = sys.modules.get("_mb") or base.load_make_body(args.sex)
    get = mb.get if isinstance(mb, dict) else mb.__dict__.get
    g, chunks = get("read_glb")(raw)
    # Bones only turn, but for the hips and the gun: drop the tracks that never move.
    for a in g.get("animations", []):
        a["channels"] = [c for c in a["channels"] if c["target"]["path"] == "rotation" or (c["target"]["path"] == "translation" and g["nodes"][c["target"]["node"]]["name"] in ("pelvis", "gun"))]
        used = sorted({c["sampler"] for c in a["channels"]})
        a["samplers"] = [a["samplers"][i] for i in used]
        for c in a["channels"]:
            c["sampler"] = used.index(c["sampler"])
    g["scenes"][0].setdefault("extras", {})["soldier"] = extras
    get("write_glb")(raw, g, chunks)
    import subprocess
    gp = get("find_gltfpack")()
    assert gp, "gltfpack not found: npm i --prefix ~/.cache/crewtools gltfpack"
    subprocess.run([gp, "-i", raw, "-o", path, "-c", "-kn", "-km", "-ke", "-kv", "-vp", "14", "-vtf", "-vn", "8", "-vc", "8", "-ar", "12", "-at", "14", "-af", "30"], check=True)
    os.remove(raw)
    log("WROTE", path, os.path.getsize(path), "bytes")


def main():
    arm, sets, b, mb = soldier()
    gset, gmeta = gun_parts()
    clips = {}
    try:
        import moves
    except ImportError:
        moves = None
    if moves and (args.sex == "male" or args.preview):
        clips = moves.make(arm, b["hands"], gmeta)
        log("clips", {k: round(v["duration"], 2) for k, v in clips.items()})
    if args.preview:
        import preview
        preview.run(args.preview, arm, sets, gset, clips, CLASSES, SIDE, GUN_OF, [x for x in args.only.split(",") if x], MATS)
        log("previewed")
    if args.no_export:
        return
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    if args.sex == "female":
        sets, clips = {k: v for k, v in sets.items() if k in ("body", "limbs", "chest_p1", "chest_p2")}, {}
    everything = [arm] + [o for v in sets.values() for o in v]
    export(args.out, everything, {"clips": clips, "tris": {k: tris(v) for k, v in sets.items()}}, bool(clips))
    if args.guns:
        export(args.guns, [o for v in gset.values() for o in v], {"guns": gmeta}, False)


main()
