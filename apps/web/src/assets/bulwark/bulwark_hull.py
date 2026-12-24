# Bulwark Gunship, in the Cutter's style: the Syndicate's flying fortress. Original model: hull sculpted here in Blender,
# guns, engines and launchers from Sculta (fighter_kit.sculta, and the Cutter's kit). ~38 m, modelled 24.4 units long.
#
# A rhinoceros: a deep, humped body in thick lapped scales behind a honed silver ram, the bridge a slit under a heavy brow;
# two armoured gun sponsons slung low on stub wings, each a hooked prow round a short cannon with a big burner behind;
# missile racks on the shoulders, and a carronade covering the stern.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/bulwark/kit.glb < apps/web/src/assets/kestrel/fighter_kit.sculta
#   sculta eval --strict --scene --out /tmp/bulwark/k2.glb < apps/web/src/assets/cutter/cutter_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/bulwark/bulwark_hull.py -- /tmp/bulwark/kit.glb /tmp/bulwark/k2.glb /tmp/bulwark/bulwark.glb
#   node apps/web/scripts/gen-hull-textures.mjs bulwark /tmp/bulwark/bulwark.glb apps/web/src/assets/bulwark
#   node apps/web/scripts/bake-glb.mjs /tmp/bulwark/bulwark.glb apps/web/src/assets/bulwark/bulwark.bin --length 78 --cell 0.01
#   node apps/web/scripts/pack-models.mjs bulwark
import os, sys, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "scripts"))
from ship_sculpt import *

KIT, KIT2, OUT = sys.argv[sys.argv.index("--") + 1:][:3]
rad = math.radians
panel[0] = 2.0

body = Keeled([
    ( 12.2, (0,-0.34), (.05,-.36), (.09,-.44), (.10,-.54), (.06,-.66), (0,-.70)),
    ( 11.0, (0, 0.10), (.32, .02), (.54,-.20), (.60,-.46), (.36,-.86), (0,-.94)),
    (  8.8, (0, 0.70), (.72, .58), (1.24, .20), (1.44,-.24), (.92,-1.02), (0,-1.16)),
    (  5.8, (0, 1.36), (1.08, 1.18), (1.80, .62), (2.08,-.08), (1.40,-1.20), (0,-1.40)),
    (  2.4, (0, 1.80), (1.26, 1.56), (2.06, .84), (2.38, .00), (1.64,-1.26), (0,-1.50)),
    ( -1.6, (0, 1.86), (1.26, 1.60), (2.04, .88), (2.34, .04), (1.64,-1.18), (0,-1.42)),
    ( -5.6, (0, 1.56), (1.08, 1.34), (1.72, .76), (1.96, .06), (1.40,-.94), (0,-1.16)),
    ( -8.8, (0, 1.12), (.80, .96), (1.24, .56), (1.40, .06), (1.02,-.66), (0,-.84))])
bridge = Keeled([
    (  5.4, (0, 1.40), (.26, 1.38), (.44, 1.30), (.54, 1.06)),
    (  4.4, (0, 2.12), (.66, 2.04), (1.00, 1.76), (1.16, 1.14)),
    (  2.8, (0, 2.62), (.78, 2.50), (1.20, 2.06), (1.38, 1.24)),
    (  0.4, (0, 2.68), (.74, 2.56), (1.16, 2.12), (1.36, 1.28)),
    ( -2.6, (0, 2.26), (.52, 2.17), (.88, 1.84), (1.10, 1.24)),
    ( -5.4, (0, 1.62), (.22, 1.58), (.42, 1.46), (.56, 1.14))], soft=0.6)
spon = Pod([
    (  8.2, 3.86,-.98, .05, .07, 1.00, .00),
    (  7.2, 4.10,-.96, .34, .38, 1.00, .04),
    (  5.2, 4.34,-.92, .70, .74, .84, .08),
    (  2.0, 4.44,-.88, .92, .96, .74, .10),
    ( -2.0, 4.44,-.86, .96, 1.00, .74, .10),
    ( -5.6, 4.40,-.86, .88, .92, .82, .04),
    ( -8.0, 4.36,-.86, .72, .74, 1.00, .00)])

for s in (1, -1):
    shell(body, 'gunmetal', 22, 2, s); shell(bridge, 'gunmetal', 13, 2, s, caps=False); shell(spon, 'gunmetal', 18, 2, s)

P = dict(lifts=(.05, .062, .076), scale=.06, bev=.032, gap=.024)
ribs = lambda u, v: 1.9 < v < 3.1 and (-7.4 < u < -3.4 or 1.4 < u < 4.2)
def paint(u, v):
    if u > 9.0: return SILVER                      # the ram
    return TEAM if v < 3 and (6.0 < u < 7.8 or -5.4 < u < -3.0) else BARE
clad(body, [
    (.05, .98, 11.8, -8.7, 1.5, 2.4, -.55), (1.03, 1.97, 11.6, -8.7, 1.4, 2.2, -.45), (2.03, 2.97, 11.5, -8.7, 1.4, 2.2, .40),
    (3.03, 3.97, 11.4, -8.7, 1.6, 2.6, .45), (4.03, 4.95, 11.3, -8.7, 1.8, 2.8, .30)], 571, paint, ribs, **P)
clad(bridge, [(.05, .98, 2.5, -5.1, 1.2, 1.9, -.2), (1.03, 1.97, 2.6, -5.1, 1.1, 1.8, .2), (2.03, 2.75, 4.7, -5.1, 1.3, 2.0, .15)], 573, lambda u, v: TEAM if v < 2 and u > -1.4 else BARE, lifts=(.045, .055), scale=.04, gap=.024)
clad(bridge, [(.05, .98, 5.2, 3.6, 1.2, 1.6, 0), (1.03, 1.97, 5.1, 3.6, 1.2, 1.6, 0)], 574, lambda u, v: BARE, lifts=(.045,), gap=.024)
well = lambda u, v: 1.4 < v < 2.6 and -2.4 < u < 2.0
clad(spon, [
    (.03, .85, 7.6, -7.9, 1.4, 2.2, -.4), (.90, 1.55, 7.6, -7.9, 1.3, 2.1, .35), (1.60, 2.5, 7.6, -7.9, 1.3, 2.1, -.25),
    (2.55, 3.5, 7.6, -7.9, 1.4, 2.2, .3), (3.55, 5.2, 7.5, -7.9, 1.6, 2.4, -.3), (5.25, 6.6, 7.5, -7.9, 1.6, 2.4, .25), (6.65, 7.97, 7.5, -7.9, 1.4, 2.2, .25)], 579,
    lambda u, v: SILVER if u > 6.0 else TEAM if (2.4 < u < 6.0 or u < -5.4) and not 3 < v < 6 else BARE, well, **P)

for s in (1, -1):
    sheet('beacon', lambda u, v: bridge.at(u, v, s, .025), [2.86, 3.14], np.linspace(0, 2.1, 10), s)
    run('gunmetal', bridge, [(2.70, 0), (2.70, .5), (2.70, 1), (2.70, 1.5), (2.70, 2.15)], s, .13, .07)
    run('gunmetal', bridge, [(3.32, 0), (3.32, .5), (3.32, 1), (3.32, 1.5), (3.32, 2.15)], s, .09, .04)
    for v in (.3, .8, 1.3, 1.8): run('gunmetal', bridge, [(2.74, v), (3.3, v)], s, .034, .04)
    # ribs and pipework in the open flanks; louvres on the haunches
    for a, b in ((-7.3, -3.5), (1.5, 4.1)):
        for u in np.linspace(a, b, 5 if a < 0 else 4): run('darksteel', body, [(u, 1.7), (u, 2.2), (u, 2.7), (u, 3.2)], s, .095, .12)
        for v, m, r in ((2.15, 'copper', .06), (2.45, 'steel', .045), (2.85, 'darksteel', .08)): run(m, body, [(a, v), ((a+b)/2, v+.05), (b, v)], s, r, .06)
        run('beacon', body, [(a, 2.62), (b, 2.62)], s, .032, .08)
    for i in range(8): block('copper' if i % 2 else 'darksteel', frame(body, -.4 - .30*i, 1.45, s, .12), .11, .80, .12, .9)
    for u in (-2.4, 2.0): run('darksteel', spon, [(u, 1.4), (u, 2.0), (u, 2.6)], s, .09, .08)
    run('copper', spon, [(-2.3, 1.55), (1.9, 1.55)], s, .045, .05); run('steel', spon, [(-2.3, 2.45), (1.9, 2.45)], s, .05, .05)
    # stub wings down to the sponsons, the after pair broad; hydraulic struts ahead
    blade([((-.8, 1.9, .20), 5.0, .62, (.34, .94)), ((-1.2, 2.9,-.22), 4.2, .46, (.34, .94)), ((-1.4, 3.8,-.62), 4.6, .56, (.34, .94))], s, [(0, .7, BARE), (.7, 1.3, TEAM), (1.3, 2, BARE)], n=8)
    blade([((4.6, 1.8,-.10), 1.9, .36, (.34, .94)), ((4.4, 2.8,-.46), 1.5, .26, (.34, .94)), ((4.2, 3.8,-.80), 1.8, .32, (.34, .94))], s, [(0, 2, BARE)], n=6)
    a, b = np.array([1.9, 2.1*s, -.5]), np.array([2.6, 3.7*s, -1.0]); m = a + (b-a)*.55
    pipe('darksteel', [a, m], .15, 8); pipe('steel', [m, b], .09, 8)
    blade([((-4.4, 4.62, -.10), 2.8, .28, (.92, -.38)), ((-5.7, 5.02, .90), 1.9, .18, (.92, -.38)), ((-7.4, 5.40, 1.64), .8, .06, (.92, -.38))], s, [(0, 1, BARE), (1, 2, TEAM)], n=6)
machinery(body, -7.2, -3.6, 2.0, 3.0, 14, 591); machinery(body, 1.5, 4.0, 2.0, 3.0, 10, 592); machinery(spon, -2.2, 1.8, 1.55, 2.45, 12, 593)
for i, (x, h) in enumerate(((-3.6, .62), (-5.0, .92), (-6.4, 1.06), (-7.7, .84))):
    z = max(body.pos(x, 0)[2], bridge.pos(x, 0)[2] if x > -5.3 else 0)
    blade([((x+.65, 0, z-.18), 1.5, .22, (1, 0)), ((x+.12, 0, z+h*.55), .95, .15, (1, 0)), ((x-.85, 0, z+h), .24, .05, (1, 0))], 1, [(0, 1.1, BARE), (1.1, 2, TEAM if i % 2 else SILVER)], n=6)
# the troop ramp closing the stern: a ribbed door in a lit frame
door = [(-8.86, -.72, -.48), (-8.86, .72, -.48), (-8.86, .60, .62), (-8.86, -.60, .62)]
pipe('beacon', door + door[:1], .045, 6)
for i in range(6): block('steel' if i % 2 else 'darksteel', fixed(-8.82, 0, -.36 + .17*i, (-math.pi/2, 'Y')), .10, 1.30 - .04*i, .10, .95)
windows(body, -2.6, 1.0, 2.4, .13, step=.42, w=.18, h=.07, fill=.7, mats=('beacon', 'light_white'))
windows(bridge, -3.6, 1.8, 1.6, .08, step=.42, w=.18, h=.07, fill=.7, mats=('beacon', 'light_white'))

load_kit(KIT); load_kit(KIT2)
put('maw', fixed(8.6, 0, -1.18), .82)
put('car', fixed(-7.3, 0, 1.36, (math.pi, 'Z')), 1.45)
put('drum', frame(bridge, -.6, .5, -1, .08), 1.2); put('aerial', frame(bridge, -1.2, .7, 1, .05), 1.0)
for s in (1, -1):
    put('burner', fixed(-7.85, 4.36*s, -.86), 1.35)
    put('maw', fixed(5.7, 3.74*s, -1.0, (rad(-2*s), 'Z')), .92)
    put('car', frame(spon, .9, .4, s, .10, rad(10)), 1.25)
    put('rack', frame(body, 5.0, 1.0, s, .32), 1.35)
    put('ion', frame(spon, .4, 2.0, s, .05, rad(6)), 1.6); put('flak', frame(spon, -1.5, 2.0, s, .05, rad(150)), 1.5); put('flak', frame(body, 7.2, 4.2, s, .1), 1.4)
for s, m in ((1, 'nav_red'), (-1, 'nav_green')): bulb(m, (-8.24, 5.41*s, 1.65), .07); bulb(m, spon.at(7.0, 2, s, .1), .07)
bulb('beacon', (-8.9, 0, 1.96), .07)

save('bulwark', OUT)
