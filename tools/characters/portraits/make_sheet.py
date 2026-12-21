"""Contact sheet: 2x2 for 4, 4 columns for 8/12/..., else ~square grid.
blender -b --python make_sheet.py -- out.png in1.png in2.png ..."""
import bpy, sys, math, numpy as np
a = sys.argv[sys.argv.index("--") + 1:]
out, ins = a[0], a[1:]
imgs = []
for f in ins:
    im = bpy.data.images.load(f)
    w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(px)
    imgs.append(px.reshape(h, w, 4))
S = imgs[0].shape[0]; cols = 4 if len(imgs) > 4 and len(imgs) % 4 == 0 else math.ceil(math.sqrt(len(imgs))); rows = math.ceil(len(imgs) / cols)
gap = 4
H = rows * S + (rows - 1) * gap; W = cols * S + (cols - 1) * gap
sheet = np.zeros((H, W, 4), dtype=np.float32); sheet[..., 3] = 1
for i, px in enumerate(imgs):
    r, c = i // cols, i % cols
    y0 = H - (r + 1) * S - r * gap  # blender images are bottom-up
    x0 = c * (S + gap)
    sheet[y0:y0 + S, x0:x0 + S] = px[:S, :S]
img = bpy.data.images.new("sheet", W, H, alpha=True)
img.colorspace_settings.name = bpy.data.images.load(ins[0]).colorspace_settings.name
img.pixels.foreach_set(sheet.ravel())
img.filepath_raw = out; img.file_format = "PNG"; img.save()
print("SHEET", out, W, H)
