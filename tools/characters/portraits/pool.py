"""Write who the 64 are, as people.py has them, into apps/web/src/assets/portraits/pool.json (sex, age and colouring stay as they are there).
  python3 tools/characters/portraits/pool.py        (needs numpy)"""
import json
import os

from people import CAST, who

AT = os.path.join(os.path.dirname(os.path.abspath(__file__)), *[".."] * 3, "apps", "web", "src", "assets", "portraits", "pool.json")
pool = json.load(open(AT, encoding="utf-8"))
for s in CAST:
    w, old = who(s), pool[str(s)]
    pool[str(s)] = {**{k: old[k] for k in ("seed", "sex", "age", "ethnicity", "skin")}, "eye_colour": w["eye"], "hair_colour": w["colour"], "hair": w["hair"], "features": w["feats"], "beard": w["beard"] or None, "marks": w["marks"], "expression": old["expression"], "suit_colour": old["suit_colour"]}
json.dump(pool, open(AT, "w", encoding="utf-8"), indent=1)
