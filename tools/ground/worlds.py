"""The worlds seen from space: the lie of the land (sea floor to peaks, 128 is the shore of a temperate world) and the weather over it, as two grey
maps that `planet.ts` colours for each world -> assets/space/{land,cloud}.webp. Needs numpy and Pillow."""
import os
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image
from planet import fbm, step

OUT = Path(__file__).resolve().parents[2] / "apps/web/src/assets/space"
W, H, BANDS = 4096, 2048, 64
r = np.random.default_rng(4)
STORMS = [(r.uniform(0, 2 * np.pi), r.choice((-1, 1)) * r.uniform(0.2, 1.05), r.uniform(0.05, 0.2), r.uniform(2.4, 5)) for _ in range(22)]


def sphere(band):
    lon = np.linspace(0, 2 * np.pi, W, False); lat = (np.linspace(np.pi / 2, -np.pi / 2, H))[band * H // BANDS:(band + 1) * H // BANDS]
    lon, lat = np.meshgrid(lon, lat)
    return np.stack([np.cos(lat) * np.cos(lon), np.sin(lat), np.cos(lat) * np.sin(lon)], -1).astype(np.float32), lat


def land(band):
    P, _ = sphere(band)
    bend = np.stack([fbm(P * 2.4 + k, 6) for k in (4, 41, 78)], -1)
    Q = P + bend * 0.34
    rise = fbm(Q * 1.55 + 13, 9, 0.53) * 1.15 + 0.1 * fbm(P * 11 + 3, 6)
    ridge = fbm(Q * 4.2 + 29, 9, 0.56, True)
    # Mountains stand along some coasts and not others, and the deep has ridges of its own.
    belt = step(-0.05, 0.4, fbm(P * 1.9 + 55, 4)) * step(-0.02, 0.16, rise)
    h = rise + belt * np.clip(ridge + 0.12, 0, 1) * 0.55 + 0.05 * ridge
    return (np.clip(0.5 + 0.62 * h, 0, 1) * 255).astype(np.uint8)


def cloud(band):
    P, lat = sphere(band)
    q = P.copy()
    for a, b, wide, turns in STORMS:
        m = np.array([np.cos(b) * np.cos(a), np.sin(b), np.cos(b) * np.sin(a)], np.float32)
        d = np.arccos(np.clip(q @ m, -1, 1)); t = np.sign(b) * turns * np.exp(-(d / wide) ** 1.25); s, o = np.sin(t)[..., None], np.cos(t)[..., None]
        q = q * o + np.cross(np.broadcast_to(m, q.shape), q) * s + m * (q @ m)[..., None] * (1 - o)
    warp = np.stack([fbm(q * 2.2 + 5, 7), 0.5 * fbm(q * 2.2 + 40, 7), fbm(q * 2.2 + 77, 7)], -1)
    v = q * np.array([1, 1.9, 1], np.float32) * 2.1 + warp * 0.9
    mass = fbm(v + 11, 10, 0.57) + 0.13 * np.cos(lat * 6) ** 2
    wisps = fbm(v * 3.1 + 5, 8, 0.6, True)
    # Fields of small cloud, broken into cells.
    cells = np.clip(fbm(v * 9 + 31, 6, 0.6), 0, 1) * step(0.0, 0.3, fbm(P * 2.7 + 90, 4)) * step(-0.35, 0.0, mass)
    c = step(-0.02, 0.5, mass) * (0.62 + 0.5 * wisps) + 0.28 * step(0.2, 0.8, wisps) * step(-0.28, 0.1, mass) + cells * 0.9
    return (np.clip(c, 0, 1) * 255).astype(np.uint8)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with Pool(max(1, min(6, (os.cpu_count() or 2) - 1))) as pool:
        for f, q in ((land, 78), (cloud, 74)):
            Image.fromarray(np.concatenate(pool.map(f, range(BANDS), 1))).save(OUT / f"{f.__name__}.webp", quality=q, method=5)
            print(f.__name__, (OUT / f"{f.__name__}.webp").stat().st_size // 1024, "KB")
