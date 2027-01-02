"""Scanned surfaces, models and sky for the detailed battlefields, from Poly Haven (all CC0) -> tools/ground/cache (not in git), and the
textures packed as WebP -> apps/web/src/assets/battlefield, in a folder for each place ("" is for what they share). Needs Pillow and numpy.
Run before the kits. `fetch.py ice jungle` does only those."""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
CACHE, OUT = HERE / "cache", HERE.parents[1] / "apps/web/src/assets/battlefield"
# For each place: surfaces that tile, scanned models, plants (whose pictures are cut out), and the sky. A name on the left is what the game calls it.
PLACES = {
    "": dict(surfaces=dict(paint="green_metal_rust", tread="metal_plate", concrete="concrete_floor_worn_001"), models=dict(barrier="concrete_road_barrier_02", generator="portable_generator", barrel="barrel_03")),
    "rocks": dict(models=dict(boulder_a="namaqualand_boulder_03", boulder_b="namaqualand_boulder_04", boulder_c="namaqualand_boulder_06")),
    "dust": dict(surfaces=dict(sand="gravelly_sand", gravel="dry_ground_rocks"), sky="belfast_sunset_puresky"),
    "ice": dict(surfaces=dict(snow="snow_02", crust="snow_01", crag="dark_rock", crack="marble_rock_02"), sky="qwantani_moonrise_puresky"),
    "jungle": dict(surfaces=dict(litter="forest_leaves_03", mud="brown_mud_leaves_01", bark="tree_bark_03", stone="worn_mossy_plasterwall", moss="concrete_moss"),
                   models=dict(mossrock="rock_moss_set_02"),
                   plants=dict(fern="fern_02", broad="anthurium_botany_01", palm="pachira_aquatica_01", sprig="tree_small_02"), sky="rainforest_trail"),
}
# What only its bumps or its colour is wanted of.
ONLY = dict(crack=("normal",), moss=("color",), crust=("normal",), crag=("color", "normal"))
GREY = ("paint_color", "concrete_color", "tread_color")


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


def pack(src, out, name, size, q):
    im = Image.open(src).convert("RGB")
    if name in GREY:  # grey, and even in brightness overall: the game gives each thing its own colour
        im = im.convert("L")
        mean = sum(im.resize((64, 64), Image.BOX).getdata()) / 4096
        im = im.point(lambda v: min(255, int(v * 188 / mean))).convert("RGB")
    im.resize((size, size), Image.LANCZOS).save(out / f"{name}.webp", quality=q, method=6)


def surface(out, key, name):
    f = files(name)
    for kind, mine, size, q in (("Diffuse", "color", 1024, 80), ("nor_gl", "normal", 1024, 84), ("arm", "arm", 512, 80)):
        if mine not in ONLY.get(key, ("color", "normal", "arm")):
            continue
        src = CACHE / f"{name}_{mine}.jpg"
        curl(f[kind]["1k"]["jpg"]["url"], src)
        pack(src, out, f"{key}_{mine}", size, q)


def gltf(key, name):
    g = files(name)["gltf"]["1k"]["gltf"]
    at = CACHE / key
    curl(g["url"], at / f"{key}.gltf")
    for path, x in g["include"].items():
        curl(x["url"], at / path)
    return at


def model(out, key, name):
    at = gltf(key, name)
    for kind, mine, size, q in (("diff", "color", 1024, 80), ("nor_gl", "normal", 1024, 84), ("arm", "arm", 512, 80), ("rough", "arm", 512, 80)):
        for p in sorted(at.glob(f"textures/*_{kind}_*")):
            if mine == "arm" and list(at.glob("textures/*_arm_*")) and kind == "rough":
                continue
            pack(p, out, f"{key}_{mine}", size, q)
            break


def plant(out, key, name):
    """A plant's leaves: their colour, cut out round the edges."""
    at, f = gltf(key, name), files(name)
    k = next(x for x in ("leaves_alpha", "Alpha") if x in f)
    src = CACHE / f"{name}_alpha.png"
    curl(f[k]["1k"]["png"]["url"], src)
    p = next(iter([*at.glob("textures/*leaves_diff_*"), *at.glob("textures/*_diff_*")]))
    im, a = Image.open(p).convert("RGB"), Image.open(src)
    a = a.point(lambda v: v / 256).convert("L") if a.mode.startswith("I") else a.convert("L")
    im.putalpha(a.resize(im.size))
    im.save(out / f"{key}_color.webp", quality=82, method=6, exact=True)
    n = next(iter([*at.glob("textures/*leaves_nor_gl_*"), *at.glob("textures/*_nor_gl_*")]))
    pack(n, out, f"{key}_normal", 512, 80)


def sky(out, name):
    """The half above the horizon, as square roots of up to 9 times white: enough for its glow; the sun itself is a light in the game."""
    import numpy as np
    src = CACHE / f"{name}.hdr"
    curl(files(name)["hdri"]["2k"]["hdr"]["url"], src)
    b = src.read_bytes()
    i = b.index(b"\n\n") + 2
    j = b.index(b"\n", i)
    dims = b[i:j].split()
    h, w, at = int(dims[1]), int(dims[3]), j + 1
    px = np.zeros((h // 2 + 8, w, 4), np.uint8)
    for y in range(len(px)):
        at += 4
        for c in range(4):
            x = 0
            while x < w:
                n = b[at]
                if n > 128:
                    px[y, x:x + n - 128, c] = b[at + 1]; x += n - 128; at += 2
                else:
                    px[y, x:x + n, c] = np.frombuffer(b, np.uint8, n, at + 1); x += n; at += n + 1
    rgb = px[..., :3] * np.exp2(px[..., 3:].astype(float) - 136)
    a = rgb[:h // 2]
    y, x = np.unravel_index(np.argmax(a.sum(2)), a.shape[:2])
    print(name, "sun at u", x / w, "v", y / h, "peak", a.max(), "median", np.median(a, (0, 1)))
    Image.fromarray((np.sqrt(np.clip(a / 9, 0, 1)) * 255 + np.random.rand(*a.shape) * 0.9).clip(0, 255).astype(np.uint8)).save(out / f"{out.name}_sky.webp", quality=98, method=6)


want = sys.argv[1:] or list(PLACES)
with ThreadPoolExecutor(4) as ex:
    jobs = []
    for at in want:
        o = OUT / at
        o.mkdir(parents=True, exist_ok=True)
        for what, do in (("surfaces", surface), ("models", model), ("plants", plant)):
            jobs += [ex.submit(do, o, *kv) for kv in PLACES[at].get(what, {}).items()]
        if "sky" in PLACES[at]:
            jobs.append(ex.submit(sky, o, PLACES[at]["sky"]))
    for j in jobs:
        j.result()
for at in want:
    print(at or "shared", "\n".join(f"{p.stat().st_size // 1024:5d} KB  {p.name}" for p in sorted((OUT / at).glob("*.*"))), sep="\n")
