#!/usr/bin/env python3
"""Render every named soldier's portrait -> apps/web/src/assets/soldiers/<first>_<last>_<class>.webp. About 2 min.

  python3 tools/characters/soldier/portraits.py [--jobs 3] [--only mara_quill]

Names are the game's (SQUAD in packages/ground, EXTRA in apps/web/src/war/soldiers.ts); WOMEN in packages/ground says who is a
woman. The first five only ever have their own role; the others can be hired for any."""
import argparse
import concurrent.futures as cf
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "..", "apps", "web", "src", "assets", "soldiers"))
ALL = "assault,heavy,sharpshooter,medic,comms"
CAST = {  # name: (sex, face, classes)
    "mara_quill": ("female", 102, "assault"), "bran_okoro": ("male", 128, "heavy"), "isk_tavian": ("female", 108, "sharpshooter"),
    "wen_sollis": ("female", 131, "medic"), "dael_orin": ("male", 106, "comms"),
    "juno_hale": ("female", 107, ALL), "tarn_oake": ("male", 103, ALL), "rhea_sandoval": ("female", 139, ALL), "corin_vey": ("male", 112, ALL),
    "noor_adeyemi": ("female", 123, ALL), "bram_kessler": ("male", 120, ALL), "ilse_varga": ("female", 160, ALL), "dov_marek": ("male", 119, ALL),
    "suri_lang": ("female", 162, ALL), "pell_arden": ("male", 125, ALL),
}


def one(name):
    sex, seed, classes = CAST[name]
    r = subprocess.run([os.environ.get("BLENDER", "blender"), "-b", "--python-exit-code", "3", "--python", os.path.join(HERE, "portrait.py"), "--",
                        "--name", name, "--sex", sex, "--seed", str(seed), "--classes", classes, "--dir", OUT], capture_output=True, text=True)
    ok = r.returncode == 0 and "PORTRAITS DONE" in r.stdout
    print(name, "ok" if ok else "FAILED\n" + r.stdout[-1500:] + r.stderr[-1500:], flush=True)
    return ok


ap = argparse.ArgumentParser()
ap.add_argument("--jobs", type=int, default=3)
ap.add_argument("--only", nargs="*")
ap.add_argument("--dir", default=OUT)
a = ap.parse_args()
OUT = a.dir
with cf.ThreadPoolExecutor(a.jobs) as ex:
    sys.exit(0 if all(list(ex.map(one, a.only or CAST))) else 1)
