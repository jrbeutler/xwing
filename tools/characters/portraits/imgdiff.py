import bpy, sys, numpy as np
a=sys.argv[sys.argv.index("--")+1:]
px=[]
for f in a:
    im=bpy.data.images.load(f); p=np.empty(im.size[0]*im.size[1]*4,dtype=np.float32); im.pixels.foreach_get(p); px.append(p)
d=np.abs(px[0]-px[1]); print("DIFF max=%.4f mean=%.6f"%(d.max(), d.mean()))
