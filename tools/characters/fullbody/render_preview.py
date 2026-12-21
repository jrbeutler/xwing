"""Render a contact sheet of an exported crew GLB (re-imported, so this checks the export too).

  blender -b --python tools/characters/fullbody/render_preview.py -- --glb in.glb --out sheet.png
       [--engine EEVEE|CYCLES] [--tint 0.1,0.3,0.8]

Panels: idle front, idle 3/4, back, walk (side, contact + passing), talk, lie (from above), face close-up.
"""
import argparse
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--glb", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--engine", default="EEVEE")
ap.add_argument("--tint", default=None)
ap.add_argument("--h", type=int, default=640)
args = ap.parse_args(argv)

bpy.ops.wm.read_homefile(use_empty=True)
sc = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.glb))
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
if args.tint:
    t = [float(x) for x in args.tint.split(",")]
    for o in meshes:
        for s in o.material_slots:
            if s.material and s.material.name.startswith("suit"):
                for n in s.material.node_tree.nodes:
                    if n.type == "BSDF_PRINCIPLED":
                        lk = n.inputs["Base Color"].links
                        print("suit base", lk[0].from_node.type if lk else n.inputs["Base Color"].default_value[:])
acts = {a.name.split("_")[0].split(".")[0]: a for a in bpy.data.actions}
print("ACTIONS", list(acts))

sc.render.engine = "BLENDER_EEVEE" if args.engine == "EEVEE" else "CYCLES"
if args.engine != "EEVEE":
    sc.cycles.samples = 64
    sc.cycles.use_denoising = True
sc.view_settings.view_transform = "AgX"
sc.render.film_transparent = False
world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.20, 0.22, 0.26, 1)
bg.inputs[1].default_value = 0.6

# floor
bpy.ops.mesh.primitive_plane_add(size=30)
floor = bpy.context.active_object
fm = bpy.data.materials.new("floor")
fm.use_nodes = True
fb = fm.node_tree.nodes["Principled BSDF"]
fb.inputs["Base Color"].default_value = (0.12, 0.12, 0.13, 1)
fb.inputs["Roughness"].default_value = 0.6
floor.data.materials.append(fm)


def light(name, typ, loc, energy, size=1.0, rot=None, colour=(1, 1, 1)):
    ld = bpy.data.lights.new(name, typ)
    ld.energy = energy
    ld.color = colour
    if typ == "AREA":
        ld.size = size
    lo = bpy.data.objects.new(name, ld)
    sc.collection.objects.link(lo)
    lo.location = loc
    if rot is None:
        d = Vector((0, 0, 1.0)) - Vector(loc)
        lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    else:
        lo.rotation_euler = rot
    return lo


light("key", "AREA", (2.5, -3.0, 3.5), 550, 2.5, colour=(1.0, 0.96, 0.9))
light("fill", "AREA", (-3.0, -2.0, 2.0), 300, 3.0, colour=(0.85, 0.9, 1.0))
light("rim", "AREA", (-0.5, 3.5, 3.0), 350, 2.0)
sun = light("sun", "SUN", (0, 0, 5), 1.5, rot=(math.radians(40), 0, math.radians(30)))

cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam


def set_frame(action, frame):
    arm.animation_data_create()
    arm.animation_data.action = action
    if action is not None and len(action.slots):
        arm.animation_data.action_slot = action.slots[0]
    sc.frame_set(frame)
    bpy.context.view_layer.update()


def bbox():
    dg = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e9,) * 3)
    mx = Vector((-1e9,) * 3)
    for o in meshes:
        oe = o.evaluated_get(dg)
        me = oe.to_mesh()
        for v in me.vertices:
            p = oe.matrix_world @ v.co
            mn = Vector(map(min, mn, p))
            mx = Vector(map(max, mx, p))
        oe.to_mesh_clear()
    return mn, mx


panels = []


def shoot(label, az, el, w, h, lens=50, target=None, span=None, path=None):
    mn, mx = bbox()
    c = (mn + mx) / 2 if target is None else Vector(target)
    size = (mx - mn)
    span = span or max(size.z, size.y * 0.9, size.x * 0.9) * 1.12
    cam.data.lens = lens
    cam.data.sensor_fit = "VERTICAL"
    cam.data.sensor_height = 24
    fov = 2 * math.atan(12 / lens)
    dist = span / 2 / math.tan(fov / 2)
    a, e = math.radians(az), math.radians(el)
    # az 0 = in front of the character (character faces -Y)
    cam.location = c + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
    cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.resolution_x, sc.render.resolution_y = w, h
    p = path or f"/tmp/_crewpanel_{os.getpid()}_{len(panels)}.png"
    sc.render.filepath = p
    bpy.ops.render.render(write_still=True)
    panels.append((label, p))


H = args.h
W = int(H * 0.55)
idle, walk, talk, lie = (acts.get(k) for k in ("idle", "walk", "talk", "lie"))
set_frame(idle, 0)
shoot("idle front", 0, 4, W, H)
shoot("idle 3/4", 35, 8, W, H)
shoot("back", 180, 8, W, H)
if walk:
    set_frame(walk, 0)
    shoot("walk contact", 90, 5, W, H)
    set_frame(walk, 8)
    shoot("walk passing", 90, 5, W, H)
    set_frame(walk, 4)
    shoot("walk 3/4", 30, 6, W, H)
if talk:
    set_frame(talk, 20)
    shoot("talk", 25, 6, W, H)
if lie:
    set_frame(lie, 0)
    mn, mx = bbox()
    shoot("lie", 60, 35, int(H * 1.2), H, target=(mn + mx) / 2, span=(mx - mn).length * 0.75)
set_frame(idle, 0)
hb = arm.pose.bones.get("head")
if hb is not None:
    head_c = arm.matrix_world @ (hb.head + (hb.tail - hb.head) * 0.35)
else:
    mn, mx = bbox()
    head_c = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mx.z - 0.13))
shoot("face", 20, 2, W, H, lens=85, target=head_c, span=0.42)

# compose a sheet
imgs = []
for label, p in panels:
    im = bpy.data.images.load(p)
    a = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4)
    imgs.append(a)
total_w = sum(a.shape[1] for a in imgs)
sheet = np.zeros((H, total_w, 4), np.float32)
x = 0
for a in imgs:
    sheet[:a.shape[0], x:x + a.shape[1]] = a
    x += a.shape[1]
out = bpy.data.images.new("sheet", total_w, H, alpha=False)
out.pixels.foreach_set(sheet.ravel())
out.filepath_raw = os.path.abspath(args.out)
out.file_format = "PNG"
out.save()
print("SHEET", args.out, [l for l, _ in panels])
