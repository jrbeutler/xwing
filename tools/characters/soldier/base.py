"""The soldier's body: an MPFB human in a fitted undersuit with gloves and boots, hands frozen round a gun's grip.

Uses the helpers of fullbody/make_body.py. That file runs main() on import, so its source is loaded without the last line;
the crew pipeline itself is untouched."""
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
FULL = os.path.join(HERE, "..", "fullbody")


def load_make_body(sex, outfit="undersuit", seed=3):
    path = os.path.join(FULL, "make_body.py")
    src = open(path, encoding="utf-8").read().rstrip()
    assert src.endswith("\nmain()"), "make_body.py no longer ends in main()"
    keep = sys.argv
    sys.argv = ["blender", "--", "--seed", str(seed), "--outfit", outfit, "--sex", sex, "--out", "/tmp/unused.glb"]
    mb = {"__name__": "make_body", "__file__": path}
    try:
        exec(compile(src[: -len("main()")], path, "exec"), mb)
    finally:
        sys.argv = keep
    return mb


# How far each finger joint closes, in degrees: the right hand round a pistol grip with a finger along the trigger, the left
# cupped under a handguard.
CURL = {"r": {"index": (18, 42, 26), "middle": (52, 66, 42), "ring": (56, 68, 44), "pinky": (60, 68, 44), "thumb": (14, 20, 24)},
        "l": {"index": (30, 46, 34), "middle": (34, 48, 36), "ring": (38, 50, 36), "pinky": (42, 50, 36), "thumb": (2, 8, 10)}}


def grip_hands(mb, arm, meshes):
    """Close the fingers and freeze them into the mesh. Returns each hand's frame in the rest pose: wrist, palm centre,
    finger direction d and palm normal n."""
    rig, qaxis = mb["RigData"](arm), mb["qaxis"]
    rrel, frames = {}, {}
    for side, s in (("l", 1), ("r", -1)):
        f = rig.dir(f"middle_01_{side}")
        across = (rig.head(f"index_01_{side}") - rig.head(f"pinky_01_{side}")).normalized()
        palm = (f.cross(across) * s).normalized()
        wrist, knuckle = rig.head(f"hand_{side}"), rig.head(f"middle_01_{side}")
        d = (knuckle - wrist).normalized()
        n = (palm - d * palm.dot(d)).normalized()
        frames[side] = dict(wrist=wrist, d=d, n=n, palm=wrist.lerp(knuckle, 0.78) + n * 0.034)
        for fi, degs in CURL[side].items():
            for j, deg in zip(("01", "02", "03"), degs):
                b = f"{fi}_{j}_{side}"
                rrel[b] = qaxis(rig.dir(b).cross(palm), deg)
    rig.apply(rrel)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    for ob in meshes:
        oe = ob.evaluated_get(dg)
        me = oe.to_mesh()
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get("co", co)
        oe.to_mesh_clear()
        assert len(co) == len(ob.data.vertices) * 3
        ob.data.vertices.foreach_set("co", co.astype(np.float32))
        ob.data.update()
    rig.apply({})
    bpy.context.view_layer.update()
    return frames


PHENO = {"male": {"gender": 0.97, "muscle": 0.72, "weight": 0.52, "height": 0.56, "proportions": 0.8},
         "female": {"gender": 0.04, "muscle": 0.68, "weight": 0.44, "height": 0.56, "proportions": 0.8}}


def onto(b, rest):
    """Move the body from its own skeleton to another's joints (each bone's flesh goes with it, stretched along it), so one
    set of clips and kits fits both. rest = {bone: (matrix, length)}."""
    px, arm = b["body"], b["arm"]
    names = {g.index: g.name for g in px.vertex_groups}
    T = {}
    for bone in arm.data.bones:
        M, L = rest[bone.name]
        T[bone.name] = M @ Matrix.Diagonal((1, L / bone.length, 1, 1)) @ bone.matrix_local.inverted()
    for v in px.data.vertices:
        gs = [(names[g.group], g.weight) for g in v.groups if names[g.group] in T]
        t = sum(w for _, w in gs)
        v.co = sum(((T[n] @ v.co) * (w / t) for n, w in gs), Vector())
    for s, h in b["hands"].items():
        M = T[f"hand_{s}"]
        R = M.to_quaternion()
        h.update(wrist=M @ h["wrist"], palm=M @ h["palm"], d=R @ h["d"], n=R @ h["n"])
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for e in arm.data.edit_bones:
        M, L = rest[e.name]
        e.use_connect = False
        e.head = M.translation
        e.tail = M @ Vector((0, L, 0))
        e.align_roll(M.to_3x3().col[2])
    bpy.ops.object.mode_set(mode="OBJECT")
    b["rig"] = b["mb"]["RigData"](arm)


def build(sex):
    """-> dict(mb, arm, body object with material-indexed zones, hands). The woman is built on the man's skeleton."""
    rest = None
    if sex == "female":
        man = build("male")
        rest = {x.name: (x.matrix_local.copy(), x.length) for x in man["arm"].data.bones}
        head = man["head"]
    b = person(sex)
    if rest:
        onto(b, rest)
        b["head"] = head
    return b


def person(sex):
    mb = load_make_body(sex)
    spec = mb["specmod"].build_spec(3, mb["DATA_TARGETS"], sex=sex, outfit="undersuit")
    spec["phenotype"].update(PHENO[sex], cupsize=0.35)
    spec["targets"] = []
    basemesh, by = mb["build_human"](spec, True)
    arm, px = by["ARMATURE"][0], by["Proxymeshes"][0]
    hands = grip_hands(mb, arm, [px])
    mb["prune_bones"](arm, [px])
    mb["OF"].update(neck=1.0, gloves=True, boot_top=0.27, t_suit=0.009, t_glove=0.0045, t_boot=0.012, fold=0.005, cuff=0.006, collar=0.0)
    zones = mb["build_outfit_shell"](px, mb["gear"].Body(basemesh, None), {"C": (0, 0, 1.5), "a": (0, 0, 1)})
    # The helmet hides the head: keep only what shows below it.
    rig = mb["RigData"](arm)
    top = rig.head("head").z + 0.03
    for o in list(bpy.data.objects):
        if o not in (arm, px):
            bpy.data.objects.remove(o, do_unlink=True)
    px.modifiers.clear()
    px.parent = None
    me = px.data
    V, F = mb["mesh_arrays"](px)
    head = dict(top=float(V[:, 2].max()), front=float(V[V[:, 2] > top][:, 1].min()), back=float(V[V[:, 2] > top + 0.05][:, 1].max()))
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z > top], context="FACES")
    # The body is coarse next to the hands: split its faces once, rounded, and fold the cloth a little.
    zl = bm.faces.layers.int["zone"]
    edges = {e for f in bm.faces if f[zl] != mb["ZGLOVE"] for e in f.edges}
    bmesh.ops.subdivide_edges(bm, edges=list(edges), cuts=1, use_grid_fill=True, smooth=0.6)
    bm.normal_update()
    from mathutils import noise
    for v in bm.verts:
        if all(f[zl] == mb["ZSUIT"] for f in v.link_faces):
            q = Vector((v.co.x * 14, v.co.y * 14, v.co.z * 34))
            v.co += v.normal * 0.0045 * noise.noise(q)
    bm.to_mesh(me)
    bm.free()
    zones = np.empty(len(me.polygons), np.int32)
    me.attributes["zone"].data.foreach_get("value", zones)
    return dict(mb=mb, arm=arm, body=px, rig=rig, hands=hands, zones=zones, head=head)
