"""Who the 64 pilots are: what makes each face their own. make_pilot.py's seed gives the sex, age, colouring and small irregularities; this gives
the features you would know them by (bones, nose, eyes, mouth), hair, beard and marks. For the portraits (fullbody/portrait.py) and the heads
the 3D pilots wear (fullbody/heads.py), so that they match.

Sex, colouring and suit must stay as they are: saved campaigns have pilots with these faces, and the engine picks them by sex."""
import os

import numpy as np

from lean import lean

LR = lambda n, v: {f"{s}-{n}": v for s in "lr"}
# Features, by the word used for them below: MakeHuman's shapes and how far to go.
SHAPE = {
    # nose
    "hook": {"nose-hump-incr": 0.75, "nose-point-down": 0.5, "nose-scale-depth-incr": 0.35}, "broad": {"nose-scale-horiz-incr": 0.6, "nose-nostrils-width-incr": 0.5, "nose-volume-incr": 0.3},
    "button": {"nose-scale-vert-decr": 0.55, "nose-point-up": 0.55, "nose-curve-concave": 0.4}, "longnose": {"nose-scale-vert-incr": 0.65, "nose-scale-depth-incr": 0.35, "nose-point-width-decr": 0.3},
    "greek": {"nose-greek-incr": 0.7, "nose-width1-incr": 0.3}, "broken": {"nose-trans-in": 0.22, "nose-hump-incr": 0.5, "nose-width2-incr": 0.55}, "fine": {"nose-scale-horiz-decr": 0.55, "nose-point-width-decr": 0.4, "nose-volume-decr": 0.3},
    "flat": {"nose-scale-depth-decr": 0.5, "nose-width2-incr": 0.4, "nose-compression-compress": 0.3},
    # jaw, chin and the whole head
    "square": {"head-square": 0.7, "chin-bones-incr": 0.9, "chin-width-incr": 0.6}, "round": {"head-round": 0.9, "head-fat-incr": 0.35}, "long": {"head-rectangular": 0.5, "head-scale-vert-incr": 0.5, "chin-height-incr": 0.5},
    "heart": {"head-invertedtriangular": 0.9, "chin-width-decr": 0.5}, "oval": {"head-oval": 0.8}, "diamond": {"head-diamond": 0.9}, "heavy": {"head-triangular": 0.7, "chin-jaw-drop-incr": 0.35, "head-fat-incr": 0.3},
    "chin": {"chin-prominent-incr": 0.75, "chin-height-incr": 0.4}, "weak": {"chin-prominent-decr": 0.45, "chin-height-decr": 0.35}, "cleft": {"chin-cleft-incr": 0.9}, "narrow": {"head-scale-horiz-decr": 0.5}, "wide": {"head-scale-horiz-incr": 0.5},
    # cheeks
    "gaunt": {**LR("cheek-volume-decr", 1.0), **LR("cheek-inner-decr", 0.8), "head-fat-decr": 0.9}, "soft": {**LR("cheek-volume-incr", 0.5), "head-fat-incr": 0.25}, "high": {**LR("cheek-bones-incr", 1.0), **LR("cheek-trans-up", 0.6)},
    # eyes
    "big": LR("eye-scale-incr", 0.65), "small": LR("eye-scale-decr", 0.5), "close": LR("eye-trans-in", 0.45), "apart": LR("eye-trans-out", 0.5), "tilt": {**LR("eye-corner2-up", 0.65), **LR("eye-corner1-down", 0.2)},
    "droop": {**LR("eye-corner2-down", 0.65), **LR("eye-eyefold-down", 0.3)}, "hooded": {**LR("eye-eyefold-down", 0.7), **LR("eye-height2-decr", 0.35)}, "bags": {**LR("eye-bag-incr", 0.8)},
    # brow
    "ridge": {"eyebrows-trans-forward": 0.9, "eyebrows-trans-down": 0.5}, "arched": {"eyebrows-angle-up": 0.7, "eyebrows-trans-up": 0.35}, "frown": {"eyebrows-angle-down": 0.6, "eyebrows-trans-down": 0.4}, "tall": {"forehead-scale-vert-incr": 0.6}, "low": {"forehead-scale-vert-decr": 0.5},
    # mouth
    "full": {"mouth-lowerlip-volume-incr": 0.6, "mouth-upperlip-volume-incr": 0.6, "mouth-lowerlip-height-incr": 0.35, "mouth-upperlip-height-incr": 0.35}, "thin": {"mouth-lowerlip-height-decr": 0.5, "mouth-upperlip-height-decr": 0.55, "mouth-upperlip-volume-decr": 0.4},
    "wry": {"mouth-trans-in": 0.18, "mouth-angles-up": 0.35}, "grim": {"mouth-angles-down": 0.55}, "broadmouth": {"mouth-scale-horiz-incr": 0.6}, "smallmouth": {"mouth-scale-horiz-decr": 0.55},
    # ears
    "ears": {**LR("ear-wing-incr", 0.9), **LR("ear-scale-incr", 0.4)}, "lobes": LR("ear-lobe-incr", 0.9),
}
HAIR = {  # linear
    "black": (0.018, 0.015, 0.013), "dark": (0.045, 0.026, 0.015), "brown": (0.105, 0.056, 0.028), "chestnut": (0.15, 0.058, 0.024), "fair": (0.25, 0.155, 0.078), "sand": (0.38, 0.25, 0.125), "blond": (0.58, 0.43, 0.23),
    "red": (0.34, 0.085, 0.022), "copper": (0.46, 0.15, 0.04), "iron": (0.235, 0.23, 0.225), "silver": (0.46, 0.45, 0.44), "white": (0.72, 0.71, 0.69), "crimson": (0.36, 0.012, 0.022), "teal": (0.012, 0.19, 0.20), "violet": (0.15, 0.035, 0.27), "rose": (0.62, 0.16, 0.24), "cobalt": (0.02, 0.07, 0.38),
}
EYES = {"brown": "brown", "dark": "brown", "light": "brownlight", "hazel": "brownlight", "green": "green", "blue": "blue", "grey": "grey", "ice": "ice"}
BEARDS = {  # how thick it is over the lip, on the chin and along the jaw
    "stubble": (0.34, 0.34, 0.30), "full": (1, 1, 1), "goatee": (1, 1, 0), "moustache": (1, 0, 0), "chin": (0, 1, 0), "strap": (0.25, 0.9, 0.85), "short": (0.7, 0.72, 0.68),
}
MARKS = ("freckles", "slash", "jaw", "stripe")
# seed: hair, its colour, eyes, brows (eyebrow0NN), features; then a beard and marks for some. Hair "buzz" is cropped to the skull and "bald" shaved.
CAST = {
    1: ("bob02", "black", "dark", 9, "round button full soft"),
    2: ("afro01", "black", "dark", 4, "long broad full", "chin"),
    3: ("ponytail01", "chestnut", "green", 6, "heart fine high arched"),                                   # Ilse Kord
    4: ("buzz", "sand", "light", 2, "diamond broad full high big"),
    5: ("short02", "brown", "hazel", 5, "square broken ridge cleft wry", "full"),                          # Bram Holloway
    6: ("short04", "black", "dark", 8, "narrow longnose thin gaunt", "", "jaw"),
    7: ("braid01", "black", "dark", 7, "oval flat full tilt", "", "stripe"),
    8: ("long01", "red", "green", 1, "round button big", "", "freckles"),
    9: ("short01", "blond", "ice", 10, "square greek chin low"),
    10: ("buzz", "black", "dark", 12, "wide broad ridge heavy", "goatee"),
    11: ("short02", "iron", "dark", 3, "long hook gaunt bags", "moustache"),
    12: ("bald", "black", "light", 4, "round broad lobes full", "full"),
    13: ("braid01", "black", "dark", 11, "diamond high fine frown tall", "", "slash"),                     # Kira Solace
    14: ("afro01", "chestnut", "light", 3, "heart button full big apart"),
    15: ("short01", "black", "dark", 5, "heavy flat ridge hooded", "strap"),
    16: ("short02", "crimson", "dark", 10, "heart button tilt wry arched"),                                # Syl Ketch
    17: ("bald", "iron", "dark", 8, "wide flat hooded grim chin", "goatee"),
    18: ("bob02", "violet", "dark", 9, "oval fine full high"),
    19: ("short04", "copper", "blue", 12, "long ears longnose thin", "stubble", "freckles"),
    20: ("short01", "iron", "dark", 1, "square broad bags wry", "short"),
    21: ("short02", "silver", "dark", 2, "narrow high thin tilt"),
    22: ("short01", "black", "dark", 10, "round soft button smallmouth ears"),
    23: ("buzz", "silver", "green", 5, "gaunt hook long hooded", "stubble", "slash"),
    24: ("afro01", "brown", "light", 3, "heart fine broadmouth big"),
    25: ("long01", "black", "dark", 6, "heavy broad full arched"),
    26: ("short04", "dark", "grey", 4, "diamond greek ridge frown chin", "stubble"),                       # Tobin Reyes
    27: ("bald", "white", "dark", 12, "square broad heavy ridge bags wry", "full"),                        # Drav Okono
    28: ("braid01", "copper", "hazel", 11, "narrow longnose full apart"),
    29: ("short01", "silver", "dark", 1, "oval thin droop flat", "moustache"),
    30: ("short02", "fair", "blue", 8, "round button ears weak", "", "freckles"),
    31: ("short04", "white", "ice", 7, "diamond gaunt high fine grim"),
    32: ("buzz", "black", "light", 9, "oval high full tilt arched", "", "stripe"),
    33: ("buzz", "black", "dark", 5, "square broken grim cleft", "", "jaw"),
    34: ("short02", "iron", "dark", 4, "long longnose gaunt droop", "goatee"),
    35: ("short01", "black", "dark", 10, "oval greek full close", "moustache"),
    36: ("ponytail01", "iron", "dark", 1, "diamond high hooded grim bags chin", "", "slash"),                    # Mara Venn
    37: ("bald", "sand", "blue", 3, "wide broken ridge chin small", "full"),
    38: ("short04", "black", "dark", 8, "narrow fine high tall", "stubble"),
    39: ("short02", "cobalt", "blue", 9, "heart button big wry"),
    40: ("afro01", "dark", "dark", 12, "narrow fine close weak smallmouth"),
    41: ("long01", "dark", "light", 2, "oval greek thin droop"),
    42: ("bald", "black", "dark", 4, "diamond gaunt high close broadmouth", "", "stripe"),
    43: ("braid01", "dark", "dark", 10, "round flat frown smallmouth"),                                    # Wren Tal
    44: ("braid01", "silver", "dark", 6, "long broad high bags broadmouth"),                               # Tessa Varn
    45: ("short01", "teal", "dark", 7, "diamond fine tilt frown"),
    46: ("short01", "dark", "dark", 5, "round broad soft ears", "goatee"),
    47: ("ponytail01", "rose", "dark", 9, "heart soft full close"),
    48: ("short04", "black", "dark", 3, "heavy broad wry hooded lobes", "strap"),
    49: ("ponytail01", "blond", "blue", 1, "long greek chin apart"),
    50: ("short02", "black", "dark", 12, "heart high full arched"),
    51: ("bald", "black", "dark", 11, "heart high big full tall"),
    52: ("long01", "black", "dark", 8, "narrow high longnose thin tilt", "goatee"),
    53: ("short01", "chestnut", "green", 10, "long hook close wry", "moustache"),                          # Corin Hale
    54: ("short02", "blond", "dark", 1, "diamond flat tilt broadmouth"),
    55: ("short02", "copper", "green", 11, "square longnose thin arched", "", "freckles"),
    56: ("ponytail01", "sand", "grey", 5, "long greek gaunt chin", "short"),
    57: ("bob02", "fair", "hazel", 6, "oval button small weak"),
    58: ("short04", "white", "dark", 12, "square flat ridge full", "short"),
    59: ("short04", "iron", "dark", 3, "gaunt hook high thin frown"),
    60: ("ponytail01", "black", "light", 7, "wide flat high broadmouth wry", "", "freckles"),
    61: ("bald", "black", "dark", 10, "oval hook droop thin", "moustache", "jaw"),
    62: ("buzz", "iron", "dark", 1, "heavy broken broad bags grim", "full"),
    63: ("long01", "silver", "dark", 11, "round soft droop thin wry"),
    64: ("short02", "dark", "hazel", 4, "square fine cleft frown close", "stubble"),
}


def who(seed):
    hair, colour, eye, brow, feats, beard, marks = (*CAST[seed], "", "")[:7]
    return dict(hair=hair, colour=colour, eye=eye, brow=brow, feats=feats.split(), beard=beard, marks=marks.split())


def tune(spec):
    """make_pilot.py's person of this seed, with the face that is theirs."""
    w = who(spec["seed"])
    mine = {}
    for f in w["feats"]:
        for k, v in SHAPE.get(f, {}).items():
            mine[k] = max(mine.get(k, 0), v)
    # The lean look is a start; what they have of their own takes its place.
    base = {t["target"]: t["value"] * 0.55 for t in lean([], spec["sex"]) if not t["target"].startswith("head-") or not any(k.startswith("head-") for k in mine)}
    turned = lambda k: k.rsplit("-", 1)[0]
    own = {turned(k) for k in mine}
    small = [{**t, "value": round(t["value"] * 0.7, 3)} for t in spec["targets"] if turned(t["target"]) not in own and not t["target"].startswith("head-")]
    for t in small:
        base.pop(t["target"], None)
    spec["targets"] = small + [{"target": k, "value": round(v, 3)} for k, v in {**{k: v for k, v in base.items() if turned(k) not in own}, **mine}.items()]
    soft = "gaunt" in w["feats"] and -0.06 or any(f in w["feats"] for f in ("soft", "heavy", "round")) and 0.09 or 0
    spec["phenotype"].update(muscle=0.64, weight=0.48 + soft, height=0.6, proportions=0.85, cupsize=0.4)
    spec.update(hair=w["hair"], eyebrows=f"eyebrow{w['brow']:03d}", eye_texture=EYES[w["eye"]], rgb=HAIR[w["colour"]], beard=BEARDS.get(w["beard"], (0, 0, 0)), marks=w["marks"], grey=0)
    spec["hair_colour"] = "own"; spec["eye_colour"] = {"dark": "dark_brown", "light": "hazel", "ice": "grey"}.get(w["eye"], w["eye"])
    if w["hair"] == "bob02":
        spec["head_turn"] = -abs(spec["head_turn"])  # from the side its fringe leaves open
    # Dyed hair leaves the brows and any beard as they grew, and those of the fair are darker.
    spec["grown"] = HAIR["black"] if w["colour"] in ("violet", "teal", "cobalt", "crimson", "rose") else (0.15, 0.082, 0.038) if w["colour"] in ("sand", "blond") else HAIR[w["colour"]]


# ------------------------------------------------------------------------------- beards and marks, painted by where a place is on MakeHuman's plain face
def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(p, k, seed=0):
    """Value noise over points, 0 to 1."""
    q = np.asarray(p) * k + 31.7 + seed * 7.1
    i = np.floor(q).astype(np.int64); f = q - i; f = f * f * (3 - 2 * f)
    out = 0
    for d in range(8):
        o = np.array([d & 1, d >> 1 & 1, d >> 2 & 1]); c = i + o
        h = (c[..., 0] * 73856093 ^ c[..., 1] * 19349663 ^ c[..., 2] * 83492791 ^ seed * 2654435) & 0x7FFFFFFF
        h = (h * 1103515245 + 12345 & 0x7FFFFFFF) * 48271 % 2147483647 / 2147483647
        out = out + h * np.prod(np.where(o, f, 1 - f), -1)
    return out


def line(p, a, b, wide, bend=0.0):
    """How close to a stroke from a to b seen from the front (x, z)."""
    a, b = np.array(a), np.array(b); d = b - a; q = p[..., [0, 2]] - a
    t = np.clip((q @ d) / (d @ d), 0, 1); off = q - t[..., None] * d - np.stack([-d[1] * t, d[0] * t], -1) * 0 + np.sin(t * np.pi)[..., None] * bend * np.array([-d[1], d[0]]) / np.linalg.norm(d)
    return smooth(wide, wide * 0.35, np.linalg.norm(off, axis=-1) / np.maximum(0.35, np.sin(np.clip(t, 0.04, 0.96) * np.pi) ** 0.5))


def paint(p, at):
    """For places p on the plain face (metres, facing -y) and its landmarks: beard over the lip, on the chin, along the jaw, cropped scalp; then the MARKS."""
    x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
    eye, mouth, ear = at["eye"], at["mouth"], at["ear"]
    edge = (noise(p, 260) - 0.5) * 0.006
    lips = np.hypot(x / at["mouth_w"], (z - mouth[2]) / at["mouth_h"])
    off = smooth(1.0, 1.25, lips)
    front = smooth(ear[1] - 0.004, ear[1] - 0.016, y)
    nose = at["nose"][2]
    lip = smooth(0.034, 0.027, x + edge) * smooth(mouth[2] - 0.004, mouth[2] + 0.002, z) * smooth(nose + 0.002, nose - 0.002, z + x * 0.22 + edge * 0.4) * off * smooth(mouth[1] + 0.03, mouth[1] + 0.02, y)
    low = smooth(at["chin"][2] - 0.022, at["chin"][2] - 0.008, z + edge - np.maximum(0, y - at["chin"][1] - 0.02) * 0.35)
    chin = smooth(0.032, 0.022, x + edge) * smooth(mouth[2] + 0.002, mouth[2] - 0.004, z) * low * off * smooth(at["chin"][1] + 0.055, at["chin"][1] + 0.035, y)
    # Cheeks: below a line from the corner of the mouth up to the ear.
    k = np.clip((y - mouth[1] - 0.012) / (ear[1] - mouth[1] - 0.012), 0, 1)
    top = mouth[2] + 0.008 + (ear[2] + 0.012 - mouth[2] - 0.008) * k ** 1.5
    jaw = smooth(top + 0.006, top - 0.006, z + edge) * low * front * off * smooth(0.010, 0.020, x + edge)
    hair = at["hairline"]
    scalp = np.maximum(smooth(hair - 0.003, hair + 0.007, z + edge - np.maximum(0, 0.045 - x) * 0.10 + np.maximum(0, x - 0.052) * 0.6) * smooth(-9, -8, y), smooth(ear[1] + 0.012, ear[1] + 0.022, y + edge) * smooth(ear[2] - 0.048, ear[2] - 0.030, z))
    scalp = np.maximum(scalp, smooth(ear[1] - 0.020, ear[1] - 0.012, y + edge) * smooth(ear[2] + 0.004, ear[2] + 0.02, z) * smooth(0.055, 0.062, x))
    # Marks. Freckles lie over the nose and cheeks.
    spots = smooth(0.66, 0.80, noise(p, 330, 1)) * 0.9 + smooth(0.72, 0.84, noise(p, 560, 2)) * 0.6
    freckles = np.clip(spots, 0, 1) * smooth(0.040, 0.010, np.abs(z - (eye[2] - 0.022))) * smooth(0.062, 0.035, x) * smooth(ear[1] - 0.03, ear[1] - 0.05, y)
    e, m, face = eye, mouth, smooth(ear[1] - 0.01, ear[1] - 0.03, y)
    slash = np.maximum(line(p, (e[0] + 0.010, e[2] + 0.040), (e[0] + 0.001, e[2] + 0.010), 0.0048), line(p, (e[0] - 0.001, e[2] - 0.012), (e[0] - 0.008, e[2] - 0.044), 0.0050, 0.002)) * face
    cut = np.maximum(line(p, (-0.052, m[2] + 0.020), (-0.024, m[2] - 0.020), 0.0055, 0.003), line(p, (-0.046, m[2] - 0.006), (-0.034, m[2] + 0.008), 0.0030)) * face
    stripe = smooth(0.0042, 0.0034, np.abs(z - (e[2] - 0.021) - (x - 0.03) * 0.12 + edge * 0.15)) + smooth(0.0026, 0.0018, np.abs(z - (e[2] - 0.031) - (x - 0.03) * 0.12 + edge * 0.15))
    stripe = stripe * smooth(0.020, 0.023, x) * smooth(0.058, 0.054, x) * face
    # Hairs, finer down than across.
    hairs = 0.72 + 0.28 * np.clip(noise(p * np.array([1, 1, 0.35]), 1500, 3) * 0.7 + noise(p, 420, 4) * 0.7 - 0.1, 0, 1)
    lip, chin, jaw = lip * hairs, chin * hairs, jaw * hairs
    return np.stack([lip, chin, jaw, np.clip(scalp, 0, 1)], -1), np.stack([freckles, slash, cut, np.clip(stripe, 0, 1)], -1)


def landmarks(plain, groups):
    """Of the plain face, from MakeHuman's own joints and groups."""
    g = lambda n: plain[groups[n]]
    lips, ears, scalp = g("lips"), g("ears"), g("scalp"); skin = g("body"); mid = skin[(np.abs(skin[:, 0]) < 0.004) & (skin[:, 1] < -0.145)]
    eye, mouth = g("joint-l-eye").mean(0), (lips.min(0) + lips.max(0)) / 2; mouth[1:] = lips[:, 1].min(), mouth[2] + 0.001
    under = mid[(mid[:, 2] > mouth[2]) & (mid[:, 2] < mouth[2] + 0.018)]; chin = mid[(mid[:, 2] < mouth[2] - 0.022) & (mid[:, 2] > mouth[2] - 0.06)]
    return dict(eye=eye, mouth=mouth, mouth_w=np.abs(lips[:, 0]).max(), mouth_h=np.ptp(lips[:, 2]) * 0.36, nose=under[under[:, 2].argmax()], chin=chin[chin[:, 2].argmin()], ear=(ears.min(0) + ears.max(0)) / 2,
                hairline=scalp[(np.abs(scalp[:, 0]) < 0.02) & (scalp[:, 1] < -0.08)][:, 2].min())


def spread(uv, tris, pos, size):
    """Where on the plain face each pixel of a picture lies: (size, size, 3), and which pixels are used. `uv` and `pos` are for each triangle's corners."""
    where, used = np.zeros((size, size, 3), np.float32), np.zeros((size, size), bool)
    for t in range(tris):
        q = uv[t] * size - 0.5; lo = np.maximum(0, np.floor(q.min(0)).astype(int) - 1); hi = np.minimum(size - 1, np.ceil(q.max(0)).astype(int) + 1)
        d = (q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (q[1, 1] - q[0, 1])
        if abs(d) < 1e-9 or (hi < lo).any():
            continue
        X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        b = ((X - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (Y - q[0, 1])) / d; c = ((q[1, 0] - q[0, 0]) * (Y - q[0, 1]) - (X - q[0, 0]) * (q[1, 1] - q[0, 1])) / d
        inside = (b >= 0) & (c >= 0) & (b + c <= 1); near = (b >= -0.3) & (c >= -0.3) & (b + c <= 1.3) & ~used[Y, X]; ok = inside | near
        where[Y[ok], X[ok]] = pos[t][0] * (1 - b - c)[ok][:, None] + pos[t][1] * b[ok][:, None] + pos[t][2] * c[ok][:, None]
        used[Y[inside], X[inside]] = True
    return where, used | (np.abs(where).sum(-1) > 0)


def plain_face(basemesh, groups):
    """Every point before any shaping, and the landmarks."""
    k = basemesh.data.shape_keys.key_blocks[0].data; co = np.empty(len(k) * 3, np.float32); k.foreach_get("co", co); co = co.reshape(-1, 3).astype(float)
    return co, landmarks(co, groups)


def head_tris(basemesh, groups, plain, at):
    """The skin of the head and neck as corners: indices of loops, three to a triangle."""
    body = np.zeros(len(plain), bool); body[groups["body"]] = True; me = basemesh.data; out = []
    for p in me.polygons:
        v = list(p.vertices)
        if body[v].all() and plain[v][:, 2].min() > at["chin"][2] - 0.10 and np.abs(plain[v][:, 0]).max() < 0.16:
            l = list(p.loop_indices); out += [(l[0], l[i], l[i + 1]) for i in range(1, len(l) - 1)]
    return np.array(out)


SIZE = 1024


def finish(ns, spec, basemesh, by, keep):
    """Beard, marks and cropped hair on make_pilot.py's person, once they are built. `keep`: where the painting is stored between runs."""
    import bpy
    G = ns["gear"].Body(basemesh, by["Eyebrows"][0]); plain, at = plain_face(basemesh, G.groups); me = basemesh.data
    if not os.path.exists(keep):
        t = head_tris(basemesh, G.groups, plain, at); uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get("uv", uv); uv = uv.reshape(-1, 2); vi = np.array([l.vertex_index for l in me.loops])
        where, used = spread(uv[t], len(t), plain[vi[t]], SIZE)
        b, m = paint(where.astype(float), at); tmp = f"{keep}.{os.getpid()}.npz"
        np.savez(tmp, b=(b * used[..., None]).astype(np.float16), m=(m * used[..., None]).astype(np.float16)); os.replace(tmp, keep)
    z = np.load(keep); beards, marks = z["b"].astype(np.float32), z["m"].astype(np.float32)
    b, _ = paint(plain, at); body = np.zeros(len(plain), bool); body[G.groups["body"]] = True
    d = grow(G.co, ns["gear"].vertex_normals(G.co, G.polys), b * body[:, None], spec)
    if np.abs(d).max() > 1e-5:
        k = basemesh.shape_key_add(name="grown", from_mix=False); base = np.empty(len(plain) * 3, np.float32); me.shape_keys.key_blocks[0].data.foreach_get("co", base)
        k.data.foreach_set("co", (base + d.ravel()).astype(np.float32)); k.value = 1
    group = next(n for n in basemesh.material_slots[0].material.node_tree.nodes if n.type == "GROUP").node_tree
    tex = group.nodes["DiffuseTexture"]; val = next(n for n in group.nodes if n.type == "HUE_SAT").inputs["Value"].default_value
    im = tex.image.copy(); n = im.size[0]; px = np.empty(n * n * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(n, n, 4)
    r = n // SIZE; up = lambda a: a.repeat(r, 0).repeat(r, 1)
    srgb = im.colorspace_settings.name == "sRGB"; lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4); back = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
    c = lin(px[..., :3]) if srgb and not im.is_float else px[..., :3]
    c = colour(c * val, up(beards), up(marks), spec, BUZZ.get(spec["hair"], 0)) / val
    px[..., :3] = np.clip(back(c) if srgb and not im.is_float else c, 0, 1)
    im.pixels.foreach_set(px.ravel()); im.update(); im.pack(); tex.image = im
    for o in by.get("Hair", []):  # flatter than its picture, whose dark parts would leave fair hair black
        ns["recolour_material"](o.material_slots[0].material, spec["rgb"], gamma=0.6, max_gain=2.2, roughness=0.65)
    for o in by.get("Eyebrows", []):
        ns["recolour_material"](o.material_slots[0].material, tuple(c * 0.8 for c in spec["grown"]), gamma=1.0, max_gain=1.5, roughness=0.6)
    return G, plain, at


BUZZ = {"buzz": 0.88, "bald": 0.16}
STRIPE = (0.55, 0.03, 0.02)


def colour(rgb, beards, marks, spec, buzz):
    """Skin (linear, n x 3) with what grows on it and has happened to it. The game does the same in war/crewFine.ts."""
    b = spec["beard"]; thick = np.maximum.reduce([beards[..., i] * b[i] for i in range(3)])
    scalp = beards[..., 3] * buzz
    c = np.asarray(spec["grown"]) * 1.1
    out = rgb * (1 - 0.5 * thick[..., None])
    a = np.clip(thick * 1.15, 0, 0.96)[..., None]; out = out * (1 - a) + c * a
    a = np.clip(scalp, 0, 1)[..., None]; out = out * (1 - a) + (c * 0.8 + rgb * 0.12) * a
    f = {m: marks[..., i:i + 1] for i, m in enumerate(MARKS) if m in spec["marks"]}
    if "freckles" in f: out = out * (1 - f["freckles"] * np.array([0.38, 0.55, 0.62]))
    for m in ("slash", "jaw"):
        # Redder than fair skin, paler than dark.
        if m in f: dark = smooth(0.30, 0.16, rgb.mean(-1))[..., None]; out = out * (1 - f[m] * 0.85) + (rgb * np.array([0.95, 0.56, 0.52]) * (1 - dark) + (rgb * 1.5 + 0.08) * dark) * f[m] * 0.85
    if "stripe" in f: out = out * (1 - f["stripe"] * 0.9) + np.array(STRIPE) * f["stripe"] * 0.9
    return out


def grow(co, normals, beards, spec):
    """A thick beard stands off the face. Metres to move each point."""
    b = spec["beard"]; thick = np.maximum.reduce([beards[..., i] * np.clip((b[i] - 0.5) * 2, 0, 1) for i in range(3)])
    return normals * (thick * np.array([0.0045]))[:, None]
