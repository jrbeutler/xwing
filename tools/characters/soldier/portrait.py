"""Portraits of the war's soldiers: a face from the pilots' portrait tool on the ground missions' own armour, helmet off.

  blender -b --python tools/characters/soldier/portrait.py -- --name mara_quill --sex female --seed 101 --classes assault --dir OUT

Writes OUT/<name>_<class>.webp, one for each class. portraits.py renders everybody. Never pass --factory-startup."""
import argparse
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "fullbody"), os.path.join(HERE, "..", "portraits")]
ap = argparse.ArgumentParser()
ap.add_argument("--name", required=True)
ap.add_argument("--sex", choices=["male", "female"], required=True)
ap.add_argument("--seed", type=int, required=True)
ap.add_argument("--classes", default="assault")
ap.add_argument("--dir", required=True)
ap.add_argument("--size", type=int, default=192)
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])


def script(path, argv):
    """A script's functions, without running it."""
    src = open(path, encoding="utf-8").read().rstrip()
    assert src.endswith("\nmain()"), path
    sys.argv = ["blender", "--", *argv]
    ns = {"__name__": "part", "__file__": path}
    exec(compile(src[: -len("main()")], path, "exec"), ns)
    return ns


B = script(os.path.join(HERE, "build.py"), ["--sex", a.sex, "--out", "/tmp/unused.glb"])
import armour  # noqa: E402
import base  # noqa: E402
import preview  # noqa: E402
from lean import lean  # noqa: E402

# ---- the armour, in the rest pose
b = base.build(a.sex)
px, rig = b["body"], b["rig"]
V, F = b["mb"]["mesh_arrays"](px)
names = {g.index: g.name for g in px.vertex_groups}
w = armour.Wearer(V, F, [{names[g.group]: g.weight for g in v.groups} for v in px.data.vertices], rig, b["hands"], b["head"])
helm, H = armour.helmet(w, "p1")
_, H2 = armour.helmet(w, "p2")
kits = armour.kits(w, {"p1": H, "p2": H2})
common = armour.limbs(w) + armour.torso(w, "p1")
want = a.classes.split(",")
for o in list(bpy.data.objects):        # only what these portraits show: no helmets, nor what is fixed to them
    keep = [p.ob for p in common] + [p.ob for c in want for p in kits[c] if p.bone != "head"] + [px]
    if o not in keep:
        bpy.data.objects.remove(o, do_unlink=True)


def paint(ob, mat, cls):
    key = f"{mat}.{cls}"
    m = bpy.data.materials.get(key)
    if not m:
        m = B["material"](mat).copy()
        m.name = key
        c = preview.ACC[cls] if mat in ("accent", "sash") else preview.TINT["p1"].get(mat)
        if c:
            next(x for x in m.node_tree.nodes if x.type == "MIX").inputs["A"].default_value = (*c, 1)
            if mat == "lamp":
                m.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (*c, 1)
    ob.data.materials.clear()
    ob.data.materials.append(m)


near = B["tree"]([px] + [p.ob for p in common])
worn = {}
px.data.polygons.foreach_set("material_index", [0] * len(px.data.polygons))
for ob, mat, cls in [(px, "suit", want[0])] + [(p.ob, p.mat, want[0]) for p in common] + [(p.ob, p.mat, c) for c in want for p in kits[c] if p.bone != "head"]:
    B["shade"](ob, near)
    paint(ob, mat, cls)
for c in want:
    worn[c] = [p.ob for p in kits[c] if p.bone != "head"]
for p in px.data.polygons:
    p.use_smooth = True
# The sharpshooter's scarf is cut to go round a helmet: draw it in to the neck.
for p in kits["sharpshooter"] if "sharpshooter" in want else []:
    xs = [v.co for v in p.ob.data.vertices] if p.mat == "sash" and p.bone == "spine_03" else []
    if xs and min(v.z for v in xs) > w.neck.z - 0.12 and max(abs(v.x) for v in xs) < 0.16:
        for v in p.ob.data.vertices:
            v.co.x *= 0.80
            v.co.y = w.neck.y + 0.004 + (v.co.y - w.neck.y - 0.004) * 0.80
            v.co.z = w.neck.z - 0.030 + (v.co.z - w.neck.z + 0.030) * 0.75
suit = [px] + [p.ob for p in common] + [o for v in worn.values() for o in v]
# The undersuit's collar: the helmet used to seal it, so it ends below the jaw.
import bmesh  # noqa: E402
bm = bmesh.new(); bm.from_mesh(px.data)
top = w.neck.z + 0.028
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, top), plane_no=(0, -0.35, 1), clear_outer=True)
bm.to_mesh(px.data); bm.free()
so = px.modifiers.new("hem", "SOLIDIFY"); so.thickness, so.offset = 0.006, 1

P = script(os.path.join(HERE, "..", "portraits", "make_pilot.py"), ["--seed", str(a.seed), "--helmet", "off", "--size", str(a.size), "--out", os.path.join(a.dir, f"{a.name}_{want[0]}.webp")])


def tune(spec):
    assert spec["sex"] == a.sex, f"seed {a.seed} is {spec['sex']}"
    spec["targets"] = lean(spec["targets"], a.sex, scale=0.6)
    f = base.PHENO[a.sex]
    spec["phenotype"].update({k: f[k] for k in ("muscle", "weight", "height", "proportions")})


def dress(body, by):
    dg = bpy.context.evaluated_depsgraph_get()
    me = body.evaluated_get(dg).to_mesh()
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    e0, e1 = P["eval_bbox"]([by["Eyes"][0]])
    eye = (e0 + e1) / 2
    crown = float(co[:, 2].max())
    back = float(co[co[:, 2] > eye.z][:, 1].max())
    d = Vector((0, back - w.head["back"], crown - w.head["top"] + 0.026))   # a touch high: more armour in the picture
    print("FIT", d, "eye", eye, "crown", crown)
    for o in suit:
        o.matrix_world.translation = o.matrix_world.translation + d
    # The skin below the collar would only show through the armour.
    cut = w.neck.z + d.z - 0.024
    n = len(body.data.vertices)
    get = lambda pts: (lambda x: (pts.foreach_get("co", x), x.reshape(-1, 3))[1])(np.empty(n * 3))
    at = base_co = get(body.data.vertices)
    if body.data.shape_keys:            # the person's own shape is in shape keys
        at = base_co.copy()
        for k in body.data.shape_keys.key_blocks[1:]:
            if k.value and not k.mute:
                at += (get(k.data) - get(k.relative_key.data)) * k.value
    g = body.vertex_groups.new(name="shown")
    g.add([int(i) for i in np.nonzero((at[:, 2] > cut) & (np.abs(at[:, 0]) < 0.13))[0]], 1, "REPLACE")
    m = body.modifiers.new("shown", "MASK"); m.vertex_group = "shown"
    body.modifiers.move(len(body.modifiers) - 1, 0)
    return {"C": (0, 0, w.neck.z + d.z), "unit_top": eye.z - 0.215, "bottom": eye.z - 0.262}


def wear(c):
    for k, obs in worn.items():
        for o in obs:
            o.hide_render = k != c


wear(want[0])
os.makedirs(a.dir, exist_ok=True)
P["main"](tune, dress)
for c in want[1:]:
    wear(c)
    bpy.context.scene.render.filepath = os.path.abspath(os.path.join(a.dir, f"{a.name}_{c}.webp"))
    bpy.ops.render.render(write_still=True)
print("PORTRAITS DONE", a.name)
