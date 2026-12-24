# Javelin Interceptor: the Coalition's fast, fragile dart, in the Lancer's style. Original model: hull sculpted here in
# Blender, guns, engine and fittings from Sculta (fighter_kit.sculta, and the Lancer's kit). ~10 m, modelled 10 units long.
#
# A thrown spear: a long needle of a nose, the pilot well forward, everything else swept hard back round one oversized
# engine. Knife-thin swept wings end in upturned blades; intakes on the shoulders; one tall raked fin.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/javelin/kit.glb < apps/web/src/assets/kestrel/fighter_kit.sculta
#   sculta eval --strict --scene --out /tmp/javelin/k2.glb < apps/web/src/assets/lancer/lancer_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/javelin/javelin_hull.py -- /tmp/javelin/kit.glb /tmp/javelin/k2.glb /tmp/javelin/javelin.glb
#   node apps/web/scripts/gen-hull-textures.mjs javelin /tmp/javelin/javelin.glb apps/web/src/assets/javelin
#   node apps/web/scripts/bake-glb.mjs /tmp/javelin/javelin.glb apps/web/src/assets/javelin/javelin.bin --length 32 --cell 0.01
#   node apps/web/scripts/pack-models.mjs javelin
import os, sys, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "scripts"))
from ship_sculpt import *

KIT, KIT2, OUT = sys.argv[sys.argv.index("--") + 1:][:3]
rad = math.radians
panel[0] = 2.2

body = Keeled([
    (  5.6, (0,-0.08), (.03,-.09), (.05,-.12), (.03,-.15), (0,-.16)),
    (  4.6, (0, 0.10), (.15, .05), (.25,-.10), (.15,-.25), (0,-.29)),
    (  3.0, (0, 0.34), (.34, .24), (.55,-.06), (.34,-.38), (0,-.46)),
    (  1.2, (0, 0.62), (.56, .48), (.90, .00), (.56,-.52), (0,-.62)),
    ( -0.8, (0, 0.82), (.72, .66), (1.12, .06), (.72,-.60), (0,-.74)),
    ( -2.4, (0, 0.88), (.76, .74), (1.08, .08), (.76,-.58), (0,-.72)),
    ( -3.3, (0, 0.80), (.66, .66), (.90, .08), (.66,-.50), (0,-.64))])
cab = Keeled([
    (  2.9, (0, 0.34), (.10, .33), (.18, .30), (.24, .18)),
    (  2.2, (0, 0.72), (.25, .66), (.40, .46), (.47, .20)),
    (  1.2, (0, 0.98), (.32, .90), (.52, .62), (.60, .30)),
    (  0.2, (0, 1.06), (.32, .99), (.54, .74), (.66, .44)),
    ( -1.4, (0, 1.02), (.22, .98), (.42, .84), (.58, .60)),
    ( -3.0, (0, 0.86), (.10, .85), (.24, .80), (.36, .68))], soft=0.85)
#            x     cy    cz    w     h    e    lean   (the shoulder intakes)
duct = Pod([
    (  1.0, 1.02, .30, .34, .30, .90, .10),
    (  0.2, 1.04, .32, .40, .36, .86, .10),
    ( -1.4, .96, .32, .36, .34, .90, .06),
    ( -3.0, .74, .28, .16, .18, 1.00, .00)])
W = [( .70,-.04,  1.90, 4.6, .24), (1.9,-.08,  .10, 3.7, .19), (3.1,-.14, -1.70, 2.7, .13), (4.2,-.20, -3.20, 1.7, .08)]
top, under = Wing(W, 4.0), Wing(W, 4.0, under=True)

for s in (1, -1):
    shell(body, 'darksteel', 16, 2, s); shell(cab, 'darksteel', 12, 2, s, caps=False); shell(duct, 'darksteel', 8, 1, s, caps=False)
    for w in (top, under): shell(w, 'gunmetal', 8, 3, s, caps=False)

P = dict(lifts=(.030, .038, .046), gap=.022, bev=.02)
clad(body, [
    (0.06, 0.98, 5.3, -3.2, 1.3, 2.1, -.25), (1.03, 1.97, 5.2, -3.2, 1.2, 1.9, .30),
    (2.03, 2.97, 5.1, -3.2, 1.4, 2.1, -.30), (3.03, 3.95, 5.0, -3.2, 1.5, 2.3, .25)], 171,
    lambda u, v: TEAM if u > 2.6 else BARE if v > 3 else SILVER if u > -1.6 else TEAM, **P)
clad(cab, [(.06, .98, .20, -2.9, 1.2, 1.8, -.2), (1.03, 1.97, .25, -2.9, 1.1, 1.7, .2), (2.03, 2.8, 2.5, -2.9, 1.2, 1.8, .15)], 173, lambda u, v: SILVER if v < 1 else TEAM, **P)
clad(duct, [(.04, 1.4, .9, -2.7, 1.0, 1.7, -.2), (1.46, 3.0, .9, -2.7, 1.1, 1.8, .2), (6.6, 7.96, .9, -2.7, 1.0, 1.7, .2)], 179, lambda u, v: TEAM if u > -.6 else SILVER, **P)
wing = lambda u, v: TEAM if v > 1 else SILVER
clad(top, [(.34, .97, 3.94, .10, 1.3, 1.9, .0), (1.03, 1.97, 3.94, .10, 1.4, 2.0, .15), (2.03, 2.94, 3.90, .12, 1.8, 2.4, .15)], 183, wing, **P)
clad(under, [(.06, .97, 3.90, .12, 1.8, 2.4, .15), (1.03, 1.97, 3.94, .10, 1.4, 2.0, .15), (2.03, 2.66, 3.94, .10, 1.3, 1.9, .0)], 189, lambda u, v: TEAM if v < 1 else BARE, **P)

for s in (1, -1):
    sheet('glass', lambda u, v: cab.at(u, v, s, .028), np.linspace(.36, 2.66, 8), np.linspace(0, 1.98, 8), s)
    for u in (.32, 1.35): run('hull_trim', cab, [(u, 0), (u, .5), (u, 1), (u, 1.5), (u, 2.02)], s, .042, .03)
    run('hull_trim', cab, [(.32, 2.0), (1.6, 2.0), (2.7, 2.0)], s, .042, .03)
    # wing roots: spars and fuel lines in the gap; louvres behind the ducts; the engine's collar
    for u, m, r in ((.8, 'darksteel', .05), (1.3, 'copper', .035), (1.9, 'darksteel', .05), (2.4, 'steel', .035), (3.0, 'darksteel', .05)):
        run(m, top, [(u, .02), (u, .18), (u, .34)], s, r, .03)
    for i in range(5): block('copper', frame(body, -1.7 - .24*i, 1.15, s, .05), .09, .34, .08, .9)
    run('conduit', body, [(2.2, 2.0), (.4, 2.0), (-.9, 2.0)], s, .024, .05)
    # wingtip blades, and a pair of strakes under the tail
    blade([((-3.05, 4.18, -.18), 1.75, .12, (.96, -.28)), ((-3.75, 4.36, .42), 1.15, .08, (.96, -.28)), ((-4.65, 4.50, .92), .45, .03, (.96, -.28))], s, [(0, 2, TEAM)], n=6)
    blade([((-1.5, .62, -.52), 1.8, .14, (.9, .43)), ((-2.5, .92, -1.00), 1.1, .09, (.9, .43)), ((-3.5, 1.12, -1.36), .4, .03, (.9, .43))], s, [(0, 1, SILVER), (1, 2, TEAM)], n=6)
blade([((-1.0, 0, .92), 2.4, .20, (1, 0)), ((-2.2, 0, 1.62), 1.7, .13, (1, 0)), ((-3.7, 0, 2.22), .8, .04, (1, 0))], 1, [(0, .8, SILVER), (.8, 2, TEAM)], n=7)

load_kit(KIT); load_kit(KIT2)
put('eng', fixed(-3.20, 0, .08), 1.42)
for s in (1, -1):
    put('intake', fixed(.98, 1.02*s, .30), .54)
    put('cannon', fixed(-.2, 2.30*s, -.26), .78)
    put('torp', fixed(-1.5, 3.25*s, -.24, (math.pi, 'X')), .66)
    put('rcs', frame(body, 3.8, 1.6, s, .04), .5)
for s, m in ((1, 'nav_red'), (-1, 'nav_green')): bulb(m, (-5.08, 4.50*s, .92), .055)
bulb('beacon', (-4.48, 0, 2.23), .055); bulb('light_white', body.at(4.2, 0, 1, .05), .045)

save('javelin', OUT)
