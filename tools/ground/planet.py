"""The world under the space station, seas and dry land beneath weather, as a flat map -> battlefield/station/planet.webp. Needs numpy and Pillow."""
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / "apps/web/src/assets/battlefield/station/planet.webp"
W, H = 2048, 1024
r = np.random.default_rng(12)
TURNS = r.permutation(256)
PERM = np.concatenate([TURNS, TURNS, TURNS])
VALUE = r.uniform(-1, 1, 256).astype(np.float32)


def noise(p):
    i = np.floor(p).astype(np.int32); f = (p - i).astype(np.float32); i &= 255; f = f * f * f * (f * (f * 6 - 15) + 10)
    at = lambda a, b, c: VALUE[PERM[PERM[PERM[i[..., 0] + a] + i[..., 1] + b] + i[..., 2] + c]]
    x, y, z = f[..., 0], f[..., 1], f[..., 2]
    l = lambda a, b, t: a + (b - a) * t
    return l(l(l(at(0, 0, 0), at(1, 0, 0), x), l(at(0, 1, 0), at(1, 1, 0), x), y), l(l(at(0, 0, 1), at(1, 0, 1), x), l(at(0, 1, 1), at(1, 1, 1), x), y), z)


def fbm(p, n=7, gain=0.52, ridged=False):
    s, a = 0, 1
    for k in range(n):
        v = noise(p * 2.03 ** k + k * 17.3 + 60); s = s + a * (1 - 2 * np.abs(v) if ridged else v); a *= gain
    return s * (1 - gain)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def bake():
    lon, lat = np.meshgrid(np.linspace(0, 2 * np.pi, W, False), np.linspace(np.pi / 2, -np.pi / 2, H))
    P = np.stack([np.cos(lat) * np.cos(lon), np.sin(lat), np.cos(lat) * np.sin(lon)], -1).astype(np.float32)
    land = fbm(P * 1.7 + 3) + 0.25 * fbm(P * 6 + 20, 5)
    high = fbm(P * 5 + 9, 7, 0.55, True)
    mix = lambda a, b, t: np.asarray(a, np.float32) * (1 - t[..., None]) + np.asarray(b, np.float32) * t[..., None]
    dry = step(-0.2, 0.4, fbm(P * 2.6 + 31, 5) + 0.35 * np.cos(lat * 5))
    ground = mix((0.10, 0.13, 0.07), (0.36, 0.25, 0.15), dry); ground = mix(ground, (0.20, 0.15, 0.11), step(0.15, 0.6, high) * 0.7)
    sea = mix((0.008, 0.035, 0.085), (0.02, 0.12, 0.17), step(-0.22, 0.03, land))
    c = np.where((land > 0.03)[..., None], ground, sea)
    c = mix(c, (0.75, 0.8, 0.85), step(1.12, 1.25, np.abs(lat) + 0.14 * fbm(P * 7, 5)))
    # Weather: drawn out along the winds, and wound up round a few storms.
    q = P.copy()
    for k in range(13):
        a, b = r.uniform(0, 2 * np.pi), r.choice((-1, 1)) * r.uniform(0.25, 1.0); m = np.array([np.cos(b) * np.cos(a), np.sin(b), np.cos(b) * np.sin(a)], np.float32)
        d = np.arccos(np.clip(q @ m, -1, 1)); t = np.sign(b) * 3.6 * np.exp(-(d / r.uniform(0.07, 0.2)) ** 1.3); s, o = np.sin(t)[..., None], np.cos(t)[..., None]
        q = q * o + np.cross(np.broadcast_to(m, q.shape), q) * s + m * (q @ m)[..., None] * (1 - o)
    warp = np.stack([fbm(q * 2.2 + 5, 5), 0.5 * fbm(q * 2.2 + 40, 5), fbm(q * 2.2 + 77, 5)], -1)
    v = q * np.array([1, 1.9, 1], np.float32) * 2.1 + warp * 0.85
    cloud = fbm(v + 11, 8, 0.56) + 0.16 * np.cos(lat * 6) ** 2
    wisps = fbm(v * 3.1 + 5, 6, 0.6, True)
    cover = np.clip(step(0.0, 0.42, cloud) * (0.72 + 0.4 * wisps) + 0.25 * step(0.25, 0.8, wisps) * step(-0.25, 0.1, cloud), 0, 1)
    c = mix(c, (0.86, 0.88, 0.90), cover) * (1 - 0.18 * (cover * (1 - cover) * 4))[..., None]
    Image.fromarray((np.clip(c, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save(OUT, quality=82, method=6)
    print(OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    bake()
