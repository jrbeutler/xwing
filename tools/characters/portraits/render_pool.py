#!/usr/bin/env python3
"""Render a pool of pilot portraits for the game (seeds 1..N) and record each seed's traits.

  python3 tools/characters/portraits/render_pool.py [--count 64] [--size 192] [--hidpi]
          [--jobs 2] [--quality 82] [--out tools/characters/out/portraits] [--seeds 1 5 9]

Outputs (out/ is gitignored):
  pilot_<seed>.png       master render at --size px  (pilot_<seed>@2x.png at 2x size with --hidpi)
  pilot_<seed>.webp      WebP copy (Blender's native encoder; falls back to cwebp, then sips)
  pool.json              {"<seed>": {sex, age, ethnicity weights, helmet, suit_colour, ...}, ...}
Needs `blender` on PATH (or $BLENDER) with the MPFB extension + MakeHuman assets (see ../README.md).
"""
import argparse
import concurrent.futures as cf
import json
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BLENDER = os.environ.get("BLENDER", "blender")


def render(seed, size, out_png, traits, samples):
    cmd = [BLENDER, "-b", "--python", os.path.join(HERE, "make_pilot.py"), "--",
           "--seed", str(seed), "--size", str(size), "--out", out_png, "--samples", str(samples)]
    if traits:
        cmd += ["--traits", traits]
    t = time.time()
    r = subprocess.run(cmd, capture_output=True, text=True)
    ok = r.returncode == 0 and os.path.exists(out_png) and "PILOT DONE" in r.stdout
    if not ok:
        sys.stderr.write(f"seed {seed} FAILED\n{r.stdout[-3000:]}\n{r.stderr[-2000:]}\n")
    return seed, ok, time.time() - t


def to_webp(pngs, quality):
    """PNG -> WebP: Blender native encoder preferred, then cwebp, then macOS sips."""
    if not pngs:
        return "none"
    r = subprocess.run([BLENDER, "-b", "--python", os.path.join(HERE, "to_webp.py"), "--",
                        "--quality", str(quality)] + pngs, capture_output=True, text=True)
    if all(os.path.exists(os.path.splitext(p)[0] + ".webp") for p in pngs) and "WEBP converted" in r.stdout:
        return "blender"
    if shutil.which("cwebp"):
        for p in pngs:
            subprocess.run(["cwebp", "-quiet", "-q", str(quality), p, "-o", os.path.splitext(p)[0] + ".webp"],
                           check=True)
        return "cwebp"
    if shutil.which("sips"):
        for p in pngs:
            subprocess.run(["sips", "-s", "format", "webp", "-s", "formatOptions", str(quality), p, "--out",
                            os.path.splitext(p)[0] + ".webp"], check=True, capture_output=True)
        if all(os.path.exists(os.path.splitext(p)[0] + ".webp") for p in pngs):
            return "sips"
    return "none"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--count", type=int, default=64)
    ap.add_argument("--seeds", type=int, nargs="*", help="explicit seeds (overrides --count)")
    ap.add_argument("--size", type=int, default=192)
    ap.add_argument("--hidpi", action="store_true", help="also render @2x (2 * size)")
    ap.add_argument("--jobs", type=int, default=2, help="parallel Blender processes")
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--quality", type=int, default=82)
    ap.add_argument("--out", default=os.path.normpath(os.path.join(HERE, "..", "out", "portraits")))
    a = ap.parse_args()
    seeds = a.seeds if a.seeds else list(range(1, a.count + 1))
    os.makedirs(a.out, exist_ok=True)
    tdir = os.path.join(a.out, ".traits")
    os.makedirs(tdir, exist_ok=True)
    jobs = []
    for s in seeds:
        jobs.append((s, a.size, os.path.join(a.out, f"pilot_{s}.png"), os.path.join(tdir, f"{s}.json")))
        if a.hidpi:
            jobs.append((s, a.size * 2, os.path.join(a.out, f"pilot_{s}@2x.png"), None))
    t0 = time.time()
    failed = []
    with cf.ThreadPoolExecutor(max_workers=max(1, a.jobs)) as ex:
        futs = [ex.submit(render, *j, a.samples) for j in jobs]
        for i, f in enumerate(cf.as_completed(futs), 1):
            seed, ok, dt = f.result()
            print(f"[{i}/{len(jobs)}] seed {seed} {'ok' if ok else 'FAILED'} {dt:.1f}s", flush=True)
            if not ok:
                failed.append(seed)
    pngs = [j[2] for j in jobs if os.path.exists(j[2])]
    conv = to_webp(pngs, a.quality)
    pool_path = os.path.join(a.out, "pool.json")
    pool = {}
    if os.path.exists(pool_path):
        with open(pool_path, encoding="utf-8") as f:
            pool = json.load(f)
    for s in seeds:
        tp = os.path.join(tdir, f"{s}.json")
        if os.path.exists(tp):
            with open(tp, encoding="utf-8") as f:
                pool[str(s)] = json.load(f)
    pool = dict(sorted(pool.items(), key=lambda kv: int(kv[0])))
    with open(pool_path, "w", encoding="utf-8") as f:
        json.dump(pool, f, indent=1)
    webps = [os.path.splitext(p)[0] + ".webp" for p in pngs if os.path.exists(os.path.splitext(p)[0] + ".webp")]
    wsize = sum(os.path.getsize(p) for p in webps)
    psize = sum(os.path.getsize(p) for p in pngs)
    print(f"POOL {len(seeds)} seeds, {len(jobs) - len(failed)}/{len(jobs)} renders ok in {time.time() - t0:.0f}s; "
          f"webp via {conv}: {len(webps)} files {wsize / 1024:.0f} KiB; png {psize / 1024:.0f} KiB -> {a.out}")
    if failed:
        print("FAILED seeds:", sorted(set(failed)))
        sys.exit(1)


if __name__ == "__main__":
    main()
