# Cutter Raider: the Syndicate's fast brawler. Original model: hull sculpted here in Blender, guns, engines and launchers
# built in Sculta (cutter_kit.sculta). ~140 m long, modelled 20 units long (1 unit is about 7 m).
#
# Built like a stag beetle, and the Lancer's opposite: wide at the bow, narrow at the stern, dark and thick-skinned. Two
# hooked claws with cutting teeth curve round a maw of three short-range cannon; a humped, scaled back tapers to one huge
# engine between two small ones; the armoured bridge sits off-centre, a sensor drum balancing it. The armour laps like
# scales, bare gunmetal with blocks of team colour. Its lights are amber, and few.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/cutter/kit.glb < apps/web/src/assets/cutter/cutter_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/cutter/cutter_hull.py -- /tmp/cutter/kit.glb /tmp/cutter/cutter.glb
#   node apps/web/scripts/gen-hull-textures.mjs cutter /tmp/cutter/cutter.glb apps/web/src/assets/cutter [--preview /tmp/cutter/preview.glb]
#   node apps/web/scripts/bake-glb.mjs /tmp/cutter/cutter.glb apps/web/src/assets/cutter/cutter.bin --length 137 --cell 0.01
#   node apps/web/scripts/pack-models.mjs cutter
import os, sys, math, random
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'scripts'))
from ship_sculpt import *

KIT, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
rad = math.radians

class Offset(Keeled):
    """A keeled hull standing off the centre line (the bridge)."""
    dy = 0.0
    def at(self, u, v, side=1, lift=0.0): return super().at(u, v, side, lift) + np.array([0, self.dy, 0])

# ───────────────────────── the ship's lines (half sections, crest to keel)
body = Keeled([
    (  5.6, (0, 0.62), (.66, .56), (1.22, .34), (1.46,-.06), (1.00,-.50), (0,-.60)),
    (  4.6, (0, 0.98), (.90, .86), (1.62, .50), (1.92,-.06), (1.36,-.80), (0,-.96)),
    (  2.6, (0, 1.46), (1.14, 1.26), (2.02, .74), (2.40,-.02), (1.74,-1.04), (0,-1.28)),
    (  0.2, (0, 1.78), (1.24, 1.52), (2.14, .88), (2.56, .02), (1.86,-1.06), (0,-1.38)),
    ( -2.4, (0, 1.74), (1.16, 1.48), (1.94, .84), (2.28, .04), (1.66,-.98), (0,-1.32)),
    ( -5.0, (0, 1.46), (.98, 1.26), (1.56, .74), (1.78, .06), (1.34,-.84), (0,-1.12)),
    ( -7.0, (0, 1.22), (.86, 1.04), (1.26, .62), (1.38, .08), (1.08,-.70), (0,-.94)),
    ( -8.1, (0, 1.10), (.76, .90), (1.08, .54), (1.16, .08), (.92,-.62), (0,-.84))])
bridge = Offset([
    ( 1.9, (0, 1.36), (.16, 1.35), (.26, 1.30), (.32, 1.10)),
    ( 1.2, (0, 1.90), (.44, 1.86), (.66, 1.70), (.76, 1.10)),
    ( 0.4, (0, 2.28), (.52, 2.20), (.80, 1.90), (.92, 1.10)),
    (-0.8, (0, 2.34), (.50, 2.25), (.80, 1.92), (.96, 1.10)),
    (-2.4, (0, 2.06), (.38, 1.99), (.66, 1.74), (.84, 1.05)),
    (-4.2, (0, 1.42), (.18, 1.39), (.36, 1.28), (.48, .95))], soft=0.6)
bridge.dy = 0.62
#            x     cy    cz    w     h    e    lean   (the claws: out from the shoulders, then hooked in round the maw)
claw = Pod([
    ( 10.0, 1.34,-.34, .03, .04, 1.00, .00),
    (  9.4, 1.72,-.28, .24, .20, 1.00, .06),
    (  8.2, 2.34,-.18, .50, .40, .90, .14),
    (  6.4, 2.94,-.08, .74, .58, .78, .18),
    (  4.0, 3.30, .00, .92, .72, .74, .18),
    (  1.6, 3.26, .02, .98, .76, .74, .16),
    ( -0.8, 2.86, .02, .92, .70, .78, .12),
    ( -2.8, 2.32, .02, .74, .56, .86, .06),
    ( -4.4, 1.80, .02, .42, .36, 1.00, .00)])
outrig = Pod([
    ( -3.4, 2.40,-.42, .04, .05, 1.00, .00),
    ( -4.4, 2.46,-.42, .30, .32, .95, .04),
    ( -5.8, 2.48,-.42, .46, .50, .85, .06),
    ( -7.2, 2.46,-.42, .48, .52, .90, .02),
    ( -8.1, 2.44,-.42, .43, .45, 1.00, .00)])

# ───────────────────────── pressure hull
for s in (1, -1):
    shell(body, 'gunmetal', 22, 2, s); shell(claw, 'gunmetal', 22, 2, s); shell(outrig, 'gunmetal', 10, 1, s); shell(bridge, 'gunmetal', 11, 2, s)

# ───────────────────────── armour: thick scales, each lapping over the one behind; few and big
thick = dict(lifts=(.05, .06, .075), scale=.055, bev=.03)
def body_paint(u, v):
    if v < 2 and -4.6 < u < -2.3: return TEAM     # one broad band across the back
    return BARE
ribs = lambda u, v: 2 < v < 3 and u < -3.2         # the waist: armour left off
clad(body, [
    (0.05, 0.985, 5.45, -8.0, 1.2, 2.0, -.55),
    (1.015, 1.98, 5.40, -8.0, 1.1, 1.8, -.40),
    (2.02, 2.98, 5.35, -8.0, 1.1, 1.7,  .35),
    (3.02, 3.98, 5.30, -8.0, 1.2, 2.0,  .40),
    (4.02, 4.95, 5.20, -8.0, 1.4, 2.3,  .30)], 41, body_paint, ribs, **thick)
clad(bridge, [(0.04, 0.98, .12, -4.0, .9, 1.5, -.15), (1.02, 1.98, .30, -4.0, .8, 1.3, .15), (2.02, 2.70, 1.7, -4.0, .9, 1.4, .1)], 43, lambda u, v: BARE, lifts=(.04, .05), scale=.03)
clad(bridge, [(0.04, 0.98, 1.75, .92, .8, 1.0, 0), (1.02, 1.98, 1.7, .95, .8, 1.0, 0)], 44, lambda u, v: BARE, lifts=(.045,), scale=0)
def claw_paint(u, v):
    if u > 6.9: return SILVER                       # honed tips
    return TEAM if u > 3.6 and not 3 < v < 6 else BARE
well = lambda u, v: 1.5 < v < 2.5 and -.9 < u < 2.7   # carronade wells in the outer flank
clad(claw, [
    (0.03, 0.80, 9.5, -4.1, 1.0, 1.7, -.40),
    (0.84, 1.52, 9.5, -4.1, 1.0, 1.6,  .35),
    (1.56, 2.48, 9.5, -4.1, .9, 1.5, -.25),
    (2.52, 3.42, 9.5, -4.1, 1.0, 1.7,  .30),
    (3.46, 4.70, 9.4, -4.1, 1.2, 2.0, -.30),
    (6.70, 7.97, 9.4, -4.1, 1.0, 1.7,  .25)], 47, claw_paint, well, **thick)
clad(outrig, [(0.03, 1.40, -3.9, -7.9, .9, 1.4, -.2), (1.45, 2.60, -3.9, -7.9, .8, 1.3, .2), (2.65, 4.10, -3.9, -7.9, .9, 1.5, -.2), (6.6, 7.97, -3.9, -7.9, .9, 1.4, .2)], 49,
     lambda u, v: TEAM if u < -6.2 else BARE, lifts=(.04, .05), scale=.04)

# ───────────────────────── bridge slit: a narrow amber visor under a heavy brow
for s in (1, -1):
    sheet('beacon', lambda u, v: bridge.at(u, v, s, .02), [.52, .66], np.linspace(0, 2.0, 9), s)
    run('gunmetal', bridge, [(.42, 0), (.42, .5), (.42, 1), (.42, 1.5), (.42, 2.05)], s, .085, .05)
    run('gunmetal', bridge, [(.80, 0), (.80, .5), (.80, 1), (.80, 1.5), (.80, 2.05)], s, .060, .03)
    for v in (.25, .75, 1.25, 1.75): run('gunmetal', bridge, [(.44, v), (.78, v)], s, .022, .03)

# ───────────────────────── machinery: the open waist, the carronade wells, the roots of the claws
machinery(body, -7.4, -3.4, 2.1, 2.9, 40, 61); machinery(claw, -.8, 2.6, 1.6, 2.4, 22, 62); machinery(body, 5.0, 5.55, .2, 4.6, 26, 63)
for s in (1, -1):
    for v, m, q in ((2.15, 'copper', .05), (2.32, 'steel', .035), (2.62, 'darksteel', .07), (2.85, 'copper', .035)):
        run(m, body, [(-3.0, v), (-4.6, v+.05), (-5.0, v-.04), (-7.6, v)], s, q, .06)
    run('beacon', body, [(-3.1, 2.48), (-7.7, 2.48)], s, .028, .07)
    # hoops over the open waist, like ribs
    for u in (-3.9, -4.8, -5.7, -6.6, -7.4): run('hull_trim' if u == -5.7 else 'darksteel', body, [(u, 1.9), (u+.05, 2.3), (u+.05, 2.7), (u, 3.1)], s, .075, .10)
    for u in (-.95, 2.75): run('darksteel', claw, [(u, 1.5), (u, 2.0), (u, 2.5)], s, .07, .07)
    run('copper', claw, [(-.8, 1.62), (2.6, 1.62)], s, .035, .05); run('steel', claw, [(-.8, 2.40), (2.6, 2.40)], s, .04, .05)
    # louvres on the shoulders, vents on the outriggers
    for i in range(8): block('copper' if i % 2 else 'darksteel', frame(body, -.4 - .20*i, 1.45, s, .10), .07, .66, .10, .9)
    for i in range(6): block('darksteel', frame(outrig, -5.0 - .17*i, 1.0, s, .07), .06, .34, .08, .9)
    # hydraulic rams that work the claws, and struts out to the outriggers
    for v0, v1, q in ((.9, 7.0, .13), (3.4, 5.4, .11)):
        a, b = body.at(4.7, v0+.6, s, .05), claw.at(6.5, v1, s, -.05); m = a + (b-a)*.55
        pipe('darksteel', [a, m], q, 8); pipe('steel', [m, b], q*.6, 8)
    for x in (-5.0, -6.7):
        a, b = body.pos(x, 3.0), outrig.pos(x-.2, 6.0)
        blade([((x+.7, a[1]-.25, a[2]), 1.3, .30, (.4, .9)), ((x+.6, (a[1]+b[1])/2, (a[2]+b[2])/2), 1.0, .22, (.4, .9)), ((x+.4, b[1]+.3, b[2]), 1.2, .28, (.4, .9))], s, [(0, 2, BARE)], n=6)

# ───────────────────────── blades: a saw-toothed crest down the back, raked tail blades, a cutting edge inside each claw
teeth = []
for i, (x, h) in enumerate(((-2.7, .55), (-3.9, .85), (-5.1, 1.10), (-6.3, .90))):
    z = body.pos(x, 0)[2]
    blade([((x+.55, 0, z-.15), 1.35, .20, (1, 0)), ((x+.10, 0, z+h*.55), .85, .13, (1, 0)), ((x-.75, 0, z+h), .22, .05, (1, 0))], 1, [(0, 1.1, BARE), (1.1, 2, TEAM if i % 2 else SILVER)], n=6)
for s in (1, -1):
    blade([((-5.4, 2.70, -.10), 2.6, .28, (-.5, .86)), ((-6.5, 3.35, .28), 1.8, .19, (-.5, .86)), ((-7.9, 3.95, .52), .8, .07, (-.4, .9))], s, [(0, 1.0, BARE), (1.0, 2, TEAM)])
    blade([((-5.0, .70, -.75), 2.4, .24, (.95, .3)), ((-6.2, .95, -1.55), 1.6, .16, (.95, .3)), ((-7.6, 1.15, -2.05), .6, .06, (.95, .3))], s, [(0, 1.2, BARE), (1.2, 2, TEAM)])
    for u in np.linspace(5.3, 9.0, 8):   # teeth on the inner edge
        teeth.append((frame(claw, u, 6.0, s, -.03), .95 - .45*max(0, (u-6.5)/2.5)))

# ───────────────────────── few, dim lights
windows(bridge, -3.0, .1, 1.45, .068, step=.2, w=.09, h=.035, fill=.6, mats=('beacon', 'light_white'))
windows(body, -1.6, 4.0, 2.40, .115, step=.22, w=.10, h=.035, fill=.5, mats=('beacon', 'light_white'))
windows(claw, -.4, 4.8, 2.85, .115, step=.24, w=.10, h=.035, fill=.45, mats=('beacon', 'light_white'))

# ───────────────────────── the Sculta kit
load_kit(KIT)
for m, k in teeth: put('tooth', m, k)
put('maw', fixed(4.75, 0, .10), 1.12)
for s in (1, -1):
    put('maw', fixed(4.75, .98*s, -.16, (rad(-3*s), 'Z')), .84)
    put('car', frame(claw, 3.7, .75, s, .10, rad(16)), 1.0); put('car', frame(claw, .3, .80, s, .10, rad(24)), 1.0)
    put('ion', frame(claw, .9, 2.0, s, .05, rad(8)), 1.25)
    put('flak', frame(claw, 2.0, 2.0, s, .05, rad(10)), 1.1); put('flak', frame(body, -1.9, .55, s, .12, rad(120)), 1.1); put('flak', frame(claw, 5.2, 4.2, s, .08), 1.1)
    put('rack', fixed(5.9, 2.42*s, .52, (rad(-9), 'Y')), .95)
    put('burner', fixed(-7.95, 2.44*s, -.42), .74)
    put('aerial', frame(bridge, -1.4, .7, s, .05), .75)
put('burner', fixed(-7.75, 0, .10), 1.72)
put('ion', frame(body, 3.9, 0, 1, .12), 1.7)
put('drum', frame(body, .1, .78, -1, .12), 1.35)
put('rack', fixed(-6.95, 0, 1.30, (math.pi, 'Z'), (rad(-14), 'Y')), .72)

for s, m in ((1, 'nav_red'), (-1, 'nav_green')):
    bulb(m, (-8.72, 3.97*s, .53), .055); bulb(m, claw.at(9.75, 2, s, .03), .05)
bulb('beacon', (-7.22, 0, 2.20), .05); bulb('beacon', (-8.2, 1.15, -2.05), .05); bulb('beacon', (-8.2, -1.15, -2.05), .05)

save('cutter', OUT)
