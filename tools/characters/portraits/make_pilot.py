"""Headless MPFB2 pilot portrait generator.

Usage (from the repo root):
  blender -b --python tools/characters/portraits/make_pilot.py -- --seed 3 [--out path.png] [--size 512]
         [--samples 96] [--save-blend path.blend] [--cpu] [--transparent] [--helmet auto|on|off] [--zoom 2]
         [--format PNG|WEBP] [--quality 82] [--traits path.json]
--out defaults to tools/characters/out/pilot_<seed>.png (out/ is gitignored).
Pilot gear (pressure suit, neck ring, chest unit, hoses, patch, optional helmet) is built by gear.py.
Needs the MPFB extension enabled in the user profile (so do NOT pass --factory-startup) and the
MakeHuman system asset pack in MPFB's user data dir.
"""
import argparse
import json
import math
import os
import random
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.locationservice import LocationService
from bl_ext.blender_org.mpfb.services.objectservice import ObjectService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # gear.py lives next to this script
import gear  # noqa: E402  (procedural suit + helmet)

T0 = time.time()

# --------------------------------------------------------------------------- args
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--seed", type=int, required=True)
ap.add_argument("--out", default=None, help="output image (default tools/characters/out/pilot_<seed>.png)")
ap.add_argument("--size", type=int, default=512)
ap.add_argument("--samples", type=int, default=96)
ap.add_argument("--save-blend", default=None)
ap.add_argument("--cpu", action="store_true")
ap.add_argument("--clothes", default="",
                help="optional MakeHuman clothes asset (default none: the procedural pressure suit is used)")
ap.add_argument("--helmet", choices=["auto", "on", "off"], default="auto",
                help="flight helmet: auto = chosen by seed (~40%%)")
ap.add_argument("--zoom", type=float, default=1.0, help="debug: >1 zooms in on the eyes")
ap.add_argument("--expression", choices=["auto", "neutral", "slight_smile", "determined"], default="auto",
                help="facial expression: auto = chosen by seed")
ap.add_argument("--traits", default=None, help="write the pilot's traits (sex, age, ethnicity, gear) as JSON here")
ap.add_argument("--format", choices=["PNG", "WEBP"], default=None, help="image format (default from --out extension)")
ap.add_argument("--quality", type=int, default=82, help="WEBP quality")
ap.add_argument("--yaw", type=float, default=None, help="debug: camera azimuth in degrees (0 = front, 180 = back)")
ap.add_argument("--transparent", action="store_true", help="transparent film instead of backdrop")
args = ap.parse_args(argv)
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_OUT = os.path.normpath(os.path.join(HERE, "..", "out"))
if args.out is None:
    args.out = os.path.join(DEFAULT_OUT, f"pilot_{args.seed}.png")
os.makedirs(os.path.dirname(os.path.abspath(args.out)) or ".", exist_ok=True)

USER_DATA = LocationService.get_user_data()
SYS_TARGETS = os.path.join(LocationService.get_mpfb_data("targets"), "target.json")
EXPR_UNITS = os.path.join(LocationService.get_mpfb_data("targets"), "expression", "units")

# Subtle expressions from MakeHuman's facial "expression units" (per-ethnicity targets shipped with
# MPFB). name -> [(unit, (min, max) weight)]
EXPRESSIONS = {
    "neutral": [],
    "slight_smile": [("mouth-corner-puller", (0.30, 0.48)), ("mouth-upward-retraction", (0.0, 0.08)),
                     ("eye-left-slit", (0.06, 0.14)), ("eye-right-slit", (0.06, 0.14))],
    "determined": [("eyebrows-left-down", (0.25, 0.42)), ("eyebrows-right-down", (0.25, 0.42)),
                   ("mouth-compression", (0.15, 0.30)), ("eye-left-slit", (0.08, 0.18)),
                   ("eye-right-slit", (0.08, 0.18))],
}
EXPRESSION_WEIGHTS = {"neutral": 4, "slight_smile": 3, "determined": 3}
EXPR_PREFIX = "pilot-expr:"

_orig_target_full_path = TargetService.target_full_path


def _target_full_path(target_name):
    """Resolve 'pilot-expr:<race>/<unit>' to an expression-unit target file; else MPFB's lookup."""
    if str(target_name).startswith(EXPR_PREFIX):
        p = os.path.join(EXPR_UNITS, target_name[len(EXPR_PREFIX):] + ".target.gz")
        return p if os.path.exists(p) else None
    return _orig_target_full_path(target_name)


TargetService.target_full_path = staticmethod(_target_full_path)

# --------------------------------------------------------------------------- palettes
# (linear RGB) hair colours: name -> (colour, weights by race)
HAIR_COLOURS = {
    "black":       ((0.022, 0.018, 0.015), {"african": 10, "asian": 10, "caucasian": 1.5}),
    "dark_brown":  ((0.055, 0.032, 0.018), {"african": 3, "asian": 4, "caucasian": 5}),
    "brown":       ((0.120, 0.068, 0.035), {"african": 0.3, "asian": 0.6, "caucasian": 5}),
    "light_brown": ((0.220, 0.135, 0.070), {"african": 0, "asian": 0.1, "caucasian": 3}),
    "dark_blonde": ((0.360, 0.240, 0.120), {"african": 0, "asian": 0, "caucasian": 2.5}),
    "blonde":      ((0.560, 0.420, 0.230), {"african": 0, "asian": 0, "caucasian": 1.5}),
    "auburn":      ((0.200, 0.065, 0.025), {"african": 0, "asian": 0, "caucasian": 1.2}),
}
# iris (major, minor, outer ring) by colour name, weights by race
EYE_COLOURS = {
    "dark_brown": (((0.10, 0.045, 0.015), (0.035, 0.015, 0.006), (0.010, 0.006, 0.004)), {"african": 10, "asian": 10, "caucasian": 3}),
    "brown":      (((0.20, 0.090, 0.025), (0.06, 0.025, 0.008), (0.020, 0.010, 0.006)), {"african": 3, "asian": 3, "caucasian": 3}),
    "hazel":      (((0.22, 0.160, 0.050), (0.08, 0.050, 0.015), (0.030, 0.030, 0.015)), {"african": 0.2, "asian": 0.3, "caucasian": 2}),
    "green":      (((0.13, 0.220, 0.090), (0.05, 0.090, 0.040), (0.020, 0.040, 0.025)), {"african": 0, "asian": 0, "caucasian": 1.5}),
    "blue":       (((0.12, 0.250, 0.520), (0.04, 0.080, 0.200), (0.015, 0.025, 0.060)), {"african": 0, "asian": 0, "caucasian": 2.5}),
    "grey":       (((0.25, 0.300, 0.330), (0.10, 0.120, 0.140), (0.030, 0.035, 0.045)), {"african": 0, "asian": 0, "caucasian": 1}),
}
SUIT_COLOURS = {  # flight-suit fabric colours (linear)
    "orange": (0.45, 0.10, 0.02),
    "olive": (0.075, 0.085, 0.035),
    "navy": (0.020, 0.030, 0.060),
    "khaki": (0.20, 0.16, 0.085),
    "grey": (0.09, 0.095, 0.10),
}

# bob01/bob02/short03 are excluded: their fringe covers an eye, bad for a portrait
MALE_HAIR = {"short02": 4, "short04": 3, "short01": 3, "afro01": 0}      # afro weight set per race
FEMALE_HAIR = {"ponytail01": 5, "braid01": 3, "long01": 1, "short02": 0.6}

# face target groups that get random individuality tweaks: group -> (probability per category, sigma)
FACE_GROUPS = {
    "nose": (0.55, 0.30), "chin": (0.6, 0.30), "cheek": (0.6, 0.30), "eyes": (0.4, 0.25),
    "mouth": (0.45, 0.28), "eyebrows": (0.6, 0.30), "forehead": (0.5, 0.25), "head": (0.5, 0.25),
    "ears": (0.35, 0.30), "neck": (0.3, 0.2),
}
HEAD_SHAPES = ["head-oval", "head-round", "head-square", "head-rectangular", "head-diamond",
               "head-triangular", "head-invertedtriangular"]


def wchoice(rng, d):
    keys = sorted(d.keys())
    w = [max(0.0, float(d[k])) for k in keys]
    return rng.choices(keys, weights=w, k=1)[0]


def race_weighted(rng, table, race):
    """table: name -> (value, {race: weight}); weights blended by race mix."""
    weights = {k: sum(race[r] * v[1].get(r, 0) for r in race) for k, v in table.items()}
    return wchoice(rng, weights)


def age_to_macro(years):
    # MakeHuman: 0 -> 1y, 0.1875 -> 11y, 0.5 -> 25y, 1.0 -> 90y
    if years < 25:
        return 0.1875 + (years - 11) / 14.0 * 0.3125
    return 0.5 + (years - 25) / 65.0 * 0.5


# --------------------------------------------------------------------------- character spec
def build_spec(seed):
    rng = random.Random(seed)
    spec = {"seed": seed}
    female = rng.random() < 0.45
    spec["sex"] = "female" if female else "male"
    gender = rng.uniform(0.0, 0.12) if female else rng.uniform(0.88, 1.0)
    years = rng.triangular(21, 50, 29)
    spec["years"] = round(years, 1)

    dominant = rng.choice(["african", "asian", "caucasian"])
    dom_w = rng.uniform(0.65, 1.0)
    others = [r for r in ["african", "asian", "caucasian"] if r != dominant]
    split = rng.random()
    race = {dominant: dom_w, others[0]: (1 - dom_w) * split, others[1]: (1 - dom_w) * (1 - split)}
    spec["race"] = {k: round(v, 3) for k, v in race.items()}

    phen = {
        "gender": gender,
        "age": age_to_macro(years),
        "muscle": rng.uniform(0.5, 0.8),
        "weight": rng.uniform(0.4, 0.62),
        "proportions": rng.uniform(0.45, 0.9),
        "height": rng.uniform(0.35, 0.7),
        "cupsize": rng.uniform(0.4, 0.6),
        "firmness": rng.uniform(0.45, 0.65),
        "race": race,
    }
    spec["phenotype"] = phen

    # skin: closest age/ethnicity/gender
    age_label = "young" if years < 34 else "middleage"
    skin = f"{age_label}_{dominant}_{spec['sex']}"
    if dominant == "caucasian" and age_label == "young" and rng.random() < 0.5:
        skin += "2"
    spec["skin"] = skin

    # face individuality targets
    with open(SYS_TARGETS, "r", encoding="utf-8") as f:
        tj = json.load(f)
    targets = []
    for group in sorted(FACE_GROUPS):
        prob, sigma = FACE_GROUPS[group]
        for cat in tj[group]["categories"]:
            name = cat["name"]
            if name in HEAD_SHAPES or name.startswith("measure-") or name == "head-age-decr-incr" \
                    or name in ("chin-triangle", "mouth-angles-down-up", "mouth-laugh-lines-in-out", "eye-bag-decr-incr"):
                continue
            if rng.random() > prob:
                continue
            v = max(-0.45, min(0.45, rng.gauss(0.0, sigma * 0.8)))
            if abs(v) < 0.03:
                continue
            op = cat["opposites"]
            pol = "positive" if v > 0 else "negative"
            if cat["has_left_and_right"]:
                # symmetric, with a touch of asymmetry
                for side in ("left", "right"):
                    t = op.get(f"{pol}-{side}")
                    if t:
                        targets.append({"target": t, "value": round(abs(v) * rng.uniform(0.85, 1.0), 3)})
            else:
                t = op.get(f"{pol}-unsided")
                if t:
                    targets.append({"target": t, "value": round(abs(v), 3)})
    shape = rng.choice(HEAD_SHAPES)
    targets.append({"target": shape, "value": round(rng.uniform(0.15, 0.5), 3)})
    spec["targets"] = targets

    spec["eye_colour"] = race_weighted(rng, EYE_COLOURS, race)
    hc = race_weighted(rng, HAIR_COLOURS, race)
    spec["hair_colour"] = hc
    spec["grey"] = max(0.0, (years - 38) / 25.0) * rng.uniform(0.3, 1.0)

    if female:
        hair_tbl = dict(FEMALE_HAIR)
        if dominant == "african":
            hair_tbl["afro01"] = 2
        spec["hair"] = wchoice(rng, hair_tbl)
        spec["eyebrows"] = rng.choice(["eyebrow001", "eyebrow002", "eyebrow003", "eyebrow006",
                                       "eyebrow007", "eyebrow009", "eyebrow010", "eyebrow011"])
        spec["eyelashes"] = rng.choice(["eyelashes01", "eyelashes02", "eyelashes04"])
    else:
        hair_tbl = dict(MALE_HAIR)
        if dominant == "african":
            hair_tbl["afro01"] = 1.5
            hair_tbl["short01"] = 6
        spec["hair"] = wchoice(rng, hair_tbl)
        spec["eyebrows"] = rng.choice(["eyebrow001", "eyebrow003", "eyebrow004", "eyebrow005",
                                       "eyebrow008", "eyebrow010", "eyebrow012"])
        spec["eyelashes"] = rng.choice(["eyelashes01", "eyelashes03"])
    # target skin albedo (linear luminance), blended by race mix; the MakeHuman light-skinned
    # textures are far too bright (~0.68) for a physically based renderer
    target = race["caucasian"] * 0.42 + race["asian"] * 0.38 + race["african"] * 0.24
    spec["skin_target_lum"] = round(target * rng.uniform(0.9, 1.08), 4)
    sat = rng.uniform(1.06, 1.14) * (1.0 if dominant == "african" else 1.04)
    spec["skin_sat"], spec["skin_hue"] = round(sat, 3), round(rng.uniform(-0.008, 0.008), 4)
    spec["suit"] = wchoice(rng, {"orange": 3, "olive": 3, "navy": 1.5, "khaki": 1, "grey": 1})
    spec["head_turn"] = rng.uniform(20, 25) * rng.choice([-1, 1])
    spec["key_side"] = rng.choice([-1, 1])
    # expression: separate stream so the face/body above stay identical to earlier versions
    er = random.Random(seed * 31337 + 5)
    expr = wchoice(er, EXPRESSION_WEIGHTS)
    if args.expression != "auto":
        expr = args.expression
    spec["expression"] = expr
    spec["expression_targets"] = []
    if os.path.isdir(os.path.join(EXPR_UNITS, dominant)):
        for unit, (lo, hi) in EXPRESSIONS[expr]:
            w = round(er.uniform(lo, hi), 3)
            if w > 0.01 and os.path.exists(os.path.join(EXPR_UNITS, dominant, unit + ".target.gz")):
                spec["expression_targets"].append({"target": f"{EXPR_PREFIX}{dominant}/{unit}", "value": w})
    return spec


# --------------------------------------------------------------------------- materials
def image_mean_luma(img):
    """Mean luminance (linear) of opaque pixels of an image (subsampled)."""
    px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)[::7]
    mask = px[:, 3] > 0.5
    if not mask.any():
        return 0.2
    rgb = px[mask, :3]
    luma = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    return float(max(0.01, luma.mean()))


def recolour_material(mat, colour, gamma=1.0, max_gain=4.0, roughness=None, keep_ao=True, alpha_boost=1.0):
    """Replace base colour of a MakeSkin material with `colour` modulated by the
    normalised luminance of its diffuse texture (keeps strand/fabric detail)."""
    nt = mat.node_tree
    tex = nt.nodes.get("diffuseTexture")
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    if tex is None or tex.image is None:
        bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
        return
    mean = image_mean_luma(tex.image)
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    nt.links.new(tex.outputs["Color"], bw.inputs["Color"])
    div = nt.nodes.new("ShaderNodeMath"); div.operation = "MULTIPLY"
    div.inputs[1].default_value = 1.0 / mean
    nt.links.new(bw.outputs[0], div.inputs[0])
    pw = nt.nodes.new("ShaderNodeMath"); pw.operation = "POWER"
    pw.inputs[1].default_value = gamma
    nt.links.new(div.outputs[0], pw.inputs[0])
    cl = nt.nodes.new("ShaderNodeMath"); cl.operation = "MINIMUM"
    cl.inputs[1].default_value = max_gain
    nt.links.new(pw.outputs[0], cl.inputs[0])
    mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    mul.inputs["A"].default_value = (*colour, 1.0)
    nt.links.new(cl.outputs[0], mul.inputs["B"])
    out = mul.outputs["Result"]
    ao = nt.nodes.get("aomapTexture")
    if keep_ao and ao is not None:
        aom = nt.nodes.new("ShaderNodeMix"); aom.data_type = "RGBA"; aom.blend_type = "MULTIPLY"
        aom.inputs["Factor"].default_value = 1.0
        nt.links.new(out, aom.inputs["A"])
        nt.links.new(ao.outputs["Color"], aom.inputs["B"])
        out = aom.outputs["Result"]
    nt.links.new(out, bsdf.inputs["Base Color"])
    if roughness is not None:
        bsdf.inputs["Roughness"].default_value = roughness
    if alpha_boost != 1.0 and bsdf.inputs["Alpha"].is_linked:
        src = bsdf.inputs["Alpha"].links[0].from_socket
        ab = nt.nodes.new("ShaderNodeMath"); ab.operation = "MULTIPLY"; ab.use_clamp = True
        ab.inputs[1].default_value = alpha_boost
        nt.links.new(src, ab.inputs[0])
        nt.links.new(ab.outputs[0], bsdf.inputs["Alpha"])


def setup_hair_material(mat, colour, grey):
    c = Vector(colour).lerp(Vector((0.35, 0.34, 0.33)), min(1.0, grey))
    recolour_material(mat, tuple(c), gamma=1.3, max_gain=3.0, roughness=0.65)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    for name, val in (("Specular IOR Level", 0.15), ("Coat Weight", 0.0)):
        if name in bsdf.inputs:
            bsdf.inputs[name].default_value = val
    # Sheen gives a soft strand-like highlight
    mat.blend_method = "HASHED" if hasattr(mat, "blend_method") else None


def setup_skin(basemesh, spec):
    mat = basemesh.material_slots[0].material
    grp = next(n for n in mat.node_tree.nodes if n.type == "GROUP")
    vals = {"SSS strength": 0.4, "SSS radius scale": 0.8, "SSS radius R": 1.0, "SSS radius G": 0.42,
            "SSS radius B": 0.22, "Roughness": 0.5, "Clearcoat": 0.06, "Clearcoat Roughness": 0.35,
            "Pore strength": 0.12, "colorMixInStrength": 0.0}
    for k, v in vals.items():
        if k in grp.inputs:
            grp.inputs[k].default_value = v
    # tone adjustment inside the (per-character) group: HSV after the texture mix
    gt = grp.node_tree
    mix = gt.nodes["Mix"]; bc = gt.nodes["Bright/Contrast"]
    hsv = gt.nodes.new("ShaderNodeHueSaturation")
    hsv.inputs["Hue"].default_value = 0.5 + spec["skin_hue"]
    hsv.inputs["Saturation"].default_value = spec["skin_sat"]
    img = gt.nodes["DiffuseTexture"].image
    px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    rgb = px.reshape(-1, 4)[::5, :3]
    rgb = rgb[rgb.sum(1) > 0.03]
    tex_lum = float(np.median(rgb, 0) @ np.array([0.2126, 0.7152, 0.0722]))
    val = spec["skin_target_lum"] / max(tex_lum, 0.05)
    print("SKIN tex_lum=%.3f target=%.3f value=%.3f" % (tex_lum, spec["skin_target_lum"], val))
    hsv.inputs["Value"].default_value = val
    gt.links.new(mix.outputs[0], hsv.inputs["Color"])
    gt.links.new(hsv.outputs[0], bc.inputs["Color"])


def setup_eyes(eyes_obj, colour_name):
    (major, minor, ring), _ = EYE_COLOURS[colour_name]
    mat = eyes_obj.material_slots[0].material
    grp = next(n for n in mat.node_tree.nodes if n.type == "GROUP")
    grp.inputs["IrisMajorColor"].default_value = (*major, 1.0)
    grp.inputs["IrisMinorColor"].default_value = (*minor, 1.0)
    grp.inputs["IrisSection4Color"].default_value = (*ring, 1.0)
    grp.inputs["EyeWhiteColor"].default_value = (0.70, 0.66, 0.62, 1.0)
    # Cycles: a refractive cornea blocks shadow rays and darkens the whole eye. Make the
    # cornea (outer layer) a thin, mostly transparent glossy shell instead.
    grp.inputs["OuterLayerTransmission"].default_value = 0.0
    grp.inputs["OuterLayerColor"].default_value = (0.0, 0.0, 0.0, 1.0)
    grp.inputs["OuterLayerRoughness"].default_value = 0.02
    gt = grp.node_tree
    bsdf = next(n for n in gt.nodes if n.type == "BSDF_PRINCIPLED")
    info = gt.nodes["EyeCoordinateInfo"]
    amix = gt.nodes.new("ShaderNodeMix"); amix.data_type = "FLOAT"
    amix.inputs["A"].default_value = 0.12   # cornea alpha
    amix.inputs["B"].default_value = 1.0    # inner eye opaque
    gt.links.new(info.outputs["IsInRange"], amix.inputs["Factor"])
    gt.links.new(amix.outputs["Result"], bsdf.inputs["Alpha"])


# --------------------------------------------------------------------------- scene
def eval_bbox(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        oe = o.evaluated_get(dg)
        me = oe.to_mesh()
        for v in me.vertices:
            p = oe.matrix_world @ v.co
            mn = Vector(map(min, mn, p)); mx = Vector(map(max, mx, p))
        oe.to_mesh_clear()
    return mn, mx


def look_at(obj, target):
    d = target - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def area_light(name, loc, target, power, size, colour=(1, 1, 1), size_y=None):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy = power
    ld.color = colour
    ld.shape = "RECTANGLE" if size_y else "SQUARE"
    ld.size = size
    if size_y:
        ld.size_y = size_y
    lo = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.location = loc
    look_at(lo, target)
    return lo


def main(tune=None, dress=None):
    """One portrait. soldier/portrait.py reuses it: tune(spec) changes the person, and dress(basemesh, by_type) puts armour on
    them in place of the pressure suit (it returns the heights the framing needs), keeping what is already in the scene."""
    spec = build_spec(args.seed)
    if tune:
        tune(spec)
    g = gear.gear_spec(args.seed)
    if args.helmet != "auto":
        g["helmet"] = args.helmet == "on"
    print("PILOT SPEC", json.dumps({k: v for k, v in spec.items() if k not in ("targets", "expression_targets")}))
    print("PILOT EXPRESSION", spec["expression"], spec["expression_targets"])
    print("PILOT GEAR", json.dumps(g))
    print("PILOT TARGETS", len(spec["targets"]))

    # clean scene
    for o in [] if dress else list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    before = set(bpy.data.objects)

    hi = HumanService._create_default_human_info_dict()
    hi["name"] = f"pilot{args.seed}"
    hi["phenotype"] = spec["phenotype"]
    hi["targets"] = spec["targets"] + spec["expression_targets"]
    hi["eyes"] = "high-poly/high-poly.mhclo"
    hi["eyebrows"] = f"{spec['eyebrows']}/{spec['eyebrows']}.mhclo"
    hi["eyelashes"] = f"{spec['eyelashes']}/{spec['eyelashes']}.mhclo"
    hi["teeth"] = "teeth_base/teeth_base.mhclo"
    hi["tongue"] = "tongue01/tongue01.mhclo"
    hi["hair"] = "" if g["helmet"] or spec["hair"] in ("buzz", "bald") else f"{spec['hair']}/{spec['hair']}.mhclo"
    hi["skin_mhmat"] = f"{spec['skin']}/{spec['skin']}.mhmat"
    hi["skin_material_type"] = "ENHANCED_SSS"
    hi["eyes_material_type"] = "PROCEDURAL_EYES"
    hi["clothes"] = [args.clothes + ".mhclo"] if args.clothes else []
    ds = HumanService.get_default_deserialization_settings()
    ds["subdiv_levels"] = 1
    basemesh = HumanService.deserialize_from_dict(hi, ds)
    t_build = time.time() - T0

    objs = [o for o in bpy.data.objects if o.type == "MESH" and o not in before]
    by_type = {}
    for o in objs:
        ot = ObjectService.get_object_type(o)
        by_type.setdefault(ot, []).append(o)
    print("OBJECT TYPES", {k: [o.name for o in v] for k, v in by_type.items()})

    # ---- materials
    hair_col = HAIR_COLOURS[spec["hair_colour"]][0]
    for o in by_type.get("Hair", []):
        setup_hair_material(o.material_slots[0].material, hair_col, spec["grey"])
    brow_col = tuple(c * 0.8 for c in hair_col)
    for o in by_type.get("Eyebrows", []):
        recolour_material(o.material_slots[0].material, brow_col, gamma=1.0, max_gain=1.5, roughness=0.6,
                          alpha_boost=1.6)
    for o in by_type.get("Eyelashes", []):
        recolour_material(o.material_slots[0].material, (0.01, 0.008, 0.007), roughness=0.6)
    setup_skin(basemesh, spec)
    for o in by_type.get("Eyes", []):
        setup_eyes(o, spec["eye_colour"])
    for o in by_type.get("Clothes", []):
        recolour_material(o.material_slots[0].material, SUIT_COLOURS[spec["suit"]], gamma=0.3,
                          max_gain=1.4, roughness=0.8)

    # ---- pressure suit + helmet (procedural, fitted to this body)
    t_g = time.time()
    body = None if dress else gear.Body(basemesh, (by_type.get("Eyebrows") or [None])[0])
    cam_side = 1 if spec["head_turn"] > 0 else -1
    if dress:
        nf = dress(basemesh, by_type)
    else:
        gear_parts, nf, gear_mats = gear.build_suit_all(body, g, cam_side)
    helmet_top = None
    if g["helmet"]:
        hparts, helmet_top = gear.build_helmet(body, g, nf, gear_mats, cam_side=cam_side)
    print(f"GEAR built in {time.time() - t_g:.1f}s")

    # ---- framing from the eyes / head
    eyes = by_type["Eyes"][0]
    emn, emx = eval_bbox([eyes])
    eye_c = (emn + emx) / 2
    head_objs = by_type.get("Hair", []) + [eyes]
    hmn, hmx = eval_bbox(head_objs)
    top = max(hmx.z, eye_c.z + 0.12)
    if helmet_top is not None:
        top = max(top, helmet_top - 0.01)
    # frame: top of hair + margin down to upper chest
    # tight head-and-shoulders: the face must still read in a 192 px thumbnail; keep the top of the
    # neck ring and a hint of the chest unit at the bottom, the whole head/helmet in frame
    frame_top = top + 0.020
    frame_bot = max(eye_c.z - 0.232, min(eye_c.z - 0.19, nf.get("unit_top", eye_c.z - 0.2) - 0.026))
    frame_bot = nf.get("bottom", frame_bot)
    print("FRAME eye=%.3f ring=%.3f unit_top=%.3f top=%.3f h=%.3f" % (
        eye_c.z, nf["C"][2], nf.get("unit_top", 0), top, frame_top - frame_bot))
    target = Vector((eye_c.x, eye_c.y + 0.03, (frame_top + frame_bot) / 2))
    half_h = (frame_top - frame_bot) / 2
    if args.zoom != 1.0:
        half_h /= args.zoom
        target = Vector((eye_c.x, eye_c.y, eye_c.z))

    scene = bpy.context.scene
    cam_d = bpy.data.cameras.new("cam")
    cam_d.lens = 85
    cam_d.sensor_width = 36
    cam_d.sensor_fit = "VERTICAL"
    cam_d.sensor_height = 36
    fov = 2 * math.atan(18 / 85)
    dist = half_h / math.tan(fov / 2)
    cam = bpy.data.objects.new("cam", cam_d)
    scene.collection.objects.link(cam)
    a = math.radians(spec["head_turn"] if args.yaw is None else args.yaw)
    # character faces -Y
    cam.location = Vector((target.x + dist * math.sin(a), target.y - dist * math.cos(a), eye_c.z - 0.015))
    look_at(cam, target)
    # Re-aim so the vertical centre stays on target (eye-level camera, small tilt)
    scene.camera = cam

    # ---- lights (three point)
    ks = spec["key_side"]
    head_c = Vector((eye_c.x, eye_c.y + 0.06, eye_c.z))
    key = area_light("key", head_c + Vector((ks * 1.1, -1.2, 0.6)), head_c, 30, 1.2, (1.0, 0.96, 0.92))
    fill = area_light("fill", head_c + Vector((-ks * 1.4, -1.0, 0.1)), head_c, 8, 1.8, (0.9, 0.95, 1.0))
    rim = area_light("rim", head_c + Vector((-ks * 0.9, 1.2, 0.55)), head_c + Vector((0, 0, -0.05)), 60, 0.5,
                     (0.85, 0.92, 1.0), size_y=1.2)
    rim2 = area_light("rim2", head_c + Vector((ks * 0.9, 1.0, 0.4)), head_c, 25, 0.4, (1.0, 0.95, 0.9), size_y=1.0)

    # ---- world + backdrop
    world = bpy.data.worlds.new("world") if not scene.world else scene.world
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.012, 0.014, 0.018, 1)
    bg.inputs["Strength"].default_value = 1.0

    if not args.transparent:
        bpy.ops.mesh.primitive_plane_add(size=6)
        bd = bpy.context.active_object
        bd.name = "backdrop"
        back_dir = (target - cam.location).normalized()
        bd.location = target + back_dir * 1.6
        bd.rotation_euler = (-back_dir).to_track_quat("Z", "Y").to_euler()
        m = bpy.data.materials.new("backdrop")
        m.use_nodes = True
        nt = m.node_tree
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        em = nt.nodes.new("ShaderNodeEmission")
        tc = nt.nodes.new("ShaderNodeTexCoord")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        # radial gradient around a point slightly above centre
        vm = nt.nodes.new("ShaderNodeVectorMath"); vm.operation = "DISTANCE"
        vm.inputs[1].default_value = (0.08, 0.15, 0)
        nt.links.new(tc.outputs["Object"], vm.inputs[0])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = (0.055, 0.065, 0.080, 1)
        ramp.color_ramp.elements[1].position = 1.5
        ramp.color_ramp.elements[1].position = 1.0
        ramp.color_ramp.elements[1].color = (0.006, 0.007, 0.010, 1)
        mth = nt.nodes.new("ShaderNodeMath"); mth.operation = "MULTIPLY"; mth.inputs[1].default_value = 0.85
        nt.links.new(vm.outputs["Value"], mth.inputs[0])
        nt.links.new(mth.outputs[0], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], em.inputs["Color"])
        em.inputs["Strength"].default_value = 1.0
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        bd.data.materials.append(m)
        bd.visible_diffuse = False
        bd.visible_glossy = False
        bd.visible_shadow = False
        bd.visible_transmission = False
        bd.visible_volume_scatter = False

    # ---- render settings
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    if not args.cpu:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "METAL"
            prefs.get_devices()
            for d in prefs.devices:
                d.use = True
            cy.device = "GPU"
        except Exception as e:  # noqa
            print("GPU setup failed, using CPU", e)
            cy.device = "CPU"
    cy.samples = args.samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.max_bounces = 8
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 3
    cy.transmission_bounces = 8
    cy.transparent_max_bounces = 128   # layered alpha hair cards need many
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    scene.render.resolution_x = args.size
    scene.render.resolution_y = args.size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = bool(args.transparent)
    fmt = args.format or ("WEBP" if args.out.lower().endswith(".webp") else "PNG")
    scene.render.image_settings.file_format = fmt
    scene.render.image_settings.color_mode = "RGBA" if args.transparent else "RGB"
    if fmt == "WEBP":
        scene.render.image_settings.quality = args.quality
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    scene.view_settings.exposure = 0.0
    scene.render.filepath = os.path.abspath(args.out)

    if args.save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.save_blend))

    print("DEVICE", cy.device, [d.name for d in bpy.context.preferences.addons["cycles"].preferences.devices if d.use])
    t1 = time.time()
    bpy.ops.render.render(write_still=True)
    t_render = time.time() - t1
    if args.traits:
        traits = {
            "seed": args.seed, "sex": spec["sex"], "age": spec["years"],
            "ethnicity": dict(sorted(spec["race"].items(), key=lambda kv: -kv[1])),
            "skin": spec["skin"], "eye_colour": spec["eye_colour"], "hair_colour": spec["hair_colour"],
            "hair": None if g["helmet"] else spec["hair"], "expression": spec["expression"],
            "helmet": bool(g["helmet"]), "suit_colour": g["suit"], "chest_unit": g.get("chest_unit"),
            "squadron_no": g.get("squadron_no"),
        }
        if g["helmet"]:
            traits.update({"helmet_paint": g["helmet_paint"], "visor": g["visor"], "o2_mask": g.get("mask")})
        with open(args.traits, "w", encoding="utf-8") as f:
            json.dump(traits, f, indent=1)
    print(f"PILOT DONE seed={args.seed} build={t_build:.1f}s render={t_render:.1f}s total={time.time() - T0:.1f}s "
          f"-> {args.out}")


main()
