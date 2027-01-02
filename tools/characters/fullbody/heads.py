"""The heads of the 64 pilots for the 3D crew in detail (apps/web/src/war/pilotHeads.ts): the people of portraits/people.py, as in their portraits.

  blender -b --python tools/characters/fullbody/heads.py -- --suits DIR --parts DIR 1 2 3 ...     these people -> DIR/<seed>.npz (a few seconds each)
  blender -b --python tools/characters/fullbody/heads.py -- --suits DIR --parts DIR --out DIR     all of them -> heads.pack and the pictures

build_heads.sh does both. Everyone has MakeHuman's own points, so the surface, its picture's layout, its bones and the shapes of a blink are stored once
and each person is only where their points are: in tenths of a millimetre from the mean, as differences, which pack small. The same for each hair style, pair of brows and lashes.
SUITS has pilot_m.blend and pilot_f.blend from `fine.py --blend`: the heads are set on those necks."""
import argparse
import gzip
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "portraits"), os.path.join(HERE, "..", "soldier")]
import people  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("seeds", nargs="*", type=int)
ap.add_argument("--suits", required=True)
ap.add_argument("--parts", required=True)
ap.add_argument("--out")
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
UNIT = 1e-4  # metres
SHAPES = {"blink": (("eye-left-closure", 1.0), ("eye-right-closure", 1.0)), "open": (("mouth-open", 0.55), ("mouth-part-later", 0.3)), "smile": (("mouth-corner-puller", 0.55), ("eye-left-slit", 0.2), ("eye-right-slit", 0.2))}  # as in fine.py


class Stop(Exception):
    pass


def script(seed):
    """make_pilot.py's functions, without running it."""
    path = os.path.join(HERE, "..", "portraits", "make_pilot.py"); src = open(path, encoding="utf-8").read().rstrip()
    assert src.endswith("\nmain()"), path
    # The simpler eyes, which have a picture.
    src = src.replace("high-poly/high-poly.mhclo", "low-poly/low-poly.mhclo").replace('"PROCEDURAL_EYES"', '"MAKESKIN"')
    keep, sys.argv = sys.argv, ["blender", "--", "--seed", str(seed), "--helmet", "off", "--out", os.path.join(a.parts, "unused.png"), "--cpu"]
    ns = {"__name__": "part", "__file__": path}
    exec(compile(src[: -len("main()")], path, "exec"), ns)
    sys.argv = keep; ns["setup_eyes"] = lambda *_: None
    return ns


def mesh(ob):
    """An object's points as it stands, its triangles, and the picture's place at each corner."""
    for m in ob.modifiers:
        m.show_viewport = False
    oe = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = oe.to_mesh(); me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); mw = np.array(ob.matrix_world); co = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
    t = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get("loops", t); vi = np.array([l.vertex_index for l in me.loops]); uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get("uv", uv)
    oe.to_mesh_clear()
    return co, vi[t].reshape(-1, 3), uv.reshape(-1, 2)[t].reshape(-1, 3, 2)


def normals(V, T):
    n = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); out = np.zeros_like(V)
    for i in range(3):
        np.add.at(out, T[:, i], n)
    return out / np.maximum(1e-12, np.linalg.norm(out, axis=1))[:, None]


def openness(V, T, at, n, far=0.07, rays=40):
    """How much of what is round each point is clear, 0 to 1."""
    tree = BVHTree.FromPolygons([tuple(v) for v in V], [tuple(t) for t in T.tolist()]); k = (np.arange(rays) + 0.5) / rays; h, g = np.sqrt(1 - k), np.pi * (1 + 5 ** 0.5) * np.arange(rays); out = np.ones(len(at))
    D = np.stack([np.cos(g) * np.sqrt(k), np.sin(g) * np.sqrt(k), h], 1)
    for i, (p, m) in enumerate(zip(at, n)):
        z = Vector(m)
        if z.length < 0.5:
            continue
        q = z.to_track_quat("Z", "Y"); M = np.array(q.to_matrix()); s = Vector(p + m * 0.0008)
        out[i] = sum(tree.ray_cast(s, Vector(d), far)[0] is None for d in D @ M.T) / rays
    return out


def suit(sex):
    with bpy.data.libraries.load(os.path.join(a.suits, f"pilot_{sex[0]}.blend")) as (src, to):
        to.scenes = list(src.scenes)
    s = to.scenes[0]; out = np.array(s["neck"]), list(s["neck_r"])
    for s in to.scenes:
        bpy.data.scenes.remove(s)
    return out


def person(seed):
    P = script(seed); spec = {}; got = {}
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.outliner.orphans_purge(do_recursive=True)

    def tune(s):
        people.tune(s); P["HAIR_COLOURS"]["own"] = (s["rgb"], {}); spec.update(s)

    def dress(body, by):
        G, plain, at = people.finish(P, spec, body, by, os.path.join(a.suits, "painting.npz"))
        G = P["gear"].Body(body, by["Eyebrows"][0]); nf = P["gear"].neck_frame(G); C = np.array(nf["C"])
        neck, r = NECK[spec["sex"]]; k = min(1.1, max(0.92, max(nf["rx"] / r[0], nf["ry"] / r[1]))); to = lambda p: neck + (p - C) / k
        co = to(G.co); got["skin"] = co
        # What lies under the collar stays just beneath the cloth.
        T = np.array([t for p in G.polys for t in ((p[0], p[1], p[2]), (p[0], p[2], p[-1])) if G.body_mask[list(p)].all()]); n = normals(co, T)
        h = (G.co - C) @ np.array(nf["a"]); deep = np.clip((-0.020 - h) / 0.02, 0, 1) * (np.abs(co[:, 0]) < 0.2); got["skin"] = co - n * (0.004 * deep)[:, None]
        if seed == SEED0:
            q = G.co - C; got["near"] = (h > 0.01) | ((h > -0.05) & (np.hypot((q @ np.array(nf["u"])) / nf["rx"], (q @ np.array(nf["w"])) / nf["ry"]) < 1.22)); got["near"] &= G.body_mask
            uv = np.empty(len(body.data.loops) * 2); body.data.uv_layers[0].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2); t = np.array([(l[0], l[i], l[i + 1]) for p in body.data.polygons for l in [list(p.loop_indices)] for i in range(1, len(l) - 1) if G.body_mask[list(p.vertices)].all()]); vi = np.array([l.vertex_index for l in body.data.loops])
            got.update(tris=vi[t], tri_uv=uv[t], plain=plain)
        around, faces, base = [got["skin"]], [T], len(co)
        for name, kind in (("eye", "Eyes"), ("brow", "Eyebrows"), ("lash", "Eyelashes"), ("hair", "Hair")):
            for o in by.get(kind, [])[:1]:
                V, t, uv = mesh(o); V = to(V); got.update({name: V, name + "_t": t, name + "_uv": uv})
                im = next(n.image for n in o.material_slots[0].material.node_tree.nodes if n.type == "TEX_IMAGE" and n.image and "normal" not in n.image.name.lower()) if name != "eye" else None
                got[name + "_pic"] = bpy.path.abspath(im.filepath) if im else ""
                if name == "hair":
                    around.append(V); faces.append(t + base)
        T_ = np.concatenate(faces); V_ = np.concatenate(around); near = got["near"] if "near" in got else NEAR
        sel = np.nonzero(near)[0]; o_ = np.zeros(len(co)); o_[sel] = openness(V_, T_, co[sel], n[sel]); got["light"] = o_.astype(np.float32)
        raise Stop

    try:
        P["main"](tune, dress)
    except Stop:
        pass
    info = dict(sex=spec["sex"], hair=spec["hair"], brow=spec["eyebrows"], lash=spec["eyelashes"], eye=spec["eye_texture"], skin=spec["skin"], rgb=list(spec["rgb"]), grown=list(spec["grown"]), beard=list(spec["beard"]), marks=spec["marks"], buzz=people.BUZZ.get(spec["hair"], 0))
    np.savez(os.path.join(a.parts, f"{seed}.npz"), info=json.dumps(info), **got)
    print("HEAD", seed, flush=True)


SEED0 = 64
if a.seeds:
    os.makedirs(a.parts, exist_ok=True)
    NECK = {s: suit(s) for s in ("male", "female")}
    first = os.path.join(a.parts, f"{SEED0}.npz")
    if a.seeds != [SEED0]:
        NEAR = np.load(first)["near"]
    for s in a.seeds:
        person(s)
    sys.exit(0)

# ------------------------------------------------------------------------------- all together
from PIL import Image  # noqa: E402

import base  # noqa: E402

ALL = {int(f[:-4]): dict(np.load(os.path.join(a.parts, f))) for f in os.listdir(a.parts) if f.endswith(".npz")}
SEEDS = sorted(ALL); INFO = {s: json.loads(str(ALL[s]["info"])) for s in SEEDS}
os.makedirs(a.out, exist_ok=True)
blob, head = [], {}


def put(arr, kind):
    """Numbers as differences from the one before, low bytes then high: they pack far better so. Returns where they are."""
    x = np.asarray(arr)
    if kind == "d16":
        x = x.reshape(len(x), -1).T.ravel().astype(np.int32); x = np.diff(x, prepend=0); assert np.abs(x).max() < 32768; x = (x << 1 ^ x >> 31).astype(np.uint16); b = (x & 255).astype(np.uint8).tobytes() + (x >> 8).astype(np.uint8).tobytes(); n = len(x)
    else:
        b = x.astype(np.uint8).ravel().tobytes(); n = len(b)
    at = sum(map(len, blob)); blob.append(b)
    return [at, n]


def surface(T, uv, name):
    """Points split where the picture's layout is cut: which point each is, its place in the picture, and the triangles."""
    key = np.concatenate([T.reshape(-1, 1).astype(float), np.round(uv.reshape(-1, 2) * 65535)], 1); u, inv = np.unique(key, axis=0, return_inverse=True)
    # In the order the triangles use them.
    first = np.full(len(u), len(key)); np.minimum.at(first, inv.ravel(), np.arange(len(key))); order = np.argsort(first); rank = np.empty(len(u), int); rank[order] = np.arange(len(u)); u = u[order]
    assert len(u) < 65536
    return dict(of=put(u[:, 0], "d16"), u=put(np.clip(u[:, 1], 0, 65535).astype(np.int64) >> 1, "d16"), v=put(np.clip(u[:, 2], 0, 65535).astype(np.int64) >> 1, "d16"), tris=put(rank[inv.ravel()], "d16"))


turn = lambda p: np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)  # to the game's axes
fixed = lambda p: np.round(turn(p) / UNIT).astype(np.int64)
near = ALL[SEED0]["near"]; T, UV, plain = ALL[SEED0]["tris"], ALL[SEED0]["tri_uv"], ALL[SEED0]["plain"]
ok = near[T].all(1); T, UV = T[ok], UV[ok]; sel = np.unique(T); num = np.full(len(near), -1); num[sel] = np.arange(len(sel)); T = num[T]
# MakeHuman's picture is of a whole body. Ours has its piece with the head (and the inside of the mouth), and the rest of the neck in a strip under it.
PIC, STRIP = (768, 1792), 128
side = UV[:, :, 0].min(1) > 0.6; uvs = UV.copy(); pieces = []
for on, x0, y0, w, h in ((side, 0, STRIP, PIC[0], PIC[1] - STRIP), (~side, 0, 0, PIC[0], STRIP)):
    q = UV[on].reshape(-1, 2); lo, hi = np.maximum(q.min(0) - 0.004, 0), np.minimum(q.max(0) + 0.004, 1); pieces.append((lo, hi, x0, y0, w, h))
    uvs[on] = ((UV[on] - lo) / (hi - lo) * (w, h) + (x0, y0)) / PIC
print("HEAD points", len(sel), "triangles", len(T), "pieces", pieces)
mean = np.mean([ALL[s]["skin"][sel] for s in SEEDS], 0)
head["skin"] = dict(n=len(sel), mean=put(fixed(mean), "d16"), **surface(T, uvs, "skin"))

# Bones, from the same points on the body the suits were made on.
mb = base.load_make_body("male", "pilot", 11)
sp = mb["specmod"].build_spec(11, mb["DATA_TARGETS"], sex="male", outfit="undersuit"); bm, by = mb["build_human"](sp, False); arm = by["ARMATURE"][0]
mb["prune_bones"](arm, [bm]); bones = mb["bone_names"](arm); names = {g.index: g.name for g in bm.vertex_groups}
W = []
for i in sel:
    w = sorted(((g.weight, names[g.group]) for g in bm.data.vertices[int(i)].groups if names[g.group] in bones), reverse=True)[:4]; t = sum(x for x, _ in w) or 1; W.append([(n, x / t) for x, n in w])
used = sorted({n for w in W for n, _ in w}); head["bones"] = used
head["skin"]["bone"] = put([[used.index(w[j][0]) if j < len(w) else 0 for j in range(4)] for w in W], "u8"); head["skin"]["weight"] = put([[round(w[j][1] * 255) if j < len(w) else 0 for j in range(4)] for w in W], "u8")

# A blink, an open mouth and a smile. MakeHuman's are in decimetres, y up.
UNITS = os.path.join(mb["LocationService"].get_mpfb_data("targets"), "expression", "units", "caucasian")


def unit(name):
    out = np.zeros((len(near), 3))
    with gzip.open(os.path.join(UNITS, name + ".target.gz"), "rt") as f:
        for line in f:
            q = line.split()
            if len(q) == 4 and q[0].isdigit() and int(q[0]) < len(out):
                x, y, z = (float(c) for c in q[1:]); out[int(q[0])] = (x, -z, y)
    return out * 0.1


moves = [sum(unit(u) * k for u, k in us)[sel] for us in SHAPES.values()]
head["skin"]["moves"] = [put(fixed(m), "d16") for m in moves]
# How far the lids have to go on each: from the point that moves most to what it meets.
pl = plain[sel]; up = int(np.argmin(moves[0][:, 2] * (pl[:, 0] > 0))); end = pl[up] + moves[0][up]; still = np.abs(moves[0][:, 2]) < np.abs(moves[0][up, 2]) * 0.35
meet = int(np.argmin(np.linalg.norm(pl - end, axis=1) + (~still | (pl[:, 2] > pl[up, 2] - 0.004)) * 9)); gap = lambda p: p[up, 2] - p[meet, 2]
print("LIDS", gap(pl), np.linalg.norm(moves[0][up]))

# The pieces that differ by style.
for kind in ("eye", "brow", "lash", "hair"):
    head[kind] = {}
    for style in sorted({"eye" if kind == "eye" else INFO[s][kind] for s in SEEDS if kind in ALL[s]}):
        who = [s for s in SEEDS if kind in ALL[s] and (kind == "eye" or INFO[s][kind] == style)]; r = ALL[who[0]]; m = np.mean([ALL[s][kind] for s in who], 0)
        e = head[kind][style] = dict(n=len(m), mean=put(fixed(m), "d16"), **surface(r[kind + "_t"], r[kind + "_uv"], kind))
        skin = r["skin"][sel]
        if kind in ("brow", "lash"):
            d = np.linalg.norm(r[kind][:, None] - skin[None], axis=2); i = np.argsort(d, 1)[:, :4]; w = 1 / (np.take_along_axis(d, i, 1) + 0.0015); w /= w.sum(1)[:, None]
            e["moves"] = [put(fixed((mv[i] * w[..., None]).sum(1)), "d16") for mv in moves]
        if kind == "hair":
            # How close to the head each lock lies, and where there is scalp under it.
            c = np.array([0, r["eye"][:, 1].mean() + 0.085, r["eye"][:, 2].mean() + 0.03]); q = np.linalg.norm(r[kind] - c, axis=1); e["light"] = put(np.clip((q - np.percentile(q, 5)) / (np.percentile(q, 75) - np.percentile(q, 5)), 0, 1) * 255, "u8")
            tree = BVHTree.FromPolygons([tuple(v) for v in r[kind]], [tuple(t) for t in r[kind + "_t"].tolist()]); brow = r["brow"][:, 2].max() + 0.012; eye_y = r["eye"][:, 1].mean(); chin = skin[:, 2].min() + 0.03
            e["scalp"] = put([255 * (1 - min(1, max(0, (tree.find_nearest(Vector(p))[3] - 0.006) / 0.012))) if p[2] > chin and (p[2] > brow or p[1] > eye_y + 0.075) else 0 for p in skin], "u8")
        for s in who:
            ALL[s]["of_" + kind] = fixed(m)
people_ = head["people"] = {}
for s in SEEDS:
    r, f = ALL[s], INFO[s]; e = people_[s] = {k: f[k] for k in ("hair", "brow", "lash", "eye", "skin", "rgb", "grown", "beard", "marks", "buzz")}
    e["rgb"], e["grown"] = [round(c, 4) for c in e["rgb"]], [round(c, 4) for c in e["grown"]]
    e["lid"] = round(float(np.clip(gap(r["skin"][sel]) / gap(pl), 0.4, 1.8)), 3); e["at"] = {"skin": put(fixed(r["skin"][sel]) - fixed(mean), "d16"), "light": put(r["light"][sel] * 255, "u8")}
    for kind in ("eye", "brow", "lash", "hair"):
        if kind in r:
            e["at"][kind] = put(fixed(r[kind]) - r["of_" + kind], "d16")

# ------------------------------------------------------------------------------- pictures
DATA = mb["LocationService"].get_user_data()


def save(img, name, q):
    p = os.path.join(a.out, name + ".webp"); img.save(p, quality=q, method=6); print(name, os.path.getsize(p) // 1024, "KB")


def crop(im):
    W_, H_ = im.size; out = Image.new("RGB", PIC)
    for lo, hi, x0, y0, w, h in pieces:
        out.paste(im.crop((int(lo[0] * W_), int((1 - hi[1]) * H_), int(hi[0] * W_), int((1 - lo[1]) * H_))).resize((w, h), Image.LANCZOS), (x0, PIC[1] - y0 - h))
    return out


where, shown = people.spread(uvs * np.array([PIC[0] / PIC[1], 1]), len(T), pl[T], PIC[1]); where, shown = where[:, :PIC[0]], shown[:, :PIC[0]]
cheeks = shown & (where[..., 1] < -0.09) & (where[..., 2] > 1.44) & (where[..., 2] < 1.60)  # the front of the face, for its tone
head["tone"] = {}
for k in sorted({i["skin"] for i in INFO.values()}):
    d = os.path.join(DATA, "skins", k); im = Image.open(os.path.join(d, next(f for f in sorted(os.listdir(d)) if f.endswith(".png") and "diffuse" in f))).convert("RGB")
    im = crop(im); x = np.asarray(im)[cheeks[::-1]] / 255; x = np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4); head["tone"][k] = [round(float(c), 4) for c in np.median(x, 0)]; save(im, "skin_" + k, 80)
b, m = people.paint(where.astype(float), people.landmarks(plain, {k: np.array(v) for k, v in (lambda g: {n: g[n] for n in ("lips", "ears", "scalp", "body", "joint-l-eye")})(mb["gear"].Body(bm).groups).items()}))
b, m = b * shown[..., None], m * shown[..., None]
tiles = [np.stack(x, -1) for x in ((b[..., 0], b[..., 1], b[..., 2]), (b[..., 3], m[..., 0], m[..., 3]), (m[..., 1], m[..., 2], m[..., 2] * 0))]
save(Image.fromarray((np.concatenate([t[::-1] for t in tiles], 1) * 255).clip(0, 255).astype(np.uint8)).resize((PIC[0] * 3 // 2, PIC[1] // 2), Image.LANCZOS), "marks", 88)


def grey(path, size, keep_alpha=True):
    """A picture of hair as light and dark alone: the game colours it."""
    im = np.asarray(Image.open(path).convert("RGBA").resize(size, Image.LANCZOS)) / 255.0; g = im[..., :3] @ np.array([0.3, 0.55, 0.15]); on = im[..., 3] > 0.5
    g = np.clip(g / max(1e-3, np.percentile(g[on], 60)) * 0.5, 0, 1); g = np.clip(0.5 * (g / 0.5) ** 0.6, 0, 1); return Image.fromarray((np.stack([g, g, g, im[..., 3]], -1) * 255).astype(np.uint8))


for style in head["hair"]:
    save(grey(str(next(ALL[s]["hair_pic"] for s in SEEDS if INFO[s]["hair"] == style)), (640, 640)), style, 66)
# Brows, lashes and eyes on one sheet: brows in rows of four, then lashes beside them, and the eyes along the bottom.
W_, H_ = 1536, 640; sheet = Image.new("RGBA", (W_, H_), (128, 128, 128, 0)); head["sheet"] = {}


def lay(im, x, y, name, flat=None):
    im = im.convert("RGBA")
    if flat is not None:
        im = Image.merge("RGBA", [Image.new("L", im.size, flat)] * 3 + [im.getchannel("A")])
    sheet.paste(im, (x, y)); w, h = im.size; head["sheet"][name] = [x / W_, 1 - (y + h) / H_, w / W_, h / H_]


for i, n in enumerate(head["brow"]):
    lay(Image.open(str(next(ALL[s]["brow_pic"] for s in SEEDS if INFO[s]["brow"] == n))).convert("RGBA").resize((256, 128), Image.LANCZOS), i % 4 * 256, i // 4 * 128, n, 128)
for i, n in enumerate(head["lash"]):
    lay(Image.open(str(next(ALL[s]["lash_pic"] for s in SEEDS if INFO[s]["lash"] == n))).convert("RGBA").resize((256, 128), Image.LANCZOS), 1024 + i % 2 * 256, i // 2 * 128, n, 5)
for i, n in enumerate(sorted({i["eye"] for i in INFO.values()})):
    lay(Image.open(os.path.join(DATA, "eyes", "materials", n + "_eye.png")).convert("RGB").resize((256, 256), Image.LANCZOS), i * 256, 384, n)
save(sheet, "fringe", 86)
text = json.dumps(head, separators=(",", ":")).encode(); text += b" " * (-len(text) % 4)
with open(os.path.join(a.out, "heads.pack"), "wb") as f:
    f.write(gzip.compress(len(text).to_bytes(4, "little") + text + b"".join(blob), 9, mtime=0))
print("WROTE heads.pack", os.path.getsize(os.path.join(a.out, "heads.pack")) // 1024, "KB")
