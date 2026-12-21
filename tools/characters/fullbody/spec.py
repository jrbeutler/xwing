"""Seeded character spec for the full-body crew pipeline (pure Python, no bpy).

Adapted from tools/characters/portraits/make_pilot.py (which can't be imported: it runs on import).
Conventions: linear RGB colours; MakeHuman macro values.
"""
import json
import random

# hair colours: name -> (linear colour, weights by race)
HAIR_COLOURS = {
    "black":       ((0.022, 0.018, 0.015), {"african": 10, "asian": 10, "caucasian": 1.5}),
    "dark_brown":  ((0.055, 0.032, 0.018), {"african": 3, "asian": 4, "caucasian": 5}),
    "brown":       ((0.120, 0.068, 0.035), {"african": 0.3, "asian": 0.6, "caucasian": 5}),
    "light_brown": ((0.220, 0.135, 0.070), {"african": 0, "asian": 0.1, "caucasian": 3}),
    "dark_blonde": ((0.360, 0.240, 0.120), {"african": 0, "asian": 0, "caucasian": 2.5}),
    "blonde":      ((0.560, 0.420, 0.230), {"african": 0, "asian": 0, "caucasian": 1.5}),
    "auburn":      ((0.200, 0.065, 0.025), {"african": 0, "asian": 0, "caucasian": 1.2}),
}
# MakeHuman eye textures by colour name, weights by race
EYE_TEXTURES = {
    "brown": {"african": 10, "asian": 10, "caucasian": 3},
    "brownlight": {"african": 2, "asian": 3, "caucasian": 3},
    "green": {"african": 0, "asian": 0, "caucasian": 1.5},
    "blue": {"african": 0, "asian": 0, "caucasian": 2},
    "lightblue": {"african": 0, "asian": 0, "caucasian": 1},
    "grey": {"african": 0, "asian": 0, "caucasian": 1},
}
# Hair styles usable as a game shell (the MakeHuman cards are voxel-remeshed into a solid shell)
MALE_HAIR = {"short02": 4, "short04": 3, "short01": 3}
FEMALE_HAIR = {"ponytail01": 4, "bob02": 2, "braid01": 2, "short02": 1}

FACE_GROUPS = {
    "nose": (0.55, 0.30), "chin": (0.6, 0.30), "cheek": (0.6, 0.30), "eyes": (0.4, 0.25),
    "mouth": (0.45, 0.28), "eyebrows": (0.6, 0.30), "forehead": (0.5, 0.25), "head": (0.5, 0.25),
    "ears": (0.35, 0.30), "neck": (0.3, 0.2),
}
HEAD_SHAPES = ["head-oval", "head-round", "head-square", "head-rectangular", "head-diamond",
               "head-triangular", "head-invertedtriangular"]

# Default (untinted) outfit colours, linear. The suit texture is baked near-white; this becomes
# the glTF baseColorFactor of the 'suit' material, which the game may override per squadron.
SUIT_DEFAULT = {
    "pilot": {"orange": (0.50, 0.12, 0.025), "olive": (0.10, 0.11, 0.05), "slate": (0.13, 0.14, 0.15),
              "navy": (0.030, 0.042, 0.085), "white": (0.62, 0.61, 0.58)},
    "medic": {"white": (0.70, 0.70, 0.68), "pale_blue": (0.40, 0.52, 0.62)},
    "deckcrew": {"yellow": (0.62, 0.42, 0.04), "olive": (0.12, 0.13, 0.06), "orange": (0.55, 0.16, 0.03),
                 "grey": (0.16, 0.17, 0.18), "blue": (0.05, 0.10, 0.26)},
    "undersuit": {"grey": (0.30, 0.31, 0.32), "black": (0.05, 0.05, 0.055), "blue": (0.06, 0.09, 0.16)},
}


def wchoice(rng, d):
    keys = sorted(d.keys())
    w = [max(0.0, float(d[k])) for k in keys]
    return rng.choices(keys, weights=w, k=1)[0]


def race_weighted(rng, table, race, getw=lambda v: v[1]):
    weights = {k: sum(race[r] * getw(v).get(r, 0) for r in race) for k, v in table.items()}
    return wchoice(rng, weights)


def age_to_macro(years):
    if years < 25:
        return 0.1875 + (years - 11) / 14.0 * 0.3125
    return 0.5 + (years - 25) / 65.0 * 0.5


def build_spec(seed, targets_json, sex=None, outfit="pilot"):
    rng = random.Random(seed)
    spec = {"seed": seed, "outfit": outfit}
    female = rng.random() < 0.45
    if sex is not None:
        female = sex == "female"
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
    ph = {
        "gender": gender, "age": age_to_macro(years), "muscle": rng.uniform(0.5, 0.75),
        "weight": rng.uniform(0.4, 0.6), "proportions": rng.uniform(0.5, 0.9),
        "height": rng.uniform(0.35, 0.7), "cupsize": rng.uniform(0.4, 0.55), "firmness": rng.uniform(0.45, 0.65),
        "race": race,
    }
    if female:   # MakeHuman's female base is short; lift women from ~1.55 m to ~1.62 m (+hair)
        ph["height"] = min(1.0, ph["height"] + 0.07)
    spec["phenotype"] = ph
    age_label = "young" if years < 34 else "middleage"
    skin = f"{age_label}_{dominant}_{spec['sex']}"
    if dominant == "caucasian" and age_label == "young" and rng.random() < 0.5:
        skin += "2"
    spec["skin"] = skin

    with open(targets_json, "r", encoding="utf-8") as f:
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
                for side in ("left", "right"):
                    t = op.get(f"{pol}-{side}")
                    if t:
                        targets.append({"target": t, "value": round(abs(v) * rng.uniform(0.85, 1.0), 3)})
            else:
                t = op.get(f"{pol}-unsided")
                if t:
                    targets.append({"target": t, "value": round(abs(v), 3)})
    targets.append({"target": rng.choice(HEAD_SHAPES), "value": round(rng.uniform(0.15, 0.5), 3)})
    spec["targets"] = targets

    spec["eye_texture"] = race_weighted(rng, EYE_TEXTURES, race, getw=lambda v: v)
    hc = race_weighted(rng, HAIR_COLOURS, race)
    spec["hair_colour"] = hc
    spec["grey"] = max(0.0, (years - 38) / 25.0) * rng.uniform(0.3, 1.0)
    if female:
        hair_tbl = dict(FEMALE_HAIR)
        spec["hair"] = wchoice(rng, hair_tbl)
        spec["eyebrows"] = rng.choice(["eyebrow001", "eyebrow002", "eyebrow003", "eyebrow006", "eyebrow009", "eyebrow010"])
        spec["eyelashes"] = rng.choice(["eyelashes01", "eyelashes02", "eyelashes04"])
    else:
        hair_tbl = dict(MALE_HAIR)
        if dominant == "african":
            hair_tbl["short01"] = 8
        spec["hair"] = wchoice(rng, hair_tbl)
        spec["eyebrows"] = rng.choice(["eyebrow001", "eyebrow003", "eyebrow004", "eyebrow005", "eyebrow008", "eyebrow012"])
        spec["eyelashes"] = rng.choice(["eyelashes01", "eyelashes03"])
    target = race["caucasian"] * 0.42 + race["asian"] * 0.38 + race["african"] * 0.24
    spec["skin_target_lum"] = round(target * rng.uniform(0.9, 1.08), 4)
    sat = rng.uniform(1.06, 1.14) * (1.0 if dominant == "african" else 1.04)
    spec["skin_sat"], spec["skin_hue"] = round(sat, 3), round(rng.uniform(-0.008, 0.008), 4)

    # outfit choices from an independent stream (face/body stay stable when the outfit changes)
    r2 = random.Random(seed * 2654435761 % (2 ** 31) + 17)
    spec["suit_colour_name"] = r2.choice(sorted(SUIT_DEFAULT[outfit]))
    spec["suit_colour"] = SUIT_DEFAULT[outfit][spec["suit_colour_name"]]
    spec["headwear"] = r2.choice(["cap", "headset"]) if outfit == "deckcrew" else "none"
    spec["cap_colour"] = r2.choice([(0.03, 0.035, 0.06), (0.08, 0.09, 0.04), (0.35, 0.05, 0.02), (0.05, 0.05, 0.05)])
    return spec
