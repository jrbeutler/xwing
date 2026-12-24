# Wasp Interceptor: the Syndicate's cheap killer, in the Cutter's style. Original model: hull sculpted here in Blender,
# guns, engines and fittings from Sculta (fighter_kit.sculta, and the Cutter's kit). ~9 m, modelled 9.4 units long.
#
# A stingray in lapped gunmetal scales: one broad, rounded shell from the nose to drooping hooked wingtips, banded like the
# insect; honed mandibles at the nose; the pilot far back behind an armoured slit; two octagonal burners and a spined tail.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/wasp/kit.glb < apps/web/src/assets/kestrel/fighter_kit.sculta
#   sculta eval --strict --scene --out /tmp/wasp/k2.glb < apps/web/src/assets/cutter/cutter_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/wasp/wasp_hull.py -- /tmp/wasp/kit.glb /tmp/wasp/k2.glb /tmp/wasp/wasp.glb
#   node apps/web/scripts/gen-hull-textures.mjs wasp /tmp/wasp/wasp.glb apps/web/src/assets/wasp
#   node apps/web/scripts/bake-glb.mjs /tmp/wasp/wasp.glb apps/web/src/assets/wasp/wasp.bin --length 30 --cell 0.01
#   node apps/web/scripts/pack-models.mjs wasp
import os, sys, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "scripts"))
from ship_sculpt import *

KIT, KIT2, OUT = sys.argv[sys.argv.index("--") + 1:][:3]
rad = math.radians
panel[0] = 2.2

body = Keeled([
    (  4.4, (0, 0.10), (.20, .08), (.36, .00), (.46,-.10), (.24,-.20), (0,-.22)),
    (  3.7, (0, 0.30), (.52, .22), (.98, .05), (1.24,-.12), (.62,-.34), (0,-.38)),
    (  2.6, (0, 0.52), (.86, .38), (1.66, .10), (2.10,-.18), (1.05,-.44), (0,-.50)),
    (  1.0, (0, 0.74), (1.10, .54), (2.24, .12), (2.88,-.30), (1.40,-.50), (0,-.58)),
    ( -0.8, (0, 0.86), (1.20, .62), (2.54, .10), (3.40,-.44), (1.60,-.50), (0,-.58)),
    ( -2.2, (0, 0.80), (1.10, .58), (2.30, .06), (3.10,-.46), (1.50,-.44), (0,-.50)),
    ( -3.0, (0, 0.62), (.90, .46), (1.70, .06), (2.20,-.28), (1.20,-.34), (0,-.38))])
cab = Keeled([
    (  1.0, (0, 0.72), (.16, .71), (.28, .67), (.36, .54)),
    (  0.3, (0, 1.16), (.36, 1.08), (.60, .84), (.72, .54)),
    ( -0.6, (0, 1.34), (.40, 1.24), (.68, .94), (.82, .56)),
    ( -2.0, (0, 1.16), (.30, 1.09), (.54, .86), (.68, .50)),
    ( -3.6, (0, 0.66), (.10, .64), (.22, .56), (.30, .36))], soft=0.6)
nac = Pod([
    (  0.2, 1.70, .26, .04, .04, 1.00, .00),
    ( -0.5, 1.72, .24, .40, .32, .90, .00),
    ( -1.8, 1.72, .20, .60, .54, .84, .00),
    ( -3.4, 1.72, .16, .56, .54, .92, .00)])
tusk = Pod([
    (  5.5, .16,-.16, .02, .03, 1.00, .00),
    (  5.2, .42,-.15, .09, .10, 1.00, .00),
    (  4.7, .66,-.13, .16, .16, 1.00, .00),
    (  4.0, .84,-.12, .20, .18, 1.00, .00),
    (  3.4, .90,-.12, .10, .12, 1.00, .00)])

for s in (1, -1):
    shell(body, 'gunmetal', 16, 2, s); shell(cab, 'gunmetal', 10, 2, s, caps=False); shell(nac, 'gunmetal', 9, 1, s)

P = dict(lifts=(.04, .05, .06), scale=.045, bev=.026, gap=.02)
band = lambda u, v: TEAM if (1.0 < u < 2.7 or u < -1.0) and v < 3 else SILVER if u > 3.5 else BARE
clad(body, [
    (.06, .98, 4.2, -2.9, 1.0, 1.5, -.45), (1.03, 1.97, 4.1, -2.9, 1.0, 1.5, -.40), (2.03, 2.94, 4.0, -2.9, 1.0, 1.5, -.35),
    (3.06, 3.96, 3.9, -2.9, 1.4, 2.1, .30), (4.03, 4.95, 3.9, -2.9, 1.5, 2.2, .30)], 271, band, **P)
clad(cab, [(.05, .98, -.12, -3.4, .9, 1.4, -.2), (1.03, 1.97, .0, -3.4, .9, 1.4, .2), (2.03, 2.8, .7, -3.4, 1.0, 1.6, .15)], 273, lambda u, v: TEAM if v < 1 else BARE, lifts=(.04, .05), scale=.03, gap=.02)
clad(cab, [(.05, .98, .92, .44, .8, 1.0, 0), (1.03, 1.97, .90, .46, .8, 1.0, 0)], 274, lambda u, v: BARE, lifts=(.04,))
clad(nac, [(.04, 1.4, -.3, -3.3, .9, 1.4, -.2), (1.46, 2.8, -.3, -3.3, .9, 1.4, .2), (6.6, 7.96, -.3, -3.3, .9, 1.4, .2)], 279, lambda u, v: TEAM if -2.2 < u < -1.0 else BARE, lifts=(.04, .05), scale=.035, gap=.02)

# the pilot's slit: amber glass under a heavy brow
for s in (1, -1):
    sheet('beacon', lambda u, v: cab.at(u, v, s, .02), [.08, .26], np.linspace(0, 2.1, 9), s)
    run('gunmetal', cab, [(-.02, 0), (-.02, .5), (-.02, 1), (-.02, 1.5), (-.02, 2.15)], s, .075, .045)
    run('gunmetal', cab, [(.36, 0), (.36, .5), (.36, 1), (.36, 1.5), (.36, 2.15)], s, .05, .03)
    for v in (.3, .9, 1.5): run('gunmetal', cab, [(.0, v), (.34, v)], s, .022, .03)
    # louvres and lines between shell and burners
    for i in range(5): block('copper' if i % 2 else 'darksteel', frame(body, .55 - .22*i, 1.45, s, .09), .08, .46, .09, .9)
    for v, m, r in ((3.0, 'darksteel', .05),): run(m, body, [(3.4, v), (2.0, v), (.4, v), (-1.2, v), (-2.4, v)], s, r, .0)
    run('beacon', nac, [(-.9, 1.42), (-3.2, 1.42)], s, .022, .05)
    machinery(body, -2.9, -2.3, 1.2, 2.6, 5, 291)
    # hooked wingtips, drooping and swept back past the engines; tail blades
    blade([((-.1, 3.08, -.30), 2.9, .22, (.42, .91)), ((-1.5, 3.62, -.62), 2.1, .15, (.42, .91)), ((-3.0, 3.92, -.90), 1.2, .09, (.5, .86)), ((-4.5, 3.86, -1.02), .35, .03, (.5, .86))], s, [(0, 1, BARE), (1, 2.2, TEAM), (2.2, 3, SILVER)], n=7)
    blade([((-1.8, 1.95, .60), 1.6, .16, (.9, -.43)), ((-2.7, 2.22, 1.10), 1.0, .10, (.9, -.43)), ((-3.8, 2.42, 1.48), .35, .03, (.9, -.43))], s, [(0, 1, BARE), (1, 2, TEAM)], n=6)
    # mandibles: curved tusks closing on the nose
    shell(tusk, 'steel', 9, 1, s)
for i, (x, h) in enumerate(((-1.5, .42), (-2.4, .60), (-3.2, .52))):
    z = cab.pos(x, 0)[2]
    blade([((x+.42, 0, z-.12), 1.0, .15, (1, 0)), ((x+.05, 0, z+h*.55), .62, .10, (1, 0)), ((x-.55, 0, z+h), .18, .03, (1, 0))], 1, [(0, 1.1, BARE), (1.1, 2, SILVER)], n=5)

load_kit(KIT); load_kit(KIT2)
for s in (1, -1):
    put('burner', fixed(-3.05, 1.72*s, .16), .96)
    put('cannon', fixed(1.2, 2.10*s, -.52), .82)
    put('flak', frame(body, 2.9, 4.2, s, .06), .9)
put('ion', frame(body, 2.2, 0, 1, .08), .9); put('aerial', frame(cab, -1.0, .5, -1, .05), .55)
for s, m in ((1, 'nav_red'), (-1, 'nav_green')): bulb(m, (-4.85, 3.86*s, -1.02), .055)

save('wasp', OUT)
