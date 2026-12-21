"""Procedural pilot gear (library + used by make_pilot.py): pressure suit fitted from the MPFB body
mesh, neck seal ring, shoulder pads, chest life-support unit (3 layouts), corrugated hoses, squadron
patch, and a military flight helmet fitted to the head (raised tinted visor lying flush on the shell,
centre visor track + knob, ear cups, bayonet receivers, optional hanging oxygen mask, comm cable,
reflective rear tape, squadron number).

Conventions: world space, character faces -Y, +X is the character's left, Z up, metres. Everything
is built from the basemesh's *unmodified* coordinates (shape keys applied, modifiers ignored), i.e.
the rest pose; gear objects are plain meshes linked to the scene collection (not parented/skinned).

Public API (stable; keep backward compatible - other pipelines import this module):

  gear_spec(seed) -> dict
      Seeded gear choices, JSON-serialisable. Keys: helmet (bool), suit, helmet_paint, stripe (or None),
      visor, patch, patch_star, mic_side, plate_paint, leds, anodized, housing ("paint"|"dark": visor
      track colour), squadron_no, mask ("hanging"|"none"), mask_side, mask_col,
      chest_unit ("panel"|"twin"|"strip"), hose_var. Callers may override any key (e.g. g["helmet"] = False) before building.
  Body(basemesh, eyebrows=None)
      Snapshot of an MPFB basemesh: .co (world vertex coords), .polys, .groups (vertex-group name ->
      indices), .body_mask, .joint(name), .brow_top (from the eyebrows proxy, optional).
  build_suit_all(body, g, cam_side, depth=0.55) -> (parts, nf, mats)
      Suit + neck ring + shoulder pads + chest unit + hoses + patch (patch on the cam_side = +1/-1
      shoulder). depth = how far below the neck ring the suit extends (large value -> full body).
      nf = neck frame dict {C, a, u, w, rx, ry, unit_bottom, unit_top}; mats = shared materials dict.
  build_helmet(body, g, nf, mats, cam_side=None) -> (parts, top_z)
      Flight helmet; needs nf/mats from build_suit_all and the human built WITHOUT hair.
      cam_side (+1/-1) puts the squadron number and comm cable on the side facing the camera.
  dress_pilot(basemesh, seed_or_spec, cam_side=1, helmet=None, eyebrows=None, depth=0.55) -> dict
      Convenience wrapper: {"g", "body", "parts", "nf", "mats", "helmet_top"}.
  Lower-level builders (also stable): build_suit(body, g, mats, depth=0.55), neck_frame(body),
  suit_materials(g, C), build_ring(nf, mats, body_bvh=None), build_shoulders(body, bvh, nf, g, mats),
  build_chest_unit(bvh, nf, g, mats), build_hoses(bvh, nf, ports, mats, var=None),
  build_patch(body, bvh, side, g, mats).
  Utilities other pipelines use (keep signatures): NB, mat_simple, mat_paint, mat_fabric, mat_padding,
  mat_rubber, new_mesh_obj, from_bmesh, tube, corrugated, cylinder, rounded_box, sphere, place,
  frame_from_z, catmull_rom, vertex_normals, square_to_superdisc, text_decal.
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# --------------------------------------------------------------------------- palettes (linear)
SUIT_PALETTE = {
    "white":  {"base": (0.62, 0.61, 0.58), "accent": (0.10, 0.105, 0.11), "w": 2},
    "orange": {"base": (0.50, 0.12, 0.025), "accent": (0.075, 0.08, 0.085), "w": 3},
    "olive":  {"base": (0.10, 0.11, 0.05), "accent": (0.035, 0.037, 0.035), "w": 2.5},
    "slate":  {"base": (0.13, 0.14, 0.15), "accent": (0.035, 0.037, 0.04), "w": 2},
    "navy":   {"base": (0.025, 0.035, 0.075), "accent": (0.09, 0.09, 0.095), "w": 2},
}
HELMET_PAINT = {  # military composite finishes
    "white": (0.62, 0.62, 0.60), "light_grey": (0.30, 0.32, 0.33), "gunmetal": (0.045, 0.05, 0.055),
    "olive": (0.075, 0.085, 0.040), "tan": (0.26, 0.20, 0.12), "navy": (0.022, 0.032, 0.065),
    "dark_grey": (0.085, 0.09, 0.095),
}
STRIPE = {"white": (0.75, 0.75, 0.73), "black": (0.02, 0.02, 0.022), "orange": (0.6, 0.15, 0.02),
          "yellow": (0.65, 0.42, 0.02), "red": (0.45, 0.03, 0.02), "blue": (0.03, 0.10, 0.40)}
ANODIZED = {"blue": (0.04, 0.12, 0.35), "red": (0.35, 0.03, 0.02), "gold": (0.60, 0.40, 0.08),
            "gunmetal": (0.06, 0.065, 0.07), "orange": (0.55, 0.16, 0.03), "teal": (0.02, 0.20, 0.18)}
VISORS = {  # base colour, metallic, roughness
    "smoke": ((0.03, 0.032, 0.035), 0.3, 0.04),
    "gold": ((0.85, 0.55, 0.20), 1.0, 0.07),
    "amber": ((0.30, 0.12, 0.02), 0.5, 0.05),
    "blue": ((0.10, 0.25, 0.55), 0.9, 0.06),
}
PATCH_COLS = [((0.02, 0.05, 0.20), (0.75, 0.55, 0.05)), ((0.25, 0.02, 0.02), (0.8, 0.8, 0.75)),
              ((0.02, 0.02, 0.02), (0.6, 0.12, 0.02)), ((0.05, 0.12, 0.05), (0.8, 0.75, 0.6)),
              ((0.55, 0.45, 0.05), (0.02, 0.02, 0.03))]


CHEST_UNITS = ("panel", "twin", "strip")


def gear_spec(seed):
    """Gear choices from an independent RNG so the character's face/body stay unchanged.
    Returns a plain JSON-serialisable dict (see module docstring for the keys)."""
    rng = random.Random(seed * 7919 + 1013)
    g = {}
    g["helmet"] = rng.random() < 0.4
    keys = sorted(SUIT_PALETTE)
    # suit colour from its own stream (constant picked so the seed 1-8 demo set shows the whole palette)
    g["suit"] = random.Random(seed * 104729 + 26).choices(keys, weights=[SUIT_PALETTE[k]["w"] for k in keys])[0]
    rng.random()
    g["helmet_paint"] = rng.choice(sorted(HELMET_PAINT))
    g["stripe"] = rng.choice(sorted(STRIPE))
    g["visor"] = rng.choice(sorted(VISORS))
    g["patch"] = rng.randrange(len(PATCH_COLS))
    g["patch_star"] = rng.choice([4, 5, 6])
    g["mic_side"] = rng.choice([-1, 1])
    g["plate_paint"] = rng.random() < 0.5   # shoulder plates painted like the helmet vs dark composite
    g["leds"] = [rng.random() for _ in range(6)]
    g["anodized"] = rng.choice(sorted(ANODIZED))
    # later additions: separate stream so the choices above stay stable per seed
    r2 = random.Random(seed * 15485863 + 77)
    if r2.random() < 0.5:
        g["stripe"] = None                      # most military shells carry no stripe
    g["housing"] = r2.choice(["paint", "paint", "dark"])
    g["squadron_no"] = r2.randrange(1, 100)
    g["mask"] = "hanging" if r2.random() < 0.45 else "none"
    g["mask_side"] = g["mic_side"]
    g["mask_col"] = r2.choice(["dark", "dark", "grey"])
    g["chest_unit"] = r2.choice(CHEST_UNITS)
    g["hose_var"] = [round(r2.uniform(-1, 1), 3) for _ in range(4)]
    return g


# --------------------------------------------------------------------------- small helpers
def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def new_mesh_obj(name, verts, faces, mats=(), mat_idx=None, smooth=True, coll=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    me.validate()
    for m in mats:
        me.materials.append(m)
    if mat_idx is not None and len(me.polygons) == len(mat_idx):
        me.polygons.foreach_set("material_index", np.asarray(mat_idx, dtype=np.int32))
    if smooth:
        me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    return ob


def from_bmesh(name, bm, mats=(), smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    if smooth:
        me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def add_bevel(ob, width, segments=3, angle=35, harden=False):
    m = ob.modifiers.new("bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle)
    m.profile = 0.5
    if harden:
        m.harden_normals = True
    return m


def frame_from_z(z, hint=Vector((0, -1, 0))):
    """Rotation matrix whose local Z = z and local -Y ~ hint."""
    z = Vector(z).normalized()
    y = -(Vector(hint) - z * Vector(hint).dot(z))
    if y.length < 1e-6:
        y = Vector((0, 0, 1)) - z * z.z
    y.normalize()
    x = y.cross(z)
    return Matrix((x, y, z)).transposed()


def place(ob, loc, rot3=None, scale=None):
    m = Matrix.Translation(Vector(loc))
    if rot3 is not None:
        m = m @ rot3.to_4x4()
    if scale is not None:
        m = m @ Matrix.Diagonal((*scale, 1.0))
    ob.matrix_world = m
    return ob


def rounded_box(name, size, bevel, mats, segments=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    ob = from_bmesh(name, bm, mats, smooth=True)
    add_bevel(ob, bevel, segments, harden=True)
    return ob


def cylinder(name, r, depth, mats, seg=32, bevel=0.0, bevel_seg=2, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r,
                          radius2=r if r2 is None else r2, depth=depth)
    ob = from_bmesh(name, bm, mats, smooth=True)
    if bevel > 0:
        add_bevel(ob, bevel, bevel_seg, harden=True)
    return ob


def sphere(name, r, mats, seg=24, rings=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    return from_bmesh(name, bm, mats, smooth=True)


def catmull_rom(pts, n=24):
    P = [np.asarray(p, dtype=float) for p in pts]
    P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for t in np.linspace(0, 1, n, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-2])
    return np.array(out)


def resample(pts, step):
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    n = max(2, int(s[-1] / step) + 1)
    ss = np.linspace(0, s[-1], n)
    return np.stack([np.interp(ss, s, pts[:, k]) for k in range(3)], 1), ss


def tube(name, pts, radius, mats, seg=16, rfunc=None, cap=True, step=0.002):
    """Sweep a circle along a polyline (parallel-transport frames). rfunc(s) -> radius."""
    pts, ss = resample(np.asarray(pts, dtype=float), step)
    T = np.gradient(pts, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    N = np.cross(T[0], [0, 0, 1.0])
    if np.linalg.norm(N) < 1e-3:
        N = np.cross(T[0], [1.0, 0, 0])
    N /= np.linalg.norm(N)
    verts, faces = [], []
    ang = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    for i, (p, t) in enumerate(zip(pts, T)):
        N = N - t * N.dot(t)
        N /= np.linalg.norm(N)
        B = np.cross(t, N)
        r = rfunc(ss[i]) if rfunc else radius
        for a in ang:
            verts.append(p + r * (math.cos(a) * N + math.sin(a) * B))
    m = len(pts)
    for i in range(m - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    if cap:
        verts.append(pts[0]); faces += [(len(verts) - 1, (j + 1) % seg, j) for j in range(seg)]
        verts.append(pts[-1]); c = len(verts) - 1
        faces += [(c, (m - 1) * seg + j, (m - 1) * seg + (j + 1) % seg) for j in range(seg)]
    return new_mesh_obj(name, verts, faces, mats)


# --------------------------------------------------------------------------- shader helpers
class NB:
    """Tiny node-graph builder."""

    def __init__(self, mat):
        mat.use_nodes = True
        self.nt = mat.node_tree
        for n in list(self.nt.nodes):
            self.nt.nodes.remove(n)
        self.out = self.nt.nodes.new("ShaderNodeOutputMaterial")

    def node(self, t, **inputs):
        n = self.nt.nodes.new(t)
        for k, v in inputs.items():
            self.set(n.inputs[k], v)
        return n

    def set(self, sock, v):
        if hasattr(v, "is_linked") or hasattr(v, "links"):   # a socket
            self.nt.links.new(v, sock)
        elif isinstance(v, (tuple, list)) and len(v) == 3 and sock.type == "RGBA":
            sock.default_value = (*map(float, v), 1.0)
        elif isinstance(v, (tuple, list, np.ndarray)):
            sock.default_value = tuple(map(float, v))
        else:
            sock.default_value = float(v) if isinstance(v, (np.floating, np.integer)) else v

    def math(self, op, a, b=0.0, c=None, clamp=False):
        n = self.nt.nodes.new("ShaderNodeMath")
        n.operation = op
        n.use_clamp = clamp
        self.set(n.inputs[0], a)
        self.set(n.inputs[1], b)
        if c is not None:
            self.set(n.inputs[2], c)
        return n.outputs[0]

    def mix(self, fac, a, b):
        n = self.nt.nodes.new("ShaderNodeMix")
        n.data_type = "RGBA"
        self.set(n.inputs["Factor"], fac)
        self.set(n.inputs["A"], a)
        self.set(n.inputs["B"], b)
        return n.outputs["Result"]

    def mixf(self, fac, a, b):
        n = self.nt.nodes.new("ShaderNodeMix")
        n.data_type = "FLOAT"
        self.set(n.inputs["Factor"], fac)
        self.set(n.inputs["A"], a)
        self.set(n.inputs["B"], b)
        return n.outputs["Result"]

    def xyz(self, coord="Object"):
        tc = self.nt.nodes.new("ShaderNodeTexCoord")
        sep = self.nt.nodes.new("ShaderNodeSeparateXYZ")
        self.nt.links.new(tc.outputs[coord], sep.inputs[0])
        return sep.outputs[0], sep.outputs[1], sep.outputs[2], tc

    def bsdf(self, **kw):
        b = self.node("ShaderNodeBsdfPrincipled")
        for k, v in kw.items():
            self.set(b.inputs[k], v)
        self.nt.links.new(b.outputs[0], self.out.inputs["Surface"])
        return b

    def bump(self, height, strength, distance, normal=None):
        b = self.node("ShaderNodeBump", Strength=strength, Distance=distance)
        self.set(b.inputs["Height"], height)
        if normal is not None:
            self.set(b.inputs["Normal"], normal)
        return b.outputs["Normal"]


def mat_simple(name, base, rough, metallic=0.0, coat=0.0, coat_rough=0.05, spec=0.5, noise_rough=0.0,
               emission=None, emission_strength=0.0, aniso=0.0):
    m = bpy.data.materials.new(name)
    nb = NB(m)
    kw = {"Base Color": base, "Roughness": rough, "Metallic": metallic,
          "Coat Weight": coat, "Coat Roughness": coat_rough, "Specular IOR Level": spec}
    if aniso:
        kw["Anisotropic"] = aniso
    if emission is not None:
        kw["Emission Color"] = emission
        kw["Emission Strength"] = emission_strength
    b = nb.bsdf(**kw)
    if noise_rough:
        x, y, z, tc = nb.xyz()
        nz = nb.node("ShaderNodeTexNoise", Scale=180.0, Detail=4.0)
        nb.set(nz.inputs["Vector"], tc.outputs["Object"])
        r = nb.math("MULTIPLY_ADD", nz.outputs["Fac"], noise_rough, rough - noise_rough * 0.5)
        nb.set(b.inputs["Roughness"], r)
        nb.set(b.inputs["Normal"], nb.bump(nz.outputs["Fac"], 0.04, 0.001))
    return m


def mat_paint(name, base, stripe=None, stripe_w=0.013, rough=0.32, scuff=0.35):
    """Glossy painted composite with a centre stripe (object-space X) and faint wear."""
    m = bpy.data.materials.new(name)
    nb = NB(m)
    x, y, z, tc = nb.xyz()
    col = base
    if stripe is not None:
        ax = nb.math("ABSOLUTE", x)
        band = nb.math("LESS_THAN", ax, stripe_w)
        pin = nb.math("MULTIPLY", nb.math("GREATER_THAN", ax, stripe_w + 0.004),
                      nb.math("LESS_THAN", ax, stripe_w + 0.0065))
        top = nb.math("GREATER_THAN", z, -0.02)
        f = nb.math("MULTIPLY", nb.math("MAXIMUM", band, pin), top)
        col = nb.mix(f, base, stripe)
    nz = nb.node("ShaderNodeTexNoise", Scale=60.0, Detail=8.0, Roughness=0.65)
    nb.set(nz.inputs["Vector"], tc.outputs["Object"])
    wear = nb.math("POWER", nz.outputs["Fac"], 4.0)
    r = nb.math("MULTIPLY_ADD", wear, scuff, rough)
    col = nb.mix(nb.math("MULTIPLY", wear, 0.25), col, (0.05, 0.05, 0.05))
    fine = nb.node("ShaderNodeTexNoise", Scale=900.0, Detail=2.0)
    nb.set(fine.inputs["Vector"], tc.outputs["Object"])
    nb.bsdf(**{"Base Color": col, "Roughness": r, "Coat Weight": 0.6, "Coat Roughness": 0.08,
               "Specular IOR Level": 0.5, "Normal": nb.bump(fine.outputs["Fac"], 0.03, 0.0005)})
    return m


def mat_fabric(name, base, accent, C, quilt=True, sheen=0.5):
    """Padded technical suit fabric: ripstop grid, quilted yoke in an accent colour, panel seams
    with stitching. Object space == world space for the suit (object at origin). C = ring centre."""
    m = bpy.data.materials.new(name)
    nb = NB(m)
    x, y, z, tc = nb.xyz()
    co = tc.outputs["Object"]
    cz = C[2]
    ax = nb.math("ABSOLUTE", x)
    # yoke seam: V-line across chest/back, rising towards the shoulders
    yoke = nb.math("SUBTRACT", z, nb.math("MULTIPLY_ADD", ax, 0.35, cz - 0.085))
    yoke_seam = nb.math("LESS_THAN", nb.math("ABSOLUTE", yoke), 0.0018)
    above = nb.math("GREATER_THAN", yoke, 0.0)
    # vertical front/back panel seams and the side seams below the yoke
    vs = nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", ax, 0.085)), 0.0015)
    vs = nb.math("MULTIPLY", vs, nb.math("LESS_THAN", yoke, 0.0))
    seams = nb.math("MAXIMUM", yoke_seam, vs)
    # stitching: dashed rows 4 mm either side of the seams
    st_rows = nb.math("MAXIMUM",
                      nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", nb.math("ABSOLUTE", yoke), 0.0045)), 0.0006),
                      nb.math("MULTIPLY", nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", nb.math("ABSOLUTE", nb.math("SUBTRACT", ax, 0.085)), 0.0045)), 0.0006),
                              nb.math("LESS_THAN", yoke, 0.0)))
    dash = nb.math("GREATER_THAN", nb.math("SINE", nb.math("MULTIPLY", nb.math("ADD", nb.math("ADD", x, y), z), 1300.0)), 0.0)
    stitch = nb.math("MULTIPLY", st_rows, dash)
    height = nb.math("MULTIPLY", seams, -1.0)
    # quilting (yoke only): diamond cells; u/v chosen so both front and top surfaces get diamonds
    if quilt:
        u = nb.math("SUBTRACT", nb.math("ADD", x, z), y)
        v = nb.math("ADD", nb.math("SUBTRACT", x, z), y)
        k = 2 * math.pi / 0.055
        su = nb.math("ABSOLUTE", nb.math("SINE", nb.math("MULTIPLY", u, k)))
        sv = nb.math("ABSOLUTE", nb.math("SINE", nb.math("MULTIPLY", v, k)))
        q = nb.math("POWER", nb.math("MINIMUM", su, sv), 0.35)
        qh = nb.math("MULTIPLY", nb.math("SUBTRACT", q, 1.0), above)
        height = nb.math("MULTIPLY_ADD", qh, 0.6, height)
    height = nb.math("MULTIPLY_ADD", stitch, 0.15, height)
    # ripstop: fine grid of heavier threads every 5 mm + weave noise
    rs = []
    for axis_out in (x, z, y):
        s = nb.math("ABSOLUTE", nb.math("SINE", nb.math("MULTIPLY", axis_out, 2 * math.pi / 0.005)))
        rs.append(nb.math("GREATER_THAN", s, 0.96))
    rip = nb.math("MAXIMUM", nb.math("MAXIMUM", rs[0], rs[1]), rs[2])
    weave = nb.node("ShaderNodeTexNoise", Scale=1400.0, Detail=1.0)
    nb.set(weave.inputs["Vector"], co)
    fine = nb.math("MULTIPLY_ADD", rip, 0.5, weave.outputs["Fac"])
    # soft fabric wrinkles (distorted low-frequency noise)
    wr = nb.node("ShaderNodeTexNoise", Scale=14.0, Detail=3.0, Roughness=0.5, Distortion=1.5)
    nb.set(wr.inputs["Vector"], co)
    n0 = nb.bump(wr.outputs["Fac"], 0.35, 0.012)
    n1 = nb.bump(height, 0.7, 0.006, normal=n0)
    n2 = nb.bump(fine, 0.12, 0.0004, normal=n1)
    # colour: accent yoke, darker seams, slightly lighter stitching, subtle mottling
    col = nb.mix(above, base, accent)
    mott = nb.node("ShaderNodeTexNoise", Scale=25.0, Detail=6.0)
    nb.set(mott.inputs["Vector"], co)
    col = nb.mix(nb.math("MULTIPLY", mott.outputs["Fac"], 0.25), col, (0.03, 0.03, 0.03))
    col = nb.mix(nb.math("MULTIPLY", seams, 0.6), col, (0.01, 0.01, 0.01))
    col = nb.mix(nb.math("MULTIPLY", stitch, 0.5), col, (0.45, 0.44, 0.40))
    rough = nb.math("MULTIPLY_ADD", fine, 0.08, 0.62)
    nb.bsdf(**{"Base Color": col, "Roughness": rough, "Sheen Weight": sheen, "Sheen Roughness": 0.35,
               "Sheen Tint": (0.9, 0.9, 0.9), "Specular IOR Level": 0.35, "Normal": n2})
    return m


def mat_padding(name, base, pitch=0.014, mode="diamond"):
    """Liner / padded fabric: stitched quilting (diamond cells or horizontal channels)."""
    m = bpy.data.materials.new(name)
    nb = NB(m)
    x, y, z, tc = nb.xyz()
    k = 2 * math.pi / pitch
    if mode == "channels":
        h = nb.math("POWER", nb.math("ABSOLUTE", nb.math("SINE", nb.math("MULTIPLY", z, k / 2))), 0.4)
    else:
        u = nb.math("SUBTRACT", nb.math("ADD", x, z), y)
        v = nb.math("ADD", nb.math("SUBTRACT", x, z), y)
        su = nb.math("ABSOLUTE", nb.math("SINE", nb.math("MULTIPLY", u, k / 2)))
        sv = nb.math("ABSOLUTE", nb.math("SINE", nb.math("MULTIPLY", v, k / 2)))
        h = nb.math("POWER", nb.math("MINIMUM", su, sv), 0.4)
    nz = nb.node("ShaderNodeTexNoise", Scale=700.0, Detail=3.0)
    nb.set(nz.inputs["Vector"], tc.outputs["Object"])
    nrm = nb.bump(nz.outputs["Fac"], 0.15, 0.0005, normal=nb.bump(h, 0.35, 0.002))
    nb.bsdf(**{"Base Color": base, "Roughness": 0.55, "Sheen Weight": 0.4, "Sheen Roughness": 0.4,
               "Specular IOR Level": 0.4, "Normal": nrm})
    return m


def mat_rubber(name, base=(0.012, 0.012, 0.013), rough=0.55):
    return mat_simple(name, base, rough, spec=0.4, noise_rough=0.15)


def mat_emblem(name, bg, fg, points):
    """Squadron patch: embroidered border ring, coloured field, N-point star + wing bar (UV disc)."""
    m = bpy.data.materials.new(name)
    nb = NB(m)
    tc = nb.nt.nodes.new("ShaderNodeTexCoord")
    sep = nb.nt.nodes.new("ShaderNodeSeparateXYZ")
    nb.nt.links.new(tc.outputs["UV"], sep.inputs[0])
    u = nb.math("SUBTRACT", sep.outputs[0], 0.5)
    v = nb.math("SUBTRACT", sep.outputs[1], 0.5)
    r = nb.math("SQRT", nb.math("ADD", nb.math("MULTIPLY", u, u), nb.math("MULTIPLY", v, v)))
    th = nb.math("ARCTAN2", u, v)
    border = nb.math("GREATER_THAN", r, 0.41)
    ring2 = nb.math("MULTIPLY", nb.math("GREATER_THAN", r, 0.34), nb.math("LESS_THAN", r, 0.36))
    # star: radius limit modulated by angle
    lim = nb.math("MULTIPLY_ADD", nb.math("POWER", nb.math("ABSOLUTE", nb.math("COSINE", nb.math("MULTIPLY", th, points / 2.0))), 3.0), 0.17, 0.07)
    star = nb.math("LESS_THAN", r, lim)
    bar = nb.math("MULTIPLY", nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("ADD", v, 0.0)), 0.025),
                  nb.math("LESS_THAN", nb.math("ABSOLUTE", u), 0.30))
    bar = nb.math("MULTIPLY", bar, nb.math("GREATER_THAN", r, 0.14))
    fgm = nb.math("MAXIMUM", nb.math("MAXIMUM", star, bar), ring2)
    col = nb.mix(fgm, bg, fg)
    col = nb.mix(border, col, fg)
    thread = nb.node("ShaderNodeTexWave", Scale=180.0)
    thread.wave_type = "BANDS"
    thread.bands_direction = "DIAGONAL"
    nb.set(thread.inputs["Vector"], tc.outputs["UV"])
    h = nb.math("MULTIPLY_ADD", nb.math("MAXIMUM", border, fgm), 0.6, nb.math("MULTIPLY", thread.outputs["Fac"], 0.3))
    nb.bsdf(**{"Base Color": col, "Roughness": 0.55, "Sheen Weight": 0.6, "Sheen Roughness": 0.3,
               "Normal": nb.bump(h, 0.5, 0.0008)})
    return m


def mat_screen(name):
    m = bpy.data.materials.new(name)
    nb = NB(m)
    tc = nb.nt.nodes.new("ShaderNodeTexCoord")
    sep = nb.nt.nodes.new("ShaderNodeSeparateXYZ")
    nb.nt.links.new(tc.outputs["UV"], sep.inputs[0])
    lines = nb.math("GREATER_THAN", nb.math("SINE", nb.math("MULTIPLY", sep.outputs[1], 70.0)), 0.55)
    wave = nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", sep.outputs[1],
                   nb.math("MULTIPLY_ADD", nb.math("SINE", nb.math("MULTIPLY", sep.outputs[0], 25.0)), 0.15, 0.5))), 0.04)
    e = nb.math("MAXIMUM", nb.math("MULTIPLY", lines, 0.25), wave)
    col = nb.mix(e, (0.0, 0.01, 0.006), (0.1, 0.9, 0.5))
    nb.bsdf(**{"Base Color": (0.005, 0.006, 0.006), "Roughness": 0.08, "Emission Color": col,
               "Emission Strength": 2.5})
    return m


# --------------------------------------------------------------------------- body data
class Body:
    def __init__(self, basemesh, eyebrows=None):
        self.ob = basemesh
        states = [(m, m.show_viewport) for m in basemesh.modifiers]
        for m, _ in states:
            m.show_viewport = False
        dg = bpy.context.evaluated_depsgraph_get()
        oe = basemesh.evaluated_get(dg)
        me = oe.to_mesh()
        n = len(me.vertices)
        co = np.empty(n * 3, dtype=np.float64)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        mw = np.array(basemesh.matrix_world)
        self.co = co @ mw[:3, :3].T + mw[:3, 3]
        self.polys = [tuple(p.vertices) for p in me.polygons]
        oe.to_mesh_clear()
        for m, s in states:
            m.show_viewport = s
        names = {vg.index: vg.name for vg in basemesh.vertex_groups}
        mem = {}
        for v in basemesh.data.vertices:
            for ge in v.groups:
                if ge.weight > 0.5:
                    mem.setdefault(names[ge.group], []).append(v.index)
        self.groups = {k: np.array(v) for k, v in mem.items()}
        self.body_mask = np.zeros(n, bool)
        self.body_mask[self.groups["body"]] = True
        self.brow_top = None
        if eyebrows is not None:
            oe = eyebrows.evaluated_get(dg)
            m2 = oe.to_mesh()
            zs = [(eyebrows.matrix_world @ v.co).z for v in m2.vertices]
            oe.to_mesh_clear()
            self.brow_top = max(zs)

    def joint(self, name):
        return self.co[self.groups[name]].mean(0)


# --------------------------------------------------------------------------- suit
def taubin(V, F, boundary, iters=20, lam=0.5, mu=-0.53):
    n = len(V)
    rows, cols = [], []
    for f in F:
        k = len(f)
        for i in range(k):
            rows += [f[i], f[(i + 1) % k]]
            cols += [f[(i + 1) % k], f[i]]
    rows = np.array(rows); cols = np.array(cols)
    # unique edges
    key = np.unique(rows * n + cols)
    rows, cols = key // n, key % n
    deg = np.bincount(rows, minlength=n).astype(float)
    deg[deg == 0] = 1
    V = V.copy()
    free = ~boundary
    for _ in range(iters):
        for f in (lam, mu):
            avg = np.zeros_like(V)
            np.add.at(avg, rows, V[cols])
            avg /= deg[:, None]
            V[free] += f * (avg[free] - V[free])
    return V


def vertex_normals(V, F):
    Nv = np.zeros_like(V)
    for f in F:
        if len(f) == 4:
            a, b, c, d = f
            n = np.cross(V[c] - V[a], V[d] - V[b])
        else:
            a, b, c = f[:3]
            n = np.cross(V[b] - V[a], V[c] - V[a])
        for i in f:
            Nv[i] += n
    Nv /= np.maximum(np.linalg.norm(Nv, axis=1, keepdims=True), 1e-9)
    return Nv


def boundary_verts(F, n):
    from collections import Counter
    ec = Counter()
    for f in F:
        k = len(f)
        for i in range(k):
            a, b = f[i], f[(i + 1) % k]
            ec[(min(a, b), max(a, b))] += 1
    bnd = np.zeros(n, bool)
    for (a, b), c in ec.items():
        if c == 1:
            bnd[a] = bnd[b] = True
    return bnd


def neck_frame(body):
    jn, jh = body.joint("joint-neck"), body.joint("joint-head")
    a = jh - jn
    a /= np.linalg.norm(a)
    u = np.array([1.0, 0, 0]) - a * a[0]
    u /= np.linalg.norm(u)
    w = np.cross(a, u)          # points to -Y (front) when a ~ +Z?  check sign below
    if w[1] > 0:
        w = -w
    C = jn - a * 0.006
    # neck cross-section in the ring plane
    d = (body.co - C) @ a
    rel = body.co - C
    pu, pw = rel @ u, rel @ w
    sel = body.body_mask & (np.abs(d) < 0.008) & (np.hypot(pu, pw) < 0.10)
    u0, u1 = np.percentile(pu[sel], [1, 99])
    w0, w1 = np.percentile(pw[sel], [1, 99])
    C = C + u * (u0 + u1) / 2 + w * (w0 + w1) / 2
    return {"C": C, "a": a, "u": u, "w": w, "rx": (u1 - u0) / 2, "ry": (w1 - w0) / 2}


def build_suit(body, g, mats, depth=0.55):
    """Pressure-suit shell: the body surface below the neck ring (down to `depth` m below the ring
    centre; use a large value for a full-body suit), smoothed, thickened and folded. Hides the skin
    under it with a MASK modifier on the basemesh. Returns (suit_obj, nf, suit_bvh, (V, F))."""
    nf = neck_frame(body)
    C, a = nf["C"], nf["a"]
    co = body.co
    d = (co - C) @ a
    keep = body.body_mask & (d < -0.002) & (co[:, 2] > C[2] - depth)
    idx = -np.ones(len(co), int)
    kept = np.nonzero(keep)[0]
    idx[kept] = np.arange(len(kept))
    F = [tuple(idx[list(p)]) for p in body.polys if all(keep[list(p)])]
    V = co[kept].copy()
    bnd = boundary_verts(F, len(V))
    V = taubin(V, F, bnd, iters=25)
    N = vertex_normals(V, F)
    dd = (V - C) @ a
    # thickness: bulky over torso/arms, tapering into the ring at the neck
    off = 0.010 + 0.014 * smoothstep(0.0, 0.05, -dd)
    # soft folds: low-frequency noise + a few horizontal creases on the upper arms
    fold = np.array([noise.noise(Vector(p * 9.0)) for p in V])
    fold2 = np.array([noise.noise(Vector(p * 22.0 + 3.1)) for p in V])
    crease = np.array([noise.noise(Vector(p * np.array([7.0, 7.0, 30.0]) + 7.7)) for p in V])
    off = off + (0.0045 * fold + 0.0018 * fold2 + 0.0022 * crease) * smoothstep(0.0, 0.06, -dd)
    V = V + N * off[:, None]
    V = taubin(V, F, bnd, iters=4)
    suit = new_mesh_obj("suit", V, F, [mats["fabric"]])
    sub = suit.modifiers.new("sub", "SUBSURF")
    sub.levels = sub.render_levels = 1
    # hide the skin under the suit
    hide = body.body_mask & (d < -0.012)
    vg = body.ob.vertex_groups.new(name="pilot_hidden")
    vg.add([int(i) for i in np.nonzero(hide)[0]], 1.0, "REPLACE")
    mm = body.ob.modifiers.new("hide under suit", "MASK")
    mm.vertex_group = "pilot_hidden"
    mm.invert_vertex_group = True
    with bpy.context.temp_override(object=body.ob):
        bpy.ops.object.modifier_move_to_index(modifier=mm.name, index=1)
    bvh = BVHTree.FromPolygons([tuple(v) for v in V], F)
    return suit, nf, bvh, (V, F)


def build_ring(nf, mats, body_bvh=None):
    """Neck seal ring: revolved profile around the (elliptical) neck section."""
    C, a, u, w = (np.asarray(nf[k]) for k in ("C", "a", "u", "w"))
    rx, ry = nf["rx"], nf["ry"]
    # profile (radial offset from neck ellipse, height along axis, material)
    prof = [(0.011, -0.014, 0), (0.011, 0.019, 0), (0.016, 0.024, 0), (0.026, 0.024, 1), (0.030, 0.020, 1),
            (0.030, 0.008, 0), (0.036, 0.006, 0), (0.044, 0.002, 0), (0.046, -0.008, 0), (0.030, -0.016, 2),
            (0.015, -0.017, 2)]
    nseg = 128
    verts, faces, mi = [], [], []
    k = len(prof)
    for i in range(nseg):
        t = 2 * math.pi * i / nseg
        ct, st = math.cos(t), math.sin(t)
        for dr, h, _ in prof:
            verts.append(C + u * (rx + dr) * ct + w * (ry + dr) * st + a * h)
    for i in range(nseg):
        for j in range(k):
            i2, j2 = (i + 1) % nseg, (j + 1) % k
            faces.append((i * k + j, i * k + j2, i2 * k + j2, i2 * k + j))
            mi.append(prof[j][2])
    ring = new_mesh_obj("neck_ring", verts, faces, [mats["metal"], mats["anodized"], mats["rubber"]], mi)
    # neck seal: soft fabric collar from the ring's inner wall hugging the neck (raycast fitted)
    dam_h = [0.012, 0.018, 0.024, 0.029, 0.033, 0.036]
    dam_off = [None, 0.0075, 0.0055, 0.0040, 0.0025, -0.001]
    dv, df = [], []
    kd_ = len(dam_h)
    for i in range(nseg):
        t = 2 * math.pi * i / nseg
        dirv = u * math.cos(t) * rx + w * math.sin(t) * ry
        dirv = dirv / np.linalg.norm(dirv)
        ring_in = C + u * (rx + 0.0112) * math.cos(t) + w * (ry + 0.0112) * math.sin(t)
        for h, off in zip(dam_h, dam_off):
            if off is None:
                dv.append(ring_in + a * h)
                continue
            o = C + a * h
            hit = body_bvh.ray_cast(Vector(o), Vector(dirv)) if body_bvh else (None,)
            if hit[0] is not None:
                pnt = np.array(hit[0]) + dirv * off
                # never outside the ring's inner wall
                lim = np.linalg.norm(ring_in - C) - 0.001
                rad = min(np.linalg.norm((pnt - o)), lim)
                dv.append(o + dirv * rad)
            else:
                dv.append(ring_in + a * h)
    for i in range(nseg):
        for j in range(kd_ - 1):
            i2 = (i + 1) % nseg
            df.append((i * kd_ + j, i * kd_ + j + 1, i2 * kd_ + j + 1, i2 * kd_ + j))
    dam = new_mesh_obj("neck_dam", dv, df, [mats["dam"]])
    dsub = dam.modifiers.new("sub", "SUBSURF"); dsub.levels = dsub.render_levels = 1
    ring.data.set_sharp_from_angle(angle=math.radians(40))
    add_bevel(ring, 0.0012, 2, angle=40, harden=True)
    parts = [ring, dam]
    # bolts on the flange + two latch blocks
    nb_ = 16
    for i in range(nb_):
        t = 2 * math.pi * (i + 0.5) / nb_
        p = C + u * (rx + 0.040) * math.cos(t) + w * (ry + 0.040) * math.sin(t) + a * 0.0045
        b = cylinder(f"bolt{i}", 0.0024, 0.003, [mats["metal_dark"]], seg=6, bevel=0.0006)
        place(b, p, frame_from_z(Vector(a)))
        parts.append(b)
    for s in (-1, 1):
        t = math.pi * (0.5 - s * 0.5) + 0.0  # sides (u axis)
        p = C + u * (rx + 0.031) * math.cos(t) + a * 0.009
        rot = frame_from_z(Vector(u * math.cos(t)), hint=Vector(-a))
        blk = rounded_box(f"latch{s}", (0.022, 0.016, 0.012), 0.0025, [mats["metal_dark"]])
        place(blk, p, rot)
        parts.append(blk)
        btn = cylinder(f"latchbtn{s}", 0.004, 0.006, [mats["anodized"]], seg=20, bevel=0.0008)
        place(btn, p + u * math.cos(t) * 0.007, rot)
        parts.append(btn)
    return parts


def ring_point(nf, t, dr, h):
    C, a, u, w = (np.asarray(nf[k]) for k in ("C", "a", "u", "w"))
    return C + u * (nf["rx"] + dr) * math.cos(t) + w * (nf["ry"] + dr) * math.sin(t) + a * h


def ray_hit(bvh, origin, direction):
    hit = bvh.ray_cast(Vector(origin), Vector(direction).normalized())
    return hit if hit[0] is not None else None


def surface_patch(bvh, center, dirs_fn, nu, nv, lift):
    """Grid of rays from `center` -> surface points lifted along normal."""
    V = []
    for i in range(nu):
        for j in range(nv):
            dvec = dirs_fn(i / (nu - 1), j / (nv - 1))
            h = ray_hit(bvh, center, dvec)
            if h is None:
                return None
            V.append(np.array(h[0]) + np.array(h[1]) * lift)
    F = [(i * nv + j, i * nv + j + 1, (i + 1) * nv + j + 1, (i + 1) * nv + j)
         for i in range(nu - 1) for j in range(nv - 1)]
    return V, F


def square_to_superdisc(x, y, n=4.0):
    r = max(abs(x), abs(y))
    if r < 1e-9:
        return 0.0, 0.0
    L = math.hypot(x, y)
    cx, cy = x / L, y / L
    rho = (abs(cx) ** n + abs(cy) ** n) ** (-1.0 / n)
    return cx * r * rho, cy * r * rho


def build_shoulders(body, bvh, nf, g, mats):
    parts = []
    for s, jn in ((1, "joint-l-shoulder"), (-1, "joint-r-shoulder")):
        J = body.joint(jn) + np.array([-s * 0.012, 0, 0.0])
        A = Vector((s * 0.62, 0.05, 1.0)).normalized()
        e1 = Vector((0, -1, 0)); e1 = (e1 - A * e1.dot(A)).normalized()
        e2 = A.cross(e1).normalized()
        if e2.x * s < 0:
            e2 = -e2
        for layer, (amax, b0, b1, lift, thick) in enumerate(((0.62, -0.30, 0.50, 0.002, 0.008),
                                                             (0.52, -0.16, 0.46, 0.010, 0.006))):
            def dirs(ui, vj):
                x, y = square_to_superdisc(ui * 2 - 1, vj * 2 - 1, 3.5)
                al = x * amax
                be = b0 + (y * 0.5 + 0.5) * (b1 - b0)
                return A + e1 * math.tan(al) + e2 * math.tan(be)
            res = surface_patch(bvh, J, dirs, 24, 20, lift)
            if res is None:
                continue
            V, F = res
            mat = mats["pad"] if layer == 0 else mats["plate"]
            ob = new_mesh_obj(f"shoulder{s}_{layer}", V, F, [mat])
            sm = ob.modifiers.new("smooth", "SMOOTH"); sm.factor = 0.6; sm.iterations = 6
            if layer == 0:
                sub = ob.modifiers.new("sub", "SUBSURF"); sub.levels = sub.render_levels = 1
            so = ob.modifiers.new("solid", "SOLIDIFY"); so.thickness = thick; so.offset = 1.0
            so.use_even_offset = True
            add_bevel(ob, 0.0022, 3, angle=30, harden=True)
            parts.append(ob)
    return parts


def _unit_frame(bvh, nf, W, H, D, drop):
    """Local frame for a chest unit of size W x H x D whose centre sits `drop` below the front of the
    neck ring: returns (R, origin, L) with L(x, y, z) -> world (X right, Y up, Z outward)."""
    C = np.asarray(nf["C"])
    front = ring_point(nf, -math.pi / 2, 0.046, -0.008)   # w axis points front
    if front[1] > C[1]:
        front = ring_point(nf, math.pi / 2, 0.046, -0.008)
    zc = front[2] - drop
    best, nrm = None, Vector((0, 0, 0))
    for x in np.linspace(-W / 2, W / 2, 5):
        for z in np.linspace(zc - H / 2, zc + H / 2, 3):
            h = ray_hit(bvh, (x, -1.0, z), (0, 1, 0))
            if h is None:
                continue
            if best is None or h[0].y < best:
                best = h[0].y
            nrm += h[1]
    nrm = (nrm.normalized() * 0.5 + Vector((0, -1, 0)) * 0.5).normalized()
    R = frame_from_z(nrm, hint=Vector((0, 0, -1)))       # local Z = outward, local Y = up
    origin = Vector((0.0, best - 0.004, zc)) + nrm * (D / 2)

    def L(x, y, z):
        return origin + R @ Vector((x, y, z))
    return R, origin, nrm, L


def _screen(name, mats, loc, R, w, h):
    scr = new_mesh_obj(name, [(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [(0, 1, 2, 3)], [mats["screen"]])
    scr.data.uv_layers.new(name="UV")
    for li, uv in zip(scr.data.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        scr.data.uv_layers[0].data[li.index].uv = uv
    place(scr, loc, R, (w, h, 1))
    return scr


def _leds(g, mats, L, R, pts, z, start=0):
    led_cols = [mats["led_g"], mats["led_g"], mats["led_a"], mats["led_r"], mats["led_b"], mats["led_g"]]
    parts = []
    for k, (x, y) in enumerate(pts):
        i = (start + k) % 6
        on = g["leds"][i] < 0.8
        led = sphere(f"led{k}", 0.0028, [led_cols[i] if on else mats["led_off"]], seg=16, rings=8)
        place(led, L(x, y, z + 0.003), R, (1, 1, 0.6))
        bez = cylinder(f"ledbez{k}", 0.0038, 0.002, [mats["metal"]], seg=16)
        place(bez, L(x, y, z + 0.0025), R)
        parts += [led, bez]
    return parts


def _knob(name, mats, L, R, x, y, z, r=0.0075):
    k = cylinder(name, r, 0.010, [mats["metal"]], seg=24, bevel=0.0012)
    place(k, L(x, y, z + 0.006), R)
    cap = cylinder(name + "cap", r * 0.47, 0.004, [mats["anodized"]], seg=16, bevel=0.0006)
    place(cap, L(x, y, z + 0.011), R)
    return [k, cap]


def _toggle(name, mats, L, R, x, y, z):
    tg = rounded_box(name + "_guard", (0.016, 0.010, 0.008), 0.0015, [mats["metal_dark"]])
    place(tg, L(x, y, z + 0.004), R)
    tsw = cylinder(name, 0.0016, 0.012, [mats["metal"]], seg=10)
    place(tsw, L(x, y, z + 0.010), R @ Matrix.Rotation(0.4, 3, "X"))
    return [tg, tsw]


def _port(name, mats, base, pdir):
    port = cylinder(name, 0.013, 0.018, [mats["metal"]], seg=32, bevel=0.0015)
    place(port, base + pdir * 0.006, frame_from_z(pdir))
    collar = cylinder(name + "c", 0.0145, 0.006, [mats["anodized"]], seg=32, bevel=0.001)
    place(collar, base + pdir * 0.012, frame_from_z(pdir))
    return [port, collar], (np.array(base + pdir * 0.015), np.array(pdir))


def build_chest_unit(bvh, nf, g, mats):
    """Chest life-support/comms unit. Variant by g["chest_unit"]:
    "panel" (tall vertical panel), "twin" (round regulator + control module on a backing plate),
    "strip" (slim horizontal strip); anything else -> the original horizontal "box".
    Returns (parts, ports, origin, normal); ports = [(pos, dir)] for the hoses. Also sets
    nf["unit_bottom"] / nf["unit_top"] (world z)."""
    kind = g.get("chest_unit", "box")
    flip = -1 if (g.get("hose_var") or [1])[0] < 0 else 1    # mirror the layout
    parts, ports = [], []
    if kind == "panel":
        W, H, D = 0.074, 0.104, 0.030
        R, origin, nrm, L = _unit_frame(bvh, nf, W, H, D, 0.070)
        house = rounded_box("lsu_housing", (W, H, D), 0.008, [mats["unit"]], segments=4)
        place(house, origin, R); parts.append(house)
        face = rounded_box("lsu_face", (W - 0.016, H - 0.016, 0.006), 0.002, [mats["metal_dark"]])
        place(face, L(0, 0, D / 2), R); parts.append(face)
        parts.append(_screen("lsu_screen", mats, L(0, 0.024, D / 2 + 0.0032), R, 0.024, 0.016))
        parts += _leds(g, mats, L, R, [(-0.016, 0.000), (0.0, 0.000), (0.016, 0.000)], D / 2)
        parts += _knob("knobA", mats, L, R, -0.014 * flip, -0.022, D / 2)
        parts += _toggle("toggle", mats, L, R, 0.015 * flip, -0.022, D / 2)
        for i, x in enumerate((-0.012, 0.0, 0.012)):   # vent slots
            v = rounded_box(f"vent{i}", (0.0035, 0.014, 0.004), 0.0012, [mats["rubber"]])
            place(v, L(x, -0.042, D / 2 + 0.0015), R); parts.append(v)
        for s in (-1, 1):
            pdir = (R @ Vector((s * 0.45, 1.0, 0.3))).normalized()
            p, port = _port(f"port{s}", mats, L(s * (W / 2 - 0.014), H / 2 - 0.006, 0.002), pdir)
            parts += p; ports.append(port)
        bottom, top_ = origin.z - H / 2 - 0.004, origin.z + H / 2
    elif kind == "twin":
        W, H, D = 0.134, 0.060, 0.030
        R, origin, nrm, L = _unit_frame(bvh, nf, W, H, D, 0.052)
        plate = rounded_box("lsu_plate", (W, 0.040, 0.010), 0.003, [mats["metal_dark"]])
        place(plate, L(0, -0.004, -D / 2 + 0.006), R); parts.append(plate)
        # round regulator module
        xr = -0.034 * flip
        reg = cylinder("lsu_regulator", 0.031, D, [mats["unit"]], seg=48, bevel=0.006, bevel_seg=4)
        place(reg, L(xr, 0.0, 0.0), R); parts.append(reg)
        dial = cylinder("lsu_dial", 0.021, 0.006, [mats["metal_dark"]], seg=48, bevel=0.0015)
        place(dial, L(xr, 0.0, D / 2 + 0.002), R); parts.append(dial)
        parts += _knob("knobR", mats, L, R, xr, 0.0, D / 2 + 0.002, r=0.010)
        for i in range(6):
            t = 2 * math.pi * i / 6 + 0.3
            b = cylinder(f"regbolt{i}", 0.0022, 0.003, [mats["metal"]], seg=6, bevel=0.0005)
            place(b, L(xr + 0.026 * math.cos(t), 0.026 * math.sin(t), D / 2 - 0.004), R); parts.append(b)
        # control module
        xc = 0.030 * flip
        box = rounded_box("lsu_housing", (0.062, 0.054, 0.026), 0.006, [mats["unit"]], segments=4)
        place(box, L(xc, -0.002, -0.002), R); parts.append(box)
        face = rounded_box("lsu_face", (0.050, 0.042, 0.006), 0.002, [mats["metal_dark"]])
        place(face, L(xc, -0.002, 0.011), R); parts.append(face)
        parts.append(_screen("lsu_screen", mats, L(xc, 0.006, 0.0145), R, 0.019, 0.010))
        parts += _leds(g, mats, L, R, [(xc - 0.015, -0.016), (xc - 0.005, -0.016), (xc + 0.005, -0.016),
                                       (xc + 0.015, -0.016)], 0.011)
        pr, port = _port("portR", mats, L(xr, 0.024, -0.002), (R @ Vector((-0.35 * flip, 1.0, 0.3))).normalized())
        parts += pr; ports.append(port)
        pc, port = _port("portC", mats, L(xc + 0.016 * flip, 0.022, -0.002), (R @ Vector((0.45 * flip, 1.0, 0.3))).normalized())
        parts += pc; ports.append(port)
        bottom, top_ = origin.z - 0.034, origin.z + 0.032
    elif kind == "strip":
        W, H, D = 0.150, 0.036, 0.024
        R, origin, nrm, L = _unit_frame(bvh, nf, W, H, D, 0.040)
        house = rounded_box("lsu_housing", (W, H, D), 0.007, [mats["unit"]], segments=4)
        place(house, origin, R); parts.append(house)
        face = rounded_box("lsu_face", (W - 0.050, H - 0.012, 0.005), 0.002, [mats["metal_dark"]])
        place(face, L(0, 0, D / 2), R); parts.append(face)
        parts.append(_screen("lsu_screen", mats, L(-0.026 * flip, 0.0, D / 2 + 0.0028), R, 0.016, 0.008))
        parts += _leds(g, mats, L, R, [(x * flip, 0.0) for x in (-0.002, 0.008, 0.018, 0.028, 0.038)], D / 2 - 0.0005)
        for s in (-1, 1):
            pdir = (R @ Vector((s * 0.9, 0.9, 0.35))).normalized()
            p, port = _port(f"port{s}", mats, L(s * (W / 2 - 0.010), H / 2 - 0.010, 0.0), pdir)
            parts += p; ports.append(port)
        bottom, top_ = origin.z - H / 2 - 0.004, origin.z + H / 2
    else:   # original horizontal box
        W, H, D = 0.120, 0.062, 0.030
        R, origin, nrm, L = _unit_frame(bvh, nf, W, H, D, 0.056)
        house = rounded_box("lsu_housing", (W, H, D), 0.007, [mats["unit"]], segments=4)
        place(house, origin, R); parts.append(house)
        face = rounded_box("lsu_face", (W - 0.018, H - 0.016, 0.006), 0.002, [mats["metal_dark"]])
        place(face, L(0, 0, D / 2), R); parts.append(face)
        parts.append(_screen("lsu_screen", mats, L(-0.022, 0.006, D / 2 + 0.0032), R, 0.024, 0.014))
        parts += _leds(g, mats, L, R, [(-0.040 + i * 0.0105, -0.020) for i in range(5)], D / 2)
        for i, x in enumerate((0.028, 0.047)):
            parts += _knob(f"knob{i}", mats, L, R, x, 0.004, D / 2)
        parts += _toggle("toggle", mats, L, R, 0.037, -0.021, D / 2)
        for s in (-1, 1):
            pdir = (R @ Vector((s * 0.55, 1.0, 0.25))).normalized()
            p, port = _port(f"port{s}", mats, L(s * (W / 2 - 0.016), H / 2 - 0.006, 0.002), pdir)
            parts += p; ports.append(port)
        bottom, top_ = origin.z - 0.036, origin.z + H / 2
    nf["unit_bottom"] = float(bottom)
    nf["unit_top"] = float(top_)
    return parts, ports, origin, nrm


def corrugated(name, pts, r0, mats, pitch=0.0065, amp=0.0016):
    def rf(s):
        return r0 + amp * (abs(math.sin(math.pi * s / pitch)) ** 0.6 - 0.5)
    return tube(name, pts, r0, mats, seg=18, rfunc=rf, step=0.0008)


def push_out(pts, bvh, clearance, iters=4):
    pts = np.array(pts, dtype=float)
    for _ in range(iters):
        for i in range(1, len(pts) - 1):
            loc, n, _, dist = bvh.find_nearest(Vector(pts[i]))
            if loc is None:
                continue
            vec = Vector(pts[i]) - loc
            side = vec.dot(n)
            if side < clearance:
                pts[i] = np.array(loc + n * clearance)
        # smooth a little
        pts[1:-1] = 0.5 * pts[1:-1] + 0.25 * (pts[:-2] + pts[2:])
    return pts


def build_hoses(bvh, nf, ports, mats, var=None):
    """Corrugated hoses from the chest-unit ports to connectors on the neck ring flange.
    var: optional 4 numbers in [-1, 1] (g["hose_var"]) that vary the routing slightly."""
    var = list(var) if var else [0.0, 0.0, 0.0, 0.0]
    parts = []
    C, a = np.asarray(nf["C"]), np.asarray(nf["a"])
    for (p0, pdir) in ports:
        s = 1 if p0[0] > C[0] else -1
        v_ang, v_x, v_y, v_slack = (var[1] if s > 0 else var[2]), var[3] * s, var[0], var[3]
        ang = math.radians(58 + 9 * v_ang)
        # ring port ~50-67 deg from front on the flange
        tf = -math.pi / 2 if ring_point(nf, -math.pi / 2, 0, 0)[1] < C[1] else math.pi / 2
        t = tf + s * ang * (1 if tf < 0 else -1)
        pr = ring_point(nf, t, 0.040, 0.004)
        if (pr[0] - C[0]) * s < 0:
            t = tf - s * ang * (1 if tf < 0 else -1)
            pr = ring_point(nf, t, 0.040, 0.004)
        out = pr - C; out = out - a * out.dot(a); out /= np.linalg.norm(out)
        rport_dir = (a * 0.35 + out * 1.0); rport_dir /= np.linalg.norm(rport_dir)
        # connector on the ring
        conn = cylinder("rport", 0.0125, 0.016, [mats["metal"]], seg=32, bevel=0.0015)
        place(conn, Vector(pr + rport_dir * 0.004), frame_from_z(Vector(rport_dir)))
        parts.append(conn)
        q3 = pr + rport_dir * 0.012
        q0 = p0
        mid = (q0 + q3) / 2 + np.array([s * (0.022 + 0.008 * v_x * s), -0.03 - 0.008 * v_y, -0.006 * v_slack])
        pts = catmull_rom([q0, q0 + pdir * (0.03 + 0.006 * v_slack), mid, q3 + rport_dir * 0.03, q3], 20)
        pts = push_out(pts, bvh, 0.013)
        parts.append(corrugated(f"hose{s}", pts, 0.0095, [mats["hose"]]))
    return parts


def build_patch(body, bvh, side, g, mats):
    J = body.joint("joint-l-shoulder" if side > 0 else "joint-r-shoulder")
    dirv = Vector((side * 0.42, -0.9, -0.12)).normalized()
    h = ray_hit(bvh, J, dirv)
    if h is None:
        return []
    p, n = h[0], h[1]
    R = frame_from_z(n, hint=Vector((0, 0, -1)))
    rad = 0.032
    verts, uvs, faces = [], [], []
    nr, ns = 8, 40
    verts.append(p + n * 0.004); uvs.append((0.5, 0.5))
    for i in range(1, nr + 1):
        for j in range(ns):
            t = 2 * math.pi * j / ns
            loc = Vector((math.cos(t), math.sin(t), 0)) * rad * i / nr
            q = p + R @ loc
            hh = ray_hit(bvh, q + n * 0.04, -n)
            q = (hh[0] + hh[1] * 0.0035) if hh else q + n * 0.0035
            verts.append(q); uvs.append((0.5 + 0.5 * math.cos(t) * i / nr, 0.5 + 0.5 * math.sin(t) * i / nr))
    for j in range(ns):
        faces.append((0, 1 + j, 1 + (j + 1) % ns))
    for i in range(nr - 1):
        for j in range(ns):
            a0, a1 = 1 + i * ns + j, 1 + i * ns + (j + 1) % ns
            faces.append((a0, a0 + ns, a1 + ns, a1))
    ob = new_mesh_obj("patch", verts, faces, [mats["patch"]])
    uvl = ob.data.uv_layers.new(name="UV")
    for poly in ob.data.polygons:
        for li in poly.loop_indices:
            uvl.data[li].uv = uvs[ob.data.loops[li].vertex_index]
    so = ob.modifiers.new("solid", "SOLIDIFY"); so.thickness = 0.0015; so.offset = 1.0
    return [ob]


def suit_materials(g, C):
    pal = SUIT_PALETTE[g["suit"]]
    hp = HELMET_PAINT[g["helmet_paint"]]
    bg, fg = PATCH_COLS[g["patch"]]
    m = {
        "fabric": mat_fabric("suit_fabric", pal["base"], pal["accent"], C),
        "metal": mat_simple("metal", (0.55, 0.56, 0.58), 0.28, metallic=1.0, noise_rough=0.12),
        "metal_dark": mat_simple("metal_dark", (0.10, 0.105, 0.11), 0.35, metallic=1.0, noise_rough=0.1),
        "anodized": mat_simple("anodized", ANODIZED[g["anodized"]], 0.3, metallic=0.9),
        "rubber": mat_rubber("rubber"),
        "dam": mat_padding("dam", tuple(c * 0.7 for c in pal["accent"]), pitch=0.011, mode="channels"),
        "hose": mat_simple("hose", (0.022, 0.023, 0.025), 0.45, spec=0.5, noise_rough=0.1),
        "unit": mat_simple("unit", (0.11, 0.115, 0.12), 0.45, coat=0.2, noise_rough=0.2),
        "plate": mat_paint("plate", hp if g["plate_paint"] else (0.06, 0.065, 0.07), None, rough=0.38),
        "pad": mat_padding("pad", tuple(c * 0.8 for c in pal["accent"])),
        "screen": mat_screen("screen"),
        "led_g": mat_simple("led_g", (0.02, 0.3, 0.05), 0.1, emission=(0.1, 1.0, 0.2), emission_strength=12),
        "led_a": mat_simple("led_a", (0.3, 0.15, 0.01), 0.1, emission=(1.0, 0.45, 0.02), emission_strength=12),
        "led_r": mat_simple("led_r", (0.3, 0.02, 0.01), 0.1, emission=(1.0, 0.05, 0.02), emission_strength=12),
        "led_b": mat_simple("led_b", (0.02, 0.08, 0.3), 0.1, emission=(0.1, 0.4, 1.0), emission_strength=12),
        "led_off": mat_simple("led_off", (0.05, 0.05, 0.05), 0.1),
        "patch": mat_emblem("patch", bg, fg, g["patch_star"]),
    }
    return m


def build_suit_all(body, g, cam_side, depth=0.55):
    """Suit + neck ring + shoulder pads + chest unit + hoses + patch (on the camera side, cam_side=+-1).
    Returns (parts, nf, mats); nf = neck frame dict (C, a, u, w, rx, ry, unit_bottom, unit_top)."""
    nf = neck_frame(body)
    mats = suit_materials(g, nf["C"])
    suit, nf, bvh, VF = build_suit(body, g, mats, depth=depth)
    parts = [suit]
    bmask = body.body_mask
    bpolys = [p for p in body.polys if all(bmask[list(p)])]
    body_bvh = BVHTree.FromPolygons([tuple(v) for v in body.co], bpolys)
    parts += build_ring(nf, mats, body_bvh)
    parts += build_shoulders(body, bvh, nf, g, mats)
    cu, ports, unit_origin, _ = build_chest_unit(bvh, nf, g, mats)   # sets nf["unit_bottom"]
    parts += cu
    parts += build_hoses(bvh, nf, ports, mats, g.get("hose_var"))
    parts += build_patch(body, bvh, cam_side, g, mats)
    return parts, nf, mats


# --------------------------------------------------------------------------- helmet
def mat_helmet_paint(name, base, stripe=None, stripe_w=0.0045, tape_z=-0.01, seam_z=0.0, rough=0.42):
    """Matte composite helmet paint in shell-local object space (origin = head centre, -Y front):
    optional twin pinstripes either side of the centre line, retro-reflective tape band on the back, moulded panel-line grooves,
    orange-peel and faint wear."""
    m = bpy.data.materials.new(name)
    nb = NB(m)
    x, y, z, tc = nb.xyz()
    co = tc.outputs["Object"]
    ax = nb.math("ABSOLUTE", x)
    col = base
    if stripe is not None:
        # twin pinstripes flanking the centre visor track
        twin = nb.math("MULTIPLY", nb.math("GREATER_THAN", ax, 0.0095), nb.math("LESS_THAN", ax, 0.0095 + stripe_w))
        band = nb.math("MULTIPLY", twin, nb.math("GREATER_THAN", z, 0.02))
        col = nb.mix(band, col, stripe)
    # retro-reflective tape: a band across the back of the shell, split into two pieces at the seam
    behind = nb.math("GREATER_THAN", y, 0.045)
    tz = nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", z, tape_z)), 0.0085)
    gap = nb.math("GREATER_THAN", ax, 0.012)
    tape = nb.math("MULTIPLY", nb.math("MULTIPLY", behind, tz), gap)
    # panel lines: sagittal seam behind the visor housing + a seam ring around the back/sides
    sag = nb.math("MULTIPLY", nb.math("LESS_THAN", ax, 0.0009), nb.math("GREATER_THAN", y, -0.01))
    ring = nb.math("MULTIPLY", nb.math("LESS_THAN", nb.math("ABSOLUTE", nb.math("SUBTRACT", z, seam_z)), 0.0009),
                   nb.math("GREATER_THAN", y, 0.0))
    seams = nb.math("MAXIMUM", sag, ring)
    seams = nb.math("MULTIPLY", seams, nb.math("SUBTRACT", 1.0, tape))
    nz = nb.node("ShaderNodeTexNoise", Scale=60.0, Detail=8.0, Roughness=0.65)
    nb.set(nz.inputs["Vector"], co)
    wear = nb.math("POWER", nz.outputs["Fac"], 4.0)
    col = nb.mix(nb.math("MULTIPLY", wear, 0.3), col, (0.05, 0.05, 0.05))
    col = nb.mix(nb.math("MULTIPLY", seams, 0.55), col, (0.01, 0.01, 0.01))
    col = nb.mix(tape, col, (0.42, 0.43, 0.44))
    r = nb.math("MULTIPLY_ADD", wear, 0.3, rough)
    r = nb.mixf(tape, r, 0.3)
    metal = nb.math("MULTIPLY", tape, 0.6)
    fine = nb.node("ShaderNodeTexNoise", Scale=700.0, Detail=2.0)
    nb.set(fine.inputs["Vector"], co)
    h = nb.math("MULTIPLY_ADD", seams, -1.0, nb.math("MULTIPLY", fine.outputs["Fac"], 0.04))
    # tape is a raised film with a fine prismatic texture
    prism = nb.node("ShaderNodeTexVoronoi", Scale=900.0)
    nb.set(prism.inputs["Vector"], co)
    h = nb.math("MULTIPLY_ADD", tape, nb.math("MULTIPLY_ADD", prism.outputs["Distance"], 0.1, 0.2), h)
    nb.bsdf(**{"Base Color": col, "Roughness": r, "Metallic": metal, "Coat Weight": 0.25,
               "Coat Roughness": 0.3, "Specular IOR Level": 0.5, "Normal": nb.bump(h, 0.6, 0.0007)})
    return m


def text_decal(name, text, size, mat, bvh, loc, normal, up, lift=0.0009):
    """Flat text (Blender's built-in font) wrapped onto a surface: placed at `loc` facing `normal`
    with its up-vector ~ `up`, every vertex re-projected onto the surface (bvh) + lift."""
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = text
    cu.size = size
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.resolution_u = 3
    tob = bpy.data.objects.new(name + "_txt", cu)
    bpy.context.scene.collection.objects.link(tob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tob.evaluated_get(dg))
    bpy.data.objects.remove(tob, do_unlink=True)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > size * 0.15], cuts=2,
                              use_grid_fill=True)
    n = Vector(normal).normalized()
    u = Vector(up) - n * Vector(up).dot(n)
    u.normalize()
    rgt = u.cross(n)
    for v in bm.verts:
        p = Vector(loc) + rgt * v.co.x + u * v.co.y
        hit = bvh.ray_cast(p + n * 0.02, -n, 0.05)
        if hit[0] is not None:
            p = hit[0] + hit[1] * lift if hit[1].dot(n) > 0 else hit[0] - hit[1] * lift
        v.co = p
    ob = from_bmesh(name, bm, [mat], smooth=True)
    bpy.data.meshes.remove(me)
    return ob


def orient_faces(ob, centre):
    """Flip all faces of a mesh object if they point towards `centre` on average."""
    me = ob.data
    s = 0.0
    local_c = Vector(centre) - ob.location     # (objects here are never rotated / scaled)
    for p in me.polygons:
        s += p.normal.dot(p.center - local_c)
    if s < 0:
        me.flip_normals()


def build_helmet(body, g, nf, mats, cam_side=None):
    """Military flight helmet (fitted to the head; hair must be absent):
    conformal low-profile composite shell (filled-out flanks, slight nape flare) with moulded panel
    lines and rubber edge trim, raised tinted visor lying flush over the brow with pivots at the
    temples, centre visor track + lift knob, raised ear cups, oxygen-mask bayonet receivers at the
    cheeks (mask hanging from one side or absent), comm cable to the neck ring, reflective rear tape
    and a squadron number decal on the camera side.
    Returns (parts, top_z)."""
    if cam_side is None:
        cam_side = g.get("decal_side", 1)
    co = body.co
    ears = co[body.groups["ears"]]
    y_ear_front = ears[:, 1].min()
    z_ear_bot = ears[:, 2].min()
    eye_z = body.joint("joint-l-eye")[2]
    brow_top = body.brow_top if body.brow_top is not None else eye_z + 0.02
    z_brow = brow_top + 0.016
    y_back = y_ear_front - 0.010
    z_jaw = z_ear_bot - 0.010
    C, a = np.asarray(nf["C"]), np.asarray(nf["a"])
    bm_ = body.body_mask
    yb_max = co[bm_ & (co[:, 2] > z_ear_bot), 1].max()

    def z_bottom(y):
        t = np.clip((y - y_back) / max(1e-3, (yb_max - y_back)), 0, 1)
        return z_jaw - 0.026 * t

    head = bm_ & (co[:, 2] > z_ear_bot - 0.05) & (((co - C) @ a) > 0.03)
    H = co[head]
    hpolys = [p for p in body.polys if all(head[list(p)])]
    head_bvh = BVHTree.FromPolygons([tuple(v) for v in co], hpolys)
    fit = H[(H[:, 2] > z_bottom(H[:, 1])) & ~((H[:, 1] < y_back) & (H[:, 2] < z_brow))]
    c = np.array([(fit[:, 0].min() + fit[:, 0].max()) / 2, (fit[:, 1].min() + fit[:, 1].max()) / 2, eye_z + 0.012])
    T = 0.009    # shell wall thickness

    # ---- conformal shell: per-direction skull distance (outermost hit, so ears are enclosed)
    NU, NV = 128, 56
    phis = np.linspace(math.radians(-78), math.radians(86), NV)
    ths = np.linspace(-math.pi, math.pi, NU, endpoint=False)
    D = np.zeros((NV, NU, 3))
    rho = np.full((NV, NU), np.nan)
    care = np.ones((NV, NU), bool)
    for j, ph in enumerate(phis):
        for i, th in enumerate(ths):
            d = np.array([math.cos(ph) * math.sin(th), -math.cos(ph) * math.cos(th), math.sin(ph)])
            D[j, i] = d
            o = Vector(c)
            dv = Vector(d)
            far = None
            for _ in range(6):
                hit = head_bvh.ray_cast(o, dv, 0.16)
                if hit[0] is None:
                    break
                far = hit[0]
                o = hit[0] + dv * 1e-4
            if far is None:
                continue
            p = np.array(far)
            dist = float(np.linalg.norm(p - c))
            # face opening + everything that is cut away anyway: no constraint (avoids nose/chin bulges)
            if (p[1] < y_back + 0.004 and p[2] < z_brow - 0.006) or p[2] < z_bottom(p[1]) - 0.01:
                care[j, i] = False
            rho[j, i] = dist
    valid = ~np.isnan(rho) & care
    # outlier rejection (holes in the base mesh e.g. eye sockets): far above the local median
    med = np.nanmedian(np.where(valid, rho, np.nan))
    valid &= rho < med * 1.6
    clear = 0.0095 + 0.0010 * np.clip(np.sin(phis), 0, 1)[:, None] * np.ones((1, NU))
    rmin = np.where(valid, rho + clear, 0.0)
    # fill unconstrained directions by diffusion, then smooth with the envelope constraint
    R = np.where(valid, rho + clear, med + 0.012)

    def nbavg(R):
        up = np.vstack([R[1:], R[-1:]])
        dn = np.vstack([R[:1], R[:-1]])
        # the polar rows are tiny circles: pull them towards their ring mean
        lr = 0.5 * (np.roll(R, 1, 1) + np.roll(R, -1, 1))
        w = np.clip(np.cos(phis), 0.15, 1.0)[:, None]
        return (up + dn + lr * 2 * w) / (2 + 2 * w)
    for _ in range(60):
        R = np.where(valid, R, nbavg(R))
    for it in range(90):
        R = nbavg(R)
        R = np.maximum(R, rmin)
    # low profile: pull the crown in toward the constraint (removes the tall-dome look)
    R = np.maximum(R - 0.003 * np.clip(np.sin(phis), 0, 1)[:, None], rmin)
    for _ in range(6):
        R = np.maximum(nbavg(R), rmin)
    # squarer, lower-looking composite shell: fill out the upper flanks (less egg-like cross-section
    # on long/tall skulls), flare the nape slightly, raised centre spine
    P = D * R[..., None]
    PH = phis[:, None] * np.ones((1, NU))
    flank = 0.0065 * np.exp(-((PH - math.radians(38)) / math.radians(24)) ** 2) * np.abs(D[..., 0] / np.maximum(
        np.cos(PH), 1e-3)) ** 1.5
    nape = 0.0045 * np.clip((-PH - math.radians(12)) / math.radians(30), 0, 1) * np.clip(D[..., 1] / np.maximum(
        np.cos(PH), 1e-3), 0, 1) ** 2
    P += D * (flank + nape)[..., None]
    spine = 0.0016 * np.exp(-(P[..., 0] / 0.016) ** 2) * np.clip(np.sin(phis), 0, 1)[:, None] \
        * np.clip((-D[..., 1] * -1 + 0.45) / 0.6, 0, 1)
    P += D * spine[..., None]
    # never inside the constraint after shaping
    Rn = np.linalg.norm(P, axis=2)
    P *= (np.maximum(Rn, rmin) / Rn)[..., None]

    verts = [tuple(p) for p in P.reshape(-1, 3)]
    top_r = float(np.mean(R[-1]))
    verts.append((0.0, 0.0, top_r + 0.002))
    faces = []
    for j in range(NV - 1):
        for i in range(NU):
            i2 = (i + 1) % NU
            faces.append((j * NU + i, j * NU + i2, (j + 1) * NU + i2, (j + 1) * NU + i))
    pole = NV * NU
    for i in range(NU):
        faces.append(((NV - 1) * NU + i, (NV - 1) * NU + (i + 1) % NU, pole))

    hp = HELMET_PAINT[g["helmet_paint"]]
    stripe_name = g.get("stripe")
    stripe_col = None
    if stripe_name:
        if stripe_name == "white" and g["helmet_paint"] in ("white", "light_grey"):
            stripe_name = "black"
        if stripe_name == "black" and g["helmet_paint"] in ("gunmetal", "navy", "dark_grey"):
            stripe_name = "white"
        stripe_col = STRIPE[stripe_name]
    seam_z = (z_ear_bot + 0.035) - c[2]
    paint = mat_helmet_paint("helmet_paint", hp, stripe_col, tape_z=seam_z - 0.022, seam_z=seam_z)
    hsg = g.get("housing", "paint")
    house_col = hp if hsg == "paint" else HELMET_PAINT["gunmetal" if g["helmet_paint"] != "gunmetal" else "dark_grey"]
    house_paint = mat_helmet_paint("housing_paint", house_col, None, tape_z=99.0, seam_z=99.0, rough=0.38)
    liner = mat_padding("helmet_liner", (0.03, 0.028, 0.026))
    rubber = mats["rubber"]
    vb, vm, vr = VISORS[g["visor"]]
    visor_m = mat_simple("visor", vb, vr, metallic=vm, coat=1.0, coat_rough=0.02, spec=1.0)

    # normals point out; solidify (offset +1) grows the wall outward. Empirically (Blender 5.3) the
    # material offset lands on the original = inner faces -> [outer paint, inner liner, rim trim]
    shell = new_mesh_obj("helmet_shell", verts, faces, [paint, liner, rubber])
    shell.location = Vector(c)
    orient_faces(shell, c)
    Pw = P.reshape(-1, 3) + c
    shell_bvh = BVHTree.FromPolygons([tuple(v) for v in list(Pw) + [tuple(np.array(verts[-1]) + c)]], faces)
    so = shell.modifiers.new("solid", "SOLIDIFY")
    so.thickness = T; so.offset = 1.0; so.use_even_offset = True
    so.material_offset = 1; so.material_offset_rim = 2
    # side profile (y, z) of the region to cut away (face opening + below the bottom line)
    rc, rj = 0.030, 0.020
    prof = [(c[1] - 1.0, z_brow)]
    for t in np.linspace(math.pi / 2, 0, 10):
        prof.append((y_back - rc + rc * math.cos(t), z_brow - rc + rc * math.sin(t)))
    for t in np.linspace(math.pi, 1.5 * math.pi, 8):
        prof.append((y_back + rj + rj * math.cos(t), z_jaw + rj + rj * math.sin(t)))
    yfar = c[1] + 0.25
    for y in np.linspace(y_back + rj + 0.005, yfar, 12):
        prof.append((y, z_bottom(y)))
    prof += [(c[1] + 1.0, z_bottom(yfar)), (c[1] + 1.0, c[2] - 1.0), (c[1] - 1.0, c[2] - 1.0)]
    bm = bmesh.new()
    left = [bm.verts.new((-0.4 - c[0], y - c[1], z - c[2])) for y, z in prof]
    right = [bm.verts.new((0.4 - c[0], y - c[1], z - c[2])) for y, z in prof]
    n = len(prof)
    bm.faces.new(left[::-1])
    bm.faces.new(right)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((left[i], left[j], right[j], right[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for f in bm.faces:
        f.material_index = 2
    cutter = from_bmesh("helmet_cutter", bm, [paint, liner, rubber], smooth=False)
    cutter.location = Vector(c)
    cutter.hide_render = True
    cutter.hide_viewport = True
    bo = shell.modifiers.new("cut", "BOOLEAN")
    bo.object = cutter; bo.operation = "DIFFERENCE"; bo.solver = "EXACT"; bo.material_mode = "INDEX"
    add_bevel(shell, 0.003, 4, angle=30, harden=True)
    parts = [shell]

    # ---- surface queries on the (uncut) outer shell
    def sdir(th, ph):
        return np.array([math.cos(ph) * math.sin(th), -math.cos(ph) * math.cos(th), math.sin(ph)])

    def surf(th, ph, lift=0.0):
        d = sdir(th, ph)
        hit = shell_bvh.ray_cast(Vector(c), Vector(d), 0.5)
        p, nn = np.array(hit[0]), np.array(hit[1])
        if nn.dot(d) < 0:
            nn = -nn
        return p + nn * (T + lift), nn

    def phi_for_z(th, z, lift=0.0):
        """Elevation at azimuth th where the (lifted) outer surface reaches height z (bisection)."""
        lo_, hi_ = math.radians(-60), math.radians(86)
        for _ in range(18):
            mid_ = (lo_ + hi_) / 2
            if surf(th, mid_, lift)[0][2] < z:
                lo_ = mid_
            else:
                hi_ = mid_
        return (lo_ + hi_) / 2

    def surf_z(th, z, lift=0.0):
        return surf(th, phi_for_z(th, z, lift), lift)

    def ray_side(y, z, s):
        """Inner shell surface at (y, z) on side s (+1 = +X)."""
        hit = shell_bvh.ray_cast(Vector((c[0], y, z)), Vector((s, 0, 0)), 0.3)
        return None if hit[0] is None else (np.array(hit[0]), np.array(hit[1]) * (1 if hit[1].x * s > 0 else -1))

    # ---- padded brow/cheek roll along the face opening (inside the shell edge)
    kd = KDTree(len(H))
    for i, p in enumerate(H):
        kd.insert(Vector(p), i)
    kd.balance()
    prof_open = [(y_back, z) for z in np.linspace(z_jaw + rj, z_brow - rc, 8)]
    prof_open += [(y_back - rc + rc * math.cos(t), z_brow - rc + rc * math.sin(t)) for t in np.linspace(0, math.pi / 2, 8)[1:]]
    roll_r = 0.0075
    inset = 0.004
    right_side = []
    for y, z in prof_open:
        h = ray_side(y, z, -1)
        if h is not None:
            right_side.append(h[0] - h[1] * inset)
    yk = y_back - rc
    # brow arc across the front: horizontal rays at z_brow; find the azimuth where y reaches yk
    def brow_pt(t):
        hit = shell_bvh.ray_cast(Vector((c[0], c[1], z_brow)), Vector((math.sin(t), -math.cos(t), 0)), 0.3)
        return np.array(hit[0]), np.array(hit[1])
    lo, hi = 0.0, math.pi / 2
    for _ in range(30):
        mid = (lo + hi) / 2
        if brow_pt(mid)[0][1] < yk:
            lo = mid
        else:
            hi = mid
    t_end = lo
    arc = []
    for t in np.linspace(-t_end, t_end, 40)[1:-1]:
        p, nn = brow_pt(t)
        if nn.dot(p - c) < 0:
            nn = -nn
        arc.append(p - nn * inset)
    left_side = [np.array([2 * c[0] - p[0], p[1], p[2]]) for p in right_side[::-1]]
    edge = catmull_rom(right_side + arc + left_side, 6)
    adj = []
    for p in edge:
        q, _, dist = kd.find(Vector(p))
        q = np.array(q)
        if dist > roll_r * 0.9:
            p = p + (q - p) / dist * min(dist - roll_r * 0.9, 0.008)
        adj.append(p)
    adj = np.array(adj)
    for _ in range(6):
        adj[1:-1] = 0.5 * adj[1:-1] + 0.25 * (adj[:-2] + adj[2:])
    leather = mat_simple("helmet_leather", (0.022, 0.020, 0.019), 0.42, spec=0.5, noise_rough=0.25)
    parts.append(tube("helmet_roll", adj, roll_r, [leather], seg=20))

    # ---- raised visor: tinted lens lying flush on the shell over the brow, pivoting at the temples
    # (no housing / overhang: the lens itself is the forehead band, ~4 mm proud of the shell)
    z_lo_front = z_brow + 0.009
    lo, hi = 0.5, 2.2
    for _ in range(25):   # pivot azimuth: where the lens' lower edge reaches just behind the opening
        mid = (lo + hi) / 2
        if surf_z(mid, z_brow + 0.004)[0][1] < y_back + 0.010:
            lo = mid
        else:
            hi = mid
    thp = lo
    cap = 0.15                  # rounded end beyond the pivot (radians of azimuth)
    band_front, band_side = 0.040, 0.024
    VL = 0.0040                 # lens outer surface above the shell

    def zlo(th):
        return z_lo_front - 0.007 * min(1.0, abs(th) / thp) ** 2

    def band(th):
        return band_front - (band_front - band_side) * min(1.0, abs(th) / thp) ** 1.5

    def visor_rows(th):
        b, z0 = band(th), zlo(th)
        e = max(0.0, abs(th) - thp) / cap
        if e > 0:   # rounded end: shrink the band towards the pivot centre line
            k = math.sqrt(max(0.0, 1 - e * e))
            zc_ = zlo(thp) + band_side * 0.5
            return zc_ - (zc_ - z0) * k, zc_ + (z0 + b - zc_) * k
        return z0, z0 + b

    def on_lens(th, v, lift=0.0):
        z0, z1 = visor_rows(th)
        return surf_z(th, z0 + (z1 - z0) * v, VL + lift)

    NHU, NHV = 96, 12
    hv, hf = [], []
    for i in range(NHU):
        th = (i / (NHU - 1) * 2 - 1) * (thp + cap)
        z0, z1 = visor_rows(th)
        for j in range(NHV):
            hv.append(surf_z(th, z0 + (z1 - z0) * j / (NHV - 1), VL)[0])
    for i in range(NHU - 1):
        for j in range(NHV - 1):
            hf.append((i * NHV + j, (i + 1) * NHV + j, (i + 1) * NHV + j + 1, i * NHV + j + 1))
    lens = new_mesh_obj("visor", hv, hf, [visor_m])
    orient_faces(lens, c)
    ls = lens.modifiers.new("solid", "SOLIDIFY"); ls.thickness = 0.0034; ls.offset = -1.0
    ls.use_even_offset = True
    add_bevel(lens, 0.0013, 3, angle=30, harden=True)
    parts.append(lens)
    top = max(p[2] for p in hv)

    # visor track: low raised rail along the crown centre line from under the lens top edge, with
    # a dark slot; the lift knob sits on the lens where it meets the rail
    rail_m = house_paint if hsg == "paint" else mats["metal_dark"]
    z_rail0 = visor_rows(0.0)[1] - 0.006
    ph0 = phi_for_z(0.0, z_rail0)
    rv, rv2 = [], []
    phs = np.linspace(ph0, math.radians(74), 22)
    for ph in phs:
        p0_, _ = surf(0.0, ph)
        rh = max(0.04, math.hypot(*(p0_ - c)[:2]))
        for xo in (-0.0058, 0.0058):
            rv.append(surf(xo / rh, ph, 0.0030)[0])
        for xo in (-0.0016, 0.0016):
            rv2.append(surf(xo / rh, ph, 0.0032)[0])
    rf = [(2 * j, 2 * j + 1, 2 * j + 3, 2 * j + 2) for j in range(len(phs) - 1)]
    rail = new_mesh_obj("visor_track", rv, rf, [rail_m])
    orient_faces(rail, c)
    rs_ = rail.modifiers.new("solid", "SOLIDIFY"); rs_.thickness = 0.0040; rs_.offset = -1.0
    add_bevel(rail, 0.0012, 2, angle=30, harden=True)
    parts.append(rail)
    slot = new_mesh_obj("visor_track_slot", rv2, rf, [mats["metal_dark"]])
    orient_faces(slot, c)
    parts.append(slot)
    pk, nk = on_lens(0.0, 0.78, 0.0)
    up_k = np.cross(np.cross(nk, [0, 0, 1.0]), nk)
    up_k = up_k if up_k[2] > 0 else -up_k
    knob = rounded_box("visor_knob", (0.024, 0.011, 0.007), 0.0028, [mats["metal_dark"]])
    place(knob, Vector(pk + nk * 0.0028), frame_from_z(Vector(nk), hint=Vector(-up_k)))
    parts.append(knob)
    # flush pivots at the temples
    for s in (-1, 1):
        p, nn = on_lens(s * thp, 0.5)
        pv = cylinder(f"pivot{s}", 0.0095, 0.004, [mats["metal_dark"]], seg=32, bevel=0.0012)
        place(pv, Vector(p + nn * 0.0012), frame_from_z(Vector(nn)))
        parts.append(pv)
        sc = cylinder(f"pivotscrew{s}", 0.0042, 0.003, [mats["metal"]], seg=6, bevel=0.0007)
        place(sc, Vector(p + nn * 0.0035), frame_from_z(Vector(nn)))
        parts.append(sc)

    # ---- ear cups: raised, flat-topped panels over the ears (wider, more military silhouette)
    cup_paint = mat_helmet_paint("earcup_paint", hp, None, tape_z=99.0, seam_z=99.0, rough=0.40)
    cup_info = {}
    for s in (-1, 1):
        es = ears[(ears[:, 0] - c[0]) * s > 0]
        if len(es) < 4:
            continue
        ec = es.mean(0)
        yc = ec[1] + 0.012
        zt = ec[2] + 0.036
        zb = max(ec[2] - 0.034, z_bottom(yc + 0.03) + 0.011)
        zc_, hh = (zt + zb) / 2, (zt - zb) / 2
        hw = 0.028
        nuv = 26
        cv, ok = [], True
        for i in range(nuv):
            for j in range(nuv):
                x, y = square_to_superdisc(i / (nuv - 1) * 2 - 1, j / (nuv - 1) * 2 - 1, 3.2)
                r = max(abs(i / (nuv - 1) * 2 - 1), abs(j / (nuv - 1) * 2 - 1))
                h = ray_side(yc + x * hw, zc_ + y * hh, s)
                if h is None:
                    ok = False
                    break
                lift = T + 0.0008 + 0.0050 * float(smoothstep(1.0, 0.78, r)) + 0.0010 * (1 - r * r)
                cv.append(h[0] + h[1] * lift - c)
            if not ok:
                break
        if not ok:
            continue
        cf = [(i * nuv + j, i * nuv + j + 1, (i + 1) * nuv + j + 1, (i + 1) * nuv + j)
              for i in range(nuv - 1) for j in range(nuv - 1)]
        cup = new_mesh_obj(f"ear_cup{s}", cv, cf, [cup_paint])
        cup.location = Vector(c)
        orient_faces(cup, c)
        cs = cup.modifiers.new("solid", "SOLIDIFY"); cs.thickness = 0.0045; cs.offset = -1.0
        parts.append(cup)
        cup_info[s] = (yc, zt, hw)

    # squadron number on the shell side facing the camera, above the ear cup
    num = "%02d" % g.get("squadron_no", 7)
    dec_col = (0.82, 0.82, 0.80) if sum(hp) < 0.6 else (0.015, 0.015, 0.017)
    decal_m = mat_simple("decal", dec_col, 0.5, spec=0.4)
    yc, zt, hw = cup_info.get(cam_side, (c[1] + 0.01, z_brow + 0.01, 0.03))
    hd = ray_side(yc + 0.004, zt + 0.018, cam_side)
    if hd is not None:
        pd, nd = hd[0] + hd[1] * T, hd[1]
        up_d = np.cross(np.cross(nd, [0, 0, 1.0]), nd)
        up_d = up_d if up_d[2] > 0 else -up_d
        parts.append(text_decal("squadron_no", num, 0.019, decal_m, shell_bvh, pd, nd, up_d, lift=T + 0.0007))

    # ---- oxygen-mask bayonet receivers at the cheeks
    lips = co[body.groups["lips"]]
    bay = {}
    for s in (-1, 1):
        y_b, z_b = y_back + 0.010, z_jaw + 0.022
        h = ray_side(y_b, z_b, s)
        if h is None:
            continue
        p = h[0] + h[1] * T
        nn = h[1]
        plate = rounded_box(f"bayonet_plate{s}", (0.020, 0.034, 0.004), 0.0016, [mats["metal_dark"]])
        R3 = frame_from_z(Vector(nn), hint=Vector((0, -0.35, -1)))
        place(plate, Vector(p + nn * 0.0015), R3)
        parts.append(plate)
        rec = rounded_box(f"bayonet_rec{s}", (0.011, 0.019, 0.008), 0.0025, [mats["metal_dark"]])
        place(rec, Vector(p + nn * 0.005), R3)
        parts.append(rec)
        slot = rounded_box(f"bayonet_slot{s}", (0.0035, 0.012, 0.004), 0.0012, [mats["metal"]])
        place(slot, Vector(p + nn * 0.0085), R3)
        parts.append(slot)
        bay[s] = (p + nn * 0.009, nn)

    # ---- comm cable from the lower rear of the shell (camera side) down to the neck ring
    s = cam_side
    th_c = s * math.radians(142)
    z_c = z_bottom(c[1] + 0.06) + 0.012
    pc, nc = surf_z(th_c, z_c, 0.0)
    plug = cylinder("cable_plug", 0.0055, 0.016, [mats["metal_dark"]], seg=20, bevel=0.0012)
    dplug = (np.array([0, 0, -1.0]) * 0.8 + nc * 0.4)
    dplug /= np.linalg.norm(dplug)
    place(plug, Vector(pc + nc * 0.003 + dplug * 0.004), frame_from_z(Vector(dplug)))
    parts.append(plug)
    best_t = None
    for t in np.linspace(0, 2 * math.pi, 72, endpoint=False):
        q = ring_point(nf, t, 0.040, 0.010)
        if (q[0] - C[0]) * s > 0 and q[1] > C[1] + 0.01:
            if best_t is None or abs(q[1] - C[1] - 0.03) < abs(ring_point(nf, best_t, 0.040, 0.010)[1] - C[1] - 0.03):
                best_t = t
    q_end = ring_point(nf, best_t, 0.040, 0.010) if best_t is not None else C + np.array([s * 0.08, 0.03, 0.01])
    conn = cylinder("cable_conn", 0.0065, 0.012, [mats["metal_dark"]], seg=20, bevel=0.0012)
    place(conn, Vector(q_end + a * 0.004), frame_from_z(Vector(a)))
    parts.append(conn)
    p0 = pc + dplug * 0.012
    mid = (p0 + q_end) / 2 + np.array([s * 0.008, 0.010, -0.008])
    pts = catmull_rom([p0, p0 + dplug * 0.02, mid, q_end + a * 0.025, q_end + a * 0.010], 14)
    for _ in range(4):
        for i in range(2, len(pts) - 2):
            q, _, dist = kd.find(Vector(pts[i]))
            if dist < 0.012:
                pts[i] = np.array(q) + (pts[i] - np.array(q)) / max(dist, 1e-6) * 0.012
        pts[1:-1] = 0.5 * pts[1:-1] + 0.25 * (pts[:-2] + pts[2:])
    parts.append(tube("comm_cable", pts, 0.0036, [mats["hose"]], seg=12))

    # ---- oxygen mask: unclipped on one side, hanging from the other bayonet (or not worn)
    if g.get("mask") == "hanging" and g.get("mask_side") in bay:
        parts += build_hanging_mask(body, g, nf, mats, bay[g["mask_side"]], kd, lips, c)

    print("HELMET c=%s thp=%.2f top=%.3f z_brow=%.3f y_back=%.3f" % (c.round(3), thp, top, z_brow, y_back))
    top = max(top, float(Pw[:, 2].max()) + T)
    return parts, top + 0.004


def mask_cup(name, W, Hh, Dd, mats, nu=40, nvr=14, scale=1.0, v0=0.0):
    """Oxygen-mask cup in a local frame: X width, Y nose(+)->chin(-), Z outward; rim at z=0.
    Teardrop outline (narrow at the nose), domed front. v0 > 0 starts the surface part-way up the dome."""
    bm = bmesh.new()
    vs = []
    for j in range(nvr):
        v = v0 + (1.0 - v0) * j / (nvr - 1)
        row = []
        for i in range(nu):
            t = 2 * math.pi * i / nu
            cx, cy = math.cos(t), math.sin(t)
            taper = 1.0 - 0.42 * max(0.0, cy) ** 1.3
            wid = W * taper * (1.0 - 0.45 * v ** 1.8) * scale
            hei = Hh * (1.0 - 0.32 * v ** 1.8) * scale * (1.0 if cy > 0 else 0.9)
            # the nose bridge sits lower (the cup is deeper at the chin, where the valve is)
            z = Dd * math.sin(v * math.pi / 2) * (0.75 + 0.25 * max(0.0, -cy)) * scale
            row.append(bm.verts.new((cx * wid, cy * hei - 0.006 * v * scale, z)))
        vs.append(row)
    for j in range(nvr - 1):
        for i in range(nu):
            i2 = (i + 1) % nu
            bm.faces.new((vs[j][i], vs[j][i2], vs[j + 1][i2], vs[j + 1][i]))
    bm.faces.new(vs[-1])
    return from_bmesh(name, bm, mats)


def build_hanging_mask(body, g, nf, mats, bayonet, kd, lips, c):
    """Oxygen mask unclipped on one side, hanging by its strap from the other bayonet receiver beside
    the jaw: rubber face piece, hard outer shell, exhalation valve, hose stub. Kept clear of the
    head, neck and neck ring."""
    s = 1 if bayonet[0][0] > c[0] else -1
    p_b, n_b = bayonet
    C, a = np.asarray(nf["C"]), np.asarray(nf["a"])
    hard_col = (0.10, 0.105, 0.10) if g.get("mask_col") == "grey" else (0.035, 0.04, 0.03)
    hard_m = mat_simple("mask_shell", hard_col, 0.45, coat=0.15, noise_rough=0.15)
    rubber = mat_simple("mask_rubber", (0.016, 0.016, 0.017), 0.5, spec=0.45, noise_rough=0.2)
    # neighbourhood for clearance tests: head + neck skin
    sel = body.body_mask & (body.co[:, 2] > C[2] - 0.03)
    pts_k = body.co[sel]
    kd2 = KDTree(len(pts_k))
    for i, p in enumerate(pts_k):
        kd2.insert(Vector(p), i)
    kd2.balance()
    W, Hh, Dd = 0.032, 0.046, 0.034
    # orientation: hanging, nose end up towards the bayonet, front facing out/forward
    zax = np.array([s * 0.80, -0.55, -0.12]); zax /= np.linalg.norm(zax)
    yax = np.array([0.0, 0.12, 1.0]) - zax * np.dot([0.0, 0.12, 1.0], zax)
    yax /= np.linalg.norm(yax)
    xax = np.cross(yax, zax)
    Rm = Matrix((Vector(xax), Vector(yax), Vector(zax))).transposed()
    Rn = np.array(Rm)
    centre = p_b + np.array([-s * 0.004, -0.006, -0.068])
    ring_top = (C + a * 0.026)[2]
    samples = [(x * W, y * Hh, z * Dd) for x in (-1, -0.5, 0, 0.5, 1) for y in (-1, -0.5, 0, 0.5, 1) for z in (0.0, 0.6)]
    samples = [q for q in samples if (q[0] / W) ** 2 + (q[1] / Hh) ** 2 <= 1.05]
    for _ in range(40):
        worst = 0.0
        push = np.zeros(3)
        Q = [centre + Rn @ np.array(q) for q in samples]
        for q in Q:
            qq, _, dist = kd2.find(Vector(q))
            if dist < 0.010:
                d = q - np.array(qq)
                inside = d.dot(q - (C + a * 0.1)) < 0
                dirv = d / max(dist, 1e-6)
                push += dirv * (0.010 - dist) * (-1 if inside else 1)
                worst = max(worst, 0.010 - dist)
        low = min(q[2] for q in Q)
        rad = max(np.hypot(*(q - C)[:2]) for q in Q)
        if low < ring_top + 0.003 and rad < nf["rx"] + 0.06:
            push[2] += (ring_top + 0.003 - low)
            worst = max(worst, ring_top + 0.003 - low)
        if worst <= 2e-4:
            break
        centre = centre + push * 0.6 + np.array([s, -0.4, 0]) * 0.0008
    face = mask_cup("o2_mask_face", W, Hh, Dd, [rubber])
    so = face.modifiers.new("solid", "SOLIDIFY"); so.thickness = 0.0035; so.offset = -1.0
    sub = face.modifiers.new("sub", "SUBSURF"); sub.levels = sub.render_levels = 1
    place(face, Vector(centre), Rm)
    hard = mask_cup("o2_mask_hard", W, Hh, Dd, [hard_m], scale=1.06, v0=0.32)
    sh = hard.modifiers.new("solid", "SOLIDIFY"); sh.thickness = 0.0025; sh.offset = -1.0
    add_bevel(hard, 0.0009, 2, angle=30, harden=True)
    sub = hard.modifiers.new("sub", "SUBSURF"); sub.levels = sub.render_levels = 1
    place(hard, Vector(centre + Rn @ np.array([0, 0, 0.0015])), Rm)
    parts = [face, hard]
    # exhalation valve + hose stub at the chin end
    vloc = np.array([0, -Hh * 0.45, Dd * 1.0])
    vpos = centre + Rn @ vloc
    vdir = Rn @ np.array([0, -0.55, 0.85]); vdir /= np.linalg.norm(vdir)
    valve = cylinder("o2_valve", 0.012, 0.012, [mats["metal_dark"]], seg=28, bevel=0.0018)
    place(valve, Vector(vpos), frame_from_z(Vector(vdir)))
    parts.append(valve)
    grill = cylinder("o2_valve_cap", 0.0085, 0.004, [mats["metal"]], seg=28, bevel=0.0012)
    place(grill, Vector(vpos + vdir * 0.007), frame_from_z(Vector(vdir)))
    parts.append(grill)
    hdir = Rn @ np.array([0, -1.0, 0.25]); hdir /= np.linalg.norm(hdir)
    h0 = vpos - vdir * 0.002 + hdir * 0.006
    hp = [h0, h0 + hdir * 0.02, h0 + hdir * 0.04 + np.array([0, -0.006, -0.012])]
    parts.append(corrugated("o2_hose", catmull_rom(hp, 10), 0.0085, [mats["hose"]]))
    # strap: from the upper side of the mask (towards the head) up to the bayonet receiver
    a0 = centre + Rn @ np.array([-s * np.sign(xax[0] * s or 1) * W * 0.0, Hh * 0.75, 0.006])
    b0 = p_b - n_b * 0.002
    m_ = (a0 + b0) / 2 + n_b * 0.006
    parts.append(tube("o2_strap", catmull_rom([a0, m_, b0], 8), 0.0026, [rubber], seg=8))
    return parts


# --------------------------------------------------------------------------- convenience
def dress_pilot(basemesh, seed_or_spec, cam_side=1, helmet=None, eyebrows=None, depth=0.55):
    """Build suit (+ helmet if the spec says so, or helmet=True/False overrides) for an MPFB
    basemesh. seed_or_spec: int seed or a gear_spec() dict. The helmet needs a hairless human."""
    g = gear_spec(seed_or_spec) if isinstance(seed_or_spec, int) else dict(seed_or_spec)
    if helmet is not None:
        g["helmet"] = bool(helmet)
    body = Body(basemesh, eyebrows)
    parts, nf, mats = build_suit_all(body, g, cam_side, depth=depth)
    top = None
    if g["helmet"]:
        hparts, top = build_helmet(body, g, nf, mats, cam_side=cam_side)
        parts += hparts
    return {"g": g, "body": body, "parts": parts, "nf": nf, "mats": mats, "helmet_top": top}
