"""Pictures of the soldiers in Blender, to judge shapes and poses without starting the game."""
import math
import os

import bpy
from mathutils import Matrix, Vector

TINT = {"p1": dict(trim=(0.62,0.70,0.78),suit=(0.10, 0.14, 0.19), armour=(0.38, 0.50, 0.62), lamp=(0.15, 0.6, 1.0), visor=(0.01, 0.05, 0.10)), "p2": dict(trim=(0.75,0.22,0.03),suit=(0.035, 0.030, 0.030), armour=(0.12, 0.11, 0.115), lamp=(1.0, 0.28, 0.04), visor=(0.05, 0.02, 0.01))}
ACC = dict(assault=(0.72, 0.06, 0.04), heavy=(0.85, 0.45, 0.04), sharpshooter=(0.32, 0.15, 0.85), medic=(0.85, 0.88, 0.92), comms=(0.05, 0.55, 0.32), trooper=(0.75, 0.22, 0.03), raider=(0.42, 0.02, 0.025), gunner=(0.75, 0.22, 0.03), captain=(0.9, 0.55, 0.12))


def setup(w, h, samples=20):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    try:
        p = bpy.context.preferences.addons["cycles"].preferences
        p.compute_device_type = "METAL"; p.get_devices()
        for d in p.devices:
            d.use = True
        sc.cycles.device = "GPU"
    except Exception as e:  # noqa
        print("no GPU", e)
    sc.cycles.samples, sc.cycles.use_denoising = samples, True
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.view_settings.view_transform = "AgX"
    wd = bpy.data.worlds.new("w"); sc.world = wd; wd.use_nodes = True
    wd.node_tree.nodes["Background"].inputs[0].default_value = (0.32, 0.36, 0.45, 1)
    wd.node_tree.nodes["Background"].inputs[1].default_value = 0.7
    for rot, e, c in (((50, 0, 35), 3.2, (1, 0.85, 0.7)), ((60, 0, -140), 1.6, (0.6, 0.75, 1))):
        l = bpy.data.lights.new("s", "SUN"); l.energy, l.color, l.angle = e, c, 0.05
        o = bpy.data.objects.new("s", l); o.rotation_euler = [math.radians(a) for a in rot]; sc.collection.objects.link(o)
    me = bpy.data.meshes.new("floor"); me.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    f = bpy.data.objects.new("floor", me); sc.collection.objects.link(f)
    m = bpy.data.materials.new("floor"); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.13, 0.11, 1); me.materials.append(m)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    return cam


def aim(cam, at, frm, lens=50):
    cam.location = frm
    cam.rotation_euler = (Vector(at) - Vector(frm)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens


def dressed(arm, sets, gset, cls, side, gun, mats, at, yaw=0):
    """A frozen copy of a soldier as posed now."""
    dg = bpy.context.evaluated_depsgraph_get()
    M = Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, "Z")
    G = arm.matrix_world @ arm.pose.bones["gun"].matrix @ arm.data.bones["gun"].matrix_local.inverted() @ Matrix.Translation(arm.data.bones["gun"].head_local)
    out = []
    for k in ("body", "limbs", f"chest_{side}", f"helm_{side}", f"kit_{cls}"):
        for o in sets[k]:
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
            out.append((me, M @ o.matrix_world))
    for o in gset[gun]:
        out.append((o.data.copy(), M @ G))
    obs = []
    for me, mw in out:
        n = me.materials[0].name.split(".")[0]
        key = f"{n}.{cls}"
        m = bpy.data.materials.get(key)
        if not m:
            m = mats[n].copy(); m.name = key
            c = ACC[cls] if n in ("accent", "sash") else TINT[side].get(n)
            if c:
                next(x for x in m.node_tree.nodes if x.type == "MIX").inputs["A"].default_value = (*c, 1)
                if n == "lamp":
                    m.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (*c, 1)
        me.materials[0] = m
        o = bpy.data.objects.new("shot", me); o.matrix_world = mw; bpy.context.scene.collection.objects.link(o)
        obs.append(o)
    return obs


def run(out, arm, sets, gset, clips, classes, side, gun_of, only, mats):
    os.makedirs(out, exist_ok=True)
    cam = setup(1500, 900)
    sc = bpy.context.scene
    every = [o for v in sets.values() for o in v] + [o for v in gset.values() for o in v]
    for o in every + [arm]:
        o.hide_render = True

    def shot(name):
        sc.render.filepath = os.path.join(out, name + ".png"); bpy.ops.render.render(write_still=True)

    def clear():
        for o in [o for o in bpy.data.objects if o.name.startswith("shot")]:
            bpy.data.objects.remove(o, do_unlink=True)

    def pose(clip, k):
        a = bpy.data.actions[clip]
        arm.animation_data_create(); arm.animation_data.action = a
        if hasattr(arm.animation_data, "action_slot") and a.slots:
            arm.animation_data.action_slot = a.slots[0]
        sc.frame_set(int(round(a.frame_range[0] + (a.frame_range[1] - a.frame_range[0]) * k)))
        bpy.context.view_layer.update()
    if "idle" in clips:
        pose("idle", 0)
    if not only or "lineup" in only:
        for tag, yaw in (("front", 0.45), ("back", math.pi + 0.45)):
            for i, c in enumerate(classes):
                dressed(arm, sets, gset, c, side[c], gun_of[c], mats, Vector((((i if i < 5 else i - 5) - (2 if i < 5 else 1.5)) * 1.1, 0, 0 if i < 5 else 50)), yaw)
            for row, z in ((0, 0), (1, 50)):
                fl = bpy.data.objects["floor"]; fl.location.z = z
                aim(cam, (0, 0, z + 0.98), (0, -6.2, z + 1.5), 42); sc.render.resolution_y = 760; shot(f"{tag}_{row}")
            clear()
        bpy.data.objects["floor"].location.z = 0
    if "close" in only:
        for name, clip, cs in (("p1", "idle", classes[:5]), ("p2", "idle", classes[5:]), ("aim1", "aim", classes[:5]), ("aim2", "aim", classes[5:])):
            pose(clip, 0)
            for i, c in enumerate(cs):
                dressed(arm, sets, gset, c, side[c], gun_of[c], mats, Vector(((i - (len(cs) - 1) / 2) * 0.85, 0, 0)), 0.3 if clip == "idle" else math.pi - 0.35)
            sc.render.resolution_y = 1000
            aim(cam, (0, 0, 1.12), (0, -4.4, 1.7), 45); shot(f"close_{name}")
            clear()
    for c in clips:
        if only and c not in only:
            continue
        n = 6
        for i in range(n):
            pose(c, i / n if clips[c].get("loop") else i / (n - 1))
            dressed(arm, sets, gset, "trooper" if i % 2 else "medic", "p2" if i % 2 else "p1", "rifle", mats, Vector(((i - 2.5) * 1.55, 0, 0)), 0)
        sc.render.resolution_y = 520
        aim(cam, (0, 0, 0.8), (-7, -8, 3.2), 46); shot(f"clip_{c}_a")
        aim(cam, (0, 0, 0.8), (7, -8, 2.2), 46); shot(f"clip_{c}_b")
        clear()
