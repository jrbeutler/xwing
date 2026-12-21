"""Convert PNGs to WebP with Blender's native encoder (one Blender process for all files).

  blender -b --python tools/characters/portraits/to_webp.py -- [--quality 82] a.png b.png ...

Writes a.webp next to a.png. Pixels are passed through unchanged (Standard view transform on an
sRGB image is the identity), so the AgX look baked into the PNG is preserved.
"""
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
quality = 82
if argv[:1] == ["--quality"]:
    quality = int(argv[1])
    argv = argv[2:]

scene = bpy.context.scene
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0.0
scene.view_settings.gamma = 1.0
s = scene.render.image_settings
s.file_format = "WEBP"
s.color_mode = "RGB"
s.quality = quality
n = 0
for path in argv:
    img = bpy.data.images.load(os.path.abspath(path))
    out = os.path.splitext(path)[0] + ".webp"
    img.save_render(os.path.abspath(out), scene=scene)
    bpy.data.images.remove(img)
    n += 1
print(f"WEBP converted {n} file(s) at quality {quality}")
