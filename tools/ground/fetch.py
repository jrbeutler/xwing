"""Scanned surfaces, models and sky for the detailed battlefields, from Poly Haven (all CC0) -> tools/ground/cache (not in git), and the
textures packed as WebP -> apps/web/src/assets/battlefield. Needs Pillow. Run before kit.py."""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
CACHE, OUT = HERE / "cache", HERE.parents[1] / "apps/web/src/assets/battlefield"
SURFACES = dict(sand="gravelly_sand", gravel="dry_ground_rocks", paint="green_metal_rust", tread="metal_plate", concrete="concrete_floor_worn_001")
MODELS = dict(boulder_a="namaqualand_boulder_03", boulder_b="namaqualand_boulder_04", boulder_c="namaqualand_boulder_06", barrier="concrete_road_barrier_02", generator="portable_generator", barrel="barrel_03")
SKY = "belfast_sunset_puresky"


def curl(url, to=None):
    if to and to.exists():
        return
    if to:
        to.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["curl", "-sfL", "--retry", "3", "-A", "asset-fetch/1.0", url, *(["-o", str(to)] if to else [])], capture_output=True)
    if r.returncode:
        sys.exit(f"failed: {url}")
    return r.stdout


def files(name):
    at = CACHE / f"{name}.json"
    curl(f"https://api.polyhaven.com/files/{name}", at)
    return json.loads(at.read_text())


def pack(src, name, size, q):
    im = Image.open(src).convert("RGB")
    if name in ("paint_color", "concrete_color", "tread_color"):  # grey, and even in brightness overall: the game gives each thing its own colour
        im = im.convert("L")
        mean = sum(im.resize((64, 64), Image.BOX).getdata()) / 4096
        im = im.point(lambda v: min(255, int(v * 188 / mean))).convert("RGB")
    im.resize((size, size), Image.LANCZOS).save(OUT / f"{name}.webp", quality=q, method=6)


def surface(key, name):
    f = files(name)
    for kind, mine, size, q in (("Diffuse", "color", 1024, 80), ("nor_gl", "normal", 1024, 84), ("arm", "arm", 512, 80)):
        src = CACHE / f"{name}_{mine}.jpg"
        curl(f[kind]["1k"]["jpg"]["url"], src)
        pack(src, f"{key}_{mine}", size, q)


def model(key, name):
    g = files(name)["gltf"]["1k"]["gltf"]
    at = CACHE / key
    curl(g["url"], at / f"{key}.gltf")
    for path, x in g["include"].items():
        curl(x["url"], at / path)
    for kind, mine, size, q in (("diff", "color", 1024, 80), ("nor_gl", "normal", 1024, 84), ("arm", "arm", 512, 80), ("rough", "arm", 512, 80)):
        for p in sorted(at.glob(f"textures/*_{kind}_*")):
            if mine == "arm" and (OUT / f"{key}_arm.webp").exists() and kind == "rough":
                continue
            pack(p, f"{key}_{mine}", size, q)
            break


OUT.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(6) as ex:
    list(ex.map(lambda a: a[0](*a[1]), [(surface, kv) for kv in SURFACES.items()] + [(model, kv) for kv in MODELS.items()]))


def sky():
    """The half above the horizon, as square roots of up to 9 times white: enough for its glow; the sun itself is a light in the game."""
    import numpy as np
    curl(files(SKY)["hdri"]["2k"]["hdr"]["url"], CACHE / "sky.hdr")
    b = (CACHE / "sky.hdr").read_bytes()
    i = b.index(b"\n\n") + 2
    j = b.index(b"\n", i)
    dims = b[i:j].split()
    h, w, at = int(dims[1]), int(dims[3]), j + 1
    out = np.zeros((h // 2 + 8, w, 4), np.uint8)
    for y in range(len(out)):
        at += 4
        for c in range(4):
            x = 0
            while x < w:
                n = b[at]
                if n > 128:
                    out[y, x:x + n - 128, c] = b[at + 1]; x += n - 128; at += 2
                else:
                    out[y, x:x + n, c] = np.frombuffer(b, np.uint8, n, at + 1); x += n; at += n + 1
    rgb = out[..., :3] * np.exp2(out[..., 3:].astype(float) - 136)
    a = rgb[:h // 2]
    y, x = np.unravel_index(np.argmax(a.sum(2)), a.shape[:2])
    print("sun at u", x / w, "v", y / h, "peak", a.max(), "median", np.median(a, (0, 1)))
    Image.fromarray((np.sqrt(np.clip(a / 9, 0, 1)) * 255 + np.random.rand(*a.shape) * 0.9).clip(0, 255).astype(np.uint8)).save(OUT / "sky.webp", quality=98, method=6)


sky()
print("\n".join(f"{p.stat().st_size // 1024:5d} KB  {p.name}" for p in sorted(OUT.iterdir())))
for k in MODELS:
    print(k, [p.name for p in (CACHE / k / "textures").iterdir()])
