# Anvil Bomber: the Coalition's heavy bomber, in the Lancer's style. Original model: hull sculpted here in Blender, guns,
# engines and ordnance from Sculta (fighter_kit.sculta, and the Lancer's kit). ~16 m, modelled 15.6 units long.
#
# A tuning fork: a thick armoured block with the crew and two big engines, and two long prongs reaching forward, each tipped
# with a cannon. A stick of bombs hangs from the rail between them, torpedoes ride under the prongs, missile boxes on their
# flanks. The belly turret swivels with the turret arc.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/anvil/kit.glb < apps/web/src/assets/kestrel/fighter_kit.sculta
#   sculta eval --strict --scene --out /tmp/anvil/k2.glb < apps/web/src/assets/lancer/lancer_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/anvil/anvil_hull.py -- /tmp/anvil/kit.glb /tmp/anvil/k2.glb /tmp/anvil/anvil.glb
#   node apps/web/scripts/gen-hull-textures.mjs anvil /tmp/anvil/anvil.glb apps/web/src/assets/anvil
#   node apps/web/scripts/bake-glb.mjs /tmp/anvil/anvil.glb apps/web/src/assets/anvil/anvil.bin --length 50 --cell 0.01
#   node apps/web/scripts/pack-models.mjs anvil
import os, sys, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "scripts"))
from ship_sculpt import *

KIT, KIT2, OUT = sys.argv[sys.argv.index("--") + 1:][:3]
rad = math.radians
panel[0] = 2.2

body = Keeled([
    (  0.6, (0, 0.52), (.70, .46), (1.46, .26), (1.86,-.04), (1.40,-.50), (0,-.58)),
    ( -0.4, (0, 0.86), (.96, .76), (1.84, .44), (2.20, .00), (1.66,-.72), (0,-.84)),
    ( -2.2, (0, 1.12), (1.08, .98), (2.00, .56), (2.40, .02), (1.80,-.82), (0,-.98)),
    ( -4.4, (0, 1.14), (1.10, 1.00), (1.98, .58), (2.34, .04), (1.76,-.78), (0,-.92)),
    ( -6.2, (0, 0.92), (1.00, .82), (1.76, .50), (2.02, .04), (1.54,-.64), (0,-.74))])
cab = Keeled([
    (  0.2, (0, 0.66), (.20, .65), (.36, .60), (.46, .44)),
    ( -0.6, (0, 1.24), (.46, 1.17), (.74, .94), (.88, .60)),
    ( -1.6, (0, 1.66), (.54, 1.57), (.86, 1.20), (1.00, .74)),
    ( -3.0, (0, 1.66), (.52, 1.57), (.84, 1.22), (1.00, .80)),
    ( -5.0, (0, 1.24), (.34, 1.19), (.60, 1.02), (.76, .74))], soft=0.8)
prong = Pod([
    (  8.2, 1.86,-.04, .30, .26, .80, .00),
    (  7.4, 1.88,-.03, .48, .44, .76, .04),
    (  5.2, 1.90,-.01, .60, .56, .74, .08),
    (  2.4, 1.86, .00, .66, .62, .74, .10),
    (  0.0, 1.70, .02, .70, .66, .78, .06),
    ( -1.0, 1.60, .02, .60, .56, .90, .00)])

for s in (1, -1):
    shell(body, 'darksteel', 16, 2, s); shell(cab, 'darksteel', 12, 2, s, caps=False); shell(prong, 'darksteel', 14, 2, s)

P = dict(lifts=(.036, .046, .056), gap=.024, bev=.024)
waist = lambda u, v: 2 < v < 3 and -4.6 < u < -1.4
clad(body, [
    (.06, .98, .5, -6.1, 1.2, 1.9, -.25), (1.03, 1.97, .5, -6.1, 1.1, 1.8, .30), (2.03, 2.97, .4, -6.1, 1.2, 1.9, -.30),
    (3.03, 3.97, .4, -6.1, 1.4, 2.2, .30), (4.03, 4.95, .4, -6.1, 1.5, 2.3, .25)], 371,
    lambda u, v: BARE if v > 3 else TEAM if u < -4.6 or u > -.9 else SILVER, waist, **P)
clad(cab, [(.06, .98, -1.75, -4.8, 1.0, 1.7, -.2), (1.03, 1.97, -1.7, -4.8, 1.0, 1.6, .2), (2.03, 2.8, -.2, -4.8, 1.2, 1.8, .15)], 373, lambda u, v: TEAM if v < 1 else SILVER, **P)
inner = lambda u, v: 5 < v < 7 and .8 < u < 6.6
clad(prong, [
    (.04, 1.0, 8.0, -.8, 1.2, 2.0, -.3), (1.05, 1.98, 8.0, -.8, 1.3, 2.1, .3), (2.03, 3.0, 8.0, -.8, 1.4, 2.2, -.3),
    (3.05, 4.95, 8.0, -.8, 1.6, 2.4, .3), (5.0, 6.98, 8.0, .6, 1.5, 2.2, .2), (7.03, 7.97, 8.0, .4, 1.2, 2.0, -.2)], 379,
    lambda u, v: BARE if 3 < v < 5 else TEAM if u > 5.4 or .4 < u < 1.8 else SILVER, inner, **P)

for s in (1, -1):
    sheet('glass', lambda u, v: cab.at(u, v, s, .03), np.linspace(-1.55, -.30, 6), np.linspace(0, 2.0, 8), s)
    for u in (-1.60, -.26): run('hull_trim', cab, [(u, 0), (u, .5), (u, 1), (u, 1.5), (u, 2.04)], s, .05, .03)
    for v in (.35, 1.0, 1.55, 2.02): run('hull_trim', cab, [(-1.6, v), (-.9, v), (-.28, v)], s, .032, .04)
    # power lines along the prongs' inner faces, fuel and coolant along the waist, radiators on the block
    run('conduit', prong, [(6.4, 6.0), (3.6, 6.0), (1.0, 6.0)], s, .034, .05)
    for v, m, r in ((5.5, 'copper', .045), (6.5, 'steel', .04)): run(m, prong, [(6.5, v), (3.6, v), (.9, v)], s, r, .04)
    for u in (1.2, 2.6, 4.0, 5.4, 6.5): run('darksteel', prong, [(u, 5.0), (u, 5.6), (u, 6.4), (u, 7.0)], s, .06, .05)
    for v, m, r in ((2.2, 'copper', .05), (2.45, 'steel', .035), (2.8, 'darksteel', .06)): run(m, body, [(-1.4, v), (-3.0, v+.05), (-4.6, v)], s, r, .05)
    for i in range(7): block('copper', frame(body, -4.7 - .19*i, .62, s, .07), .08, .56, .09, .9)
    # stub fins on the stern
    blade([((-4.0, 2.15, .30), 2.2, .24, (.80, -.60)), ((-5.0, 2.62, .92), 1.5, .16, (.80, -.60)), ((-6.3, 3.00, 1.42), .7, .05, (.80, -.60))], s, [(0, .9, SILVER), (.9, 2, TEAM)], n=6)
    blade([((-4.0, 2.0, -.55), 1.9, .20, (.80, .60)), ((-4.9, 2.42, -1.02), 1.2, .12, (.80, .60)), ((-6.0, 2.72, -1.38), .5, .04, (.80, .60))], s, [(0, 1, SILVER), (1, 2, TEAM)], n=6)
machinery(body, -4.4, -1.6, 2.1, 2.9, 14, 391)
# the bomb rail, hung from the block and tied across to the prongs
pipe('darksteel', [(-.4, 0, .16), (2.5, 0, .16), (6.0, 0, .12)], .13, 8)
for x in (3.4, 5.8):
    for s in (1, -1): pipe('steel', [(x, 0, .14), (x+.05, .7*s, .13), (x+.1, 1.40*s, .06)], .075)

load_kit(KIT); load_kit(KIT2)
for i in range(4): put('bomb', fixed(1.5 + 1.25*i, 0, .08), .98)
put('turret', fixed(-1.1, 0, -.86, (math.pi, 'X')), 1.0, turret=True)
for s in (1, -1):
    put('cannon', fixed(7.7, 1.86*s, -.04), .72)
    put('eng', fixed(-6.05, 1.02*s, .06), 1.30)
    put('torp', fixed(3.9, 1.88*s, -.52, (math.pi, 'X')), 1.0)
    put('dock', frame(body, -3.0, 2.5, s, .10), .8)
    put('rcs', frame(body, -5.6, 2.4, s, .06), .8)
    for i in range(3): # a missile box on each prong's flank
        put('pod', frame(prong, 1.4 + .5*i, 1.98, s, .10), 1.6)
put('dish', frame(cab, -3.6, .3, 1, .06), 1.1); put('mast', frame(cab, -4.3, .3, -1, .05), .8)
windows(cab, -4.2, -2.0, 1.6, .07, step=.26, w=.13, h=.06, fill=.8)
for s, m in ((1, 'nav_red'), (-1, 'nav_green')): bulb(m, (-7.02, 3.01*s, 1.43), .06); bulb(m, prong.at(7.6, 2, s, .08), .055)
bulb('beacon', body.at(-5.7, 0, 1, .09), .06)

save('anvil', OUT)
