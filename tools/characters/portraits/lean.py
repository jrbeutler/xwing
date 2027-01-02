"""The lean, strong faces everyone in the game has: high cheekbones over hollow cheeks, a clear jaw and chin, a brow that shades the eyes.
For the 3D crew (fullbody/fine.py) and the portraits (fullbody/portrait.py, soldier/portrait.py), so that they match."""
SHAPED = ("head-", "cheek", "l-cheek", "r-cheek", "chin", "neck")


def lean(targets, sex, extra=None, scale=1.0):
    """A person's face targets, `scale`d, with those that shape the face swapped for lean ones. `extra`: more, or others, by name."""
    man = sex == "male"
    cut = {"head-fat-decr": 0.65, "neck-double-decr": 0.7, "chin-bones-incr": 0.7 if man else 0.3, "chin-prominent-incr": 0.4 if man else 0.2, "chin-width-incr": 0.35 if man else 0,
           "chin-jaw-drop-decr": 0.25, "head-square": 0.45 if man else 0, "head-diamond": 0.15 if man else 0.4, "eyebrows-trans-forward": 0.5 if man else 0.15, "eyebrows-trans-down": 0.3 if man else 0,
           "nose-point-width-decr": 0.3, "nose-width2-decr": 0.25, "chin-cleft-incr": 0.35 if man else 0, "forehead-temple-decr": 0.25}
    for side in "lr":
        cut.update({f"{side}-cheek-bones-incr": 0.75 if man else 0.6, f"{side}-cheek-volume-decr": 0.8 if man else 0.6, f"{side}-cheek-inner-decr": 0.5, f"{side}-cheek-trans-up": 0.35, f"{side}-eye-bag-decr": 0.3})
    cut.update(extra or {})
    return [{**t, "value": round(t["value"] * scale, 3)} for t in targets if not t["target"].startswith(SHAPED)] + [{"target": k, "value": v} for k, v in cut.items() if v]
