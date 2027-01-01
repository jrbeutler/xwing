"""The soldiers' scanned surfaces, from Poly Haven (all CC0) -> apps/web/src/assets/soldier/fine/{linen,webbing,hide,coat}.webp. Each is one
picture: how the surface leans in red and green, and how bright it is in blue (the game gives it its colour). Needs Pillow."""
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
CACHE, OUT = HERE / "cache", HERE.parents[2] / "apps/web/src/assets/soldier/fine"
WANT = dict(linen="rough_linen", webbing="waffle_pique_cotton", hide="brown_leather", coat="green_metal_rust")


def curl(url, to):
    if not to.exists() and subprocess.run(["curl", "-sfL", "--retry", "3", "-A", "asset-fetch/1.0", url, "-o", str(to)]).returncode:
        sys.exit(f"failed: {url}")


CACHE.mkdir(exist_ok=True); OUT.mkdir(parents=True, exist_ok=True)
for mine, name in WANT.items():
    curl(f"https://api.polyhaven.com/files/{name}", CACHE / f"{name}.json")
    f = json.loads((CACHE / f"{name}.json").read_text())
    for kind in ("Diffuse", "nor_gl"):
        curl(f[kind]["1k"]["jpg"]["url"], CACHE / f"{name}_{kind}.jpg")
    lean = Image.open(CACHE / f"{name}_nor_gl.jpg").convert("RGB").resize((512, 512), Image.LANCZOS)
    grey = Image.open(CACHE / f"{name}_Diffuse.jpg").convert("L").resize((512, 512), Image.LANCZOS)
    mean = sum(grey.resize((64, 64), Image.BOX).getdata()) / 4096
    grey = grey.point(lambda v: min(255, int(v * 128 / mean)))
    Image.merge("RGB", (*lean.split()[:2], grey)).save(OUT / f"{mine}.webp", quality=90, method=6)
    print(mine, (OUT / f"{mine}.webp").stat().st_size // 1024, "KB")
