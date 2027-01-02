"""A pilot's portrait: one of the 64 people of portraits/make_pilot.py, lean in the face, in the flight suit the 3D pilots wear, helmet off.

  blender -b --python tools/characters/fullbody/portrait.py -- --seed 7 --suits DIR --out x.webp

DIR has pilot_m.blend and pilot_f.blend, saved by `fine.py --blend`. portraits.sh does it all. Never pass --factory-startup."""
import argparse
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "portraits")]
from lean import lean  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--seed", type=int, required=True)
ap.add_argument("--suits", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--size", type=int, default=192)
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
# The suits' colours, as SUITS in apps/web/src/war/pilotLooks.ts.
SUITS = {"orange": 0xC8602A, "navy": 0x2B3A66, "olive": 0x5C6440, "grey": 0x8B939C}
STUFF = {  # colour and roughness, as MADE in apps/web/src/war/crewFine.ts
    "vest": (0x3B4046, 0.9), "badge": (0x3A5F8A, 0.9), "sash": (0x93261C, 0.9), "white": (0xD8D8D2, 0.9), "cross": (0xA81616, 0.9), "bright": (0xC9CCBC, 0.9), "navy": (0x1A2336, 0.9), "stitch": (0x17191C, 0.9),
    "web": (0x55554A, 0.9), "pad": (0x2C2E30, 0.6), "hide": (0x2B2724, 0.6), "dark": (0x1B1D20, 0.55), "rubber": (0x202326, 0.5), "steel": (0xA6ABB0, 0.34), "gold": (0xC79A3C, 0.34), "paint": (0xB9BCB6, 0.4), "glass": (0x0C1A22, 0.1), "lamp": (0x57C7FF, 0.3), "warn": (0xFFA53A, 0.3),
}


def linear(h):
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255))


def script(path, argv):
    """A script's functions, without running it."""
    src = open(path, encoding="utf-8").read().rstrip()
    assert src.endswith("\nmain()"), path
    sys.argv = ["blender", "--", *argv]
    ns = {"__name__": "part", "__file__": path}
    exec(compile(src[: -len("main()")], path, "exec"), ns)
    return ns


P = script(os.path.join(HERE, "..", "portraits", "make_pilot.py"), ["--seed", str(a.seed), "--helmet", "off", "--size", str(a.size), "--out", a.out, "--cpu"])
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
SEX = P["build_spec"](a.seed)["sex"]
with bpy.data.libraries.load(os.path.join(a.suits, f"pilot_{SEX[0]}.blend")) as (src, to):
    to.objects, to.scenes = list(src.objects), list(src.scenes)
neck, neck_r = Vector(to.scenes[0]["neck"]), list(to.scenes[0]["neck_r"])
suit = []
for o in to.objects:
    if o and o.type == "MESH" and o.name.split("-")[0].split(".")[0] not in ("skin", "eye", "hair", "brow", "lash"):
        o.modifiers.clear(); o.parent = None; o.matrix_world = Matrix()
        bpy.context.scene.collection.objects.link(o); suit.append(o)
for s in to.scenes:
    bpy.data.scenes.remove(s)
colour = P["gear"].gear_spec(a.seed)["suit"]
tint = SUITS[{"white": "grey", "slate": "grey"}.get(colour, colour)]
for m in {s.material for o in suit for s in o.material_slots if s.material}:
    n = m.name[2:].split(".")[0]; b = m.node_tree.nodes["Principled BSDF"]
    c, rough = (tint, 0.9) if n in ("suit", "sewn") else STUFF[n]
    b.inputs["Base Color"].default_value, b.inputs["Roughness"].default_value, b.inputs["Metallic"].default_value = (*linear(c), 1), rough, 0.85 if n in ("steel", "gold") else 0
    if n in ("lamp", "warn"):
        b.inputs["Emission Color"].default_value, b.inputs["Emission Strength"].default_value = (*linear(c), 1), 1.5


def tune(spec):
    """The same person as ever, but lean."""
    spec["targets"] = lean(spec["targets"], spec["sex"], scale=0.6)
    spec["phenotype"].update(muscle=0.64, weight=0.46, height=0.6, proportions=0.85, cupsize=0.4)


def dress(body, by):
    G = P["gear"].Body(body, by["Eyebrows"][0])
    nf = P["gear"].neck_frame(G)
    C = Vector(nf["C"]); k = min(1.1, max(0.92, max(nf["rx"] / neck_r[0], nf["ry"] / neck_r[1])))
    for o in suit:
        o.matrix_world = Matrix.Translation(C) @ Matrix.Diagonal((k, k, k, 1)) @ Matrix.Translation(-neck)
    # The skin below the collar would only show through the cloth.
    at = np.array(G.co)[: len(body.data.vertices)]; A = np.array(nf["a"]); q = at - np.array(C); h = q @ A
    r = np.hypot((q @ np.array(nf["u"])) / nf["rx"], (q @ np.array(nf["w"])) / nf["ry"])
    g = body.vertex_groups.new(name="shown"); g.add([int(i) for i in np.nonzero((h > 0.012) | ((h > -0.045) & (r < 1.15)))[0]], 1, "REPLACE")
    m = body.modifiers.new("shown", "MASK"); m.vertex_group = "shown"; body.modifiers.move(len(body.modifiers) - 1, 0)
    e0, e1 = P["eval_bbox"]([by["Eyes"][0]]); z = ((e0 + e1) / 2).z
    return {"C": tuple(C), "unit_top": z - 0.2, "bottom": z - 0.225}


os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
P["main"](tune, dress)
