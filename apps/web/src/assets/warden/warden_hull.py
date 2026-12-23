# Warden Frigate: the Coalition's line ship and fighter carrier. Original model: hull sculpted here in Blender, guns,
# engines and sensors built in Sculta (warden_kit.sculta, and the Lancer's lancer_kit.sculta). ~300 m long, modelled 32
# units long, the Lancer's scale on the table (about 6.5 mm a unit), so the parts they share match.
#
# A gatehouse. Two tall, axe-bowed hulls stand side by side with an open flight deck running the whole way between them;
# the bridge arches over it. Fighters land from astern, pass under the bridge and launch off the bow. The deck is sized for
# the fighters as fleet battles draw them (13 mm, 2 units): the way through is 3.6 units wide and 2 high under the arch;
# keep it clear. The broadside fires from lit galleries in the outer flanks, the main battery from the hulls' backs.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/warden/lancer_kit.glb < apps/web/src/assets/lancer/lancer_kit.sculta
#   sculta eval --strict --scene --out /tmp/warden/kit.glb < apps/web/src/assets/warden/warden_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/warden/warden_hull.py -- /tmp/warden/lancer_kit.glb /tmp/warden/kit.glb /tmp/warden/warden.glb
#   node apps/web/scripts/gen-hull-textures.mjs warden /tmp/warden/warden.glb apps/web/src/assets/warden [--preview /tmp/warden/preview.glb]
#   node apps/web/scripts/bake-glb.mjs /tmp/warden/warden.glb apps/web/src/assets/warden/warden.bin --length 208 --cell 0.01
#   node apps/web/scripts/pack-models.mjs warden
import os, sys, math, random
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'scripts'))
from ship_sculpt import *

KIT_LANCER, KIT, OUT = sys.argv[sys.argv.index('--') + 1:][:3]
rad = math.radians

class Hull(Skin):
    """One of the twin hulls, a closed section: v = 0 crest, 2 outer beam, 4 keel, 6 inner wall, 8 back at the crest."""
    n = 8
    def __init__(self, stations, soft=0.6):   # x, inner y, outer y, crest z, keel z
        st = sorted(stations, key=lambda s: s[0]); self.x0, self.x1, self.soft = st[0][0], st[-1][0], soft
        self.f = pchip([s[0] for s in st], [s[1:] for s in st])
    def pos(self, u, v):
        a, b, t, k = self.f(u); w, h = b - a, t - k
        P = [(a+.40*w, t), (a+.80*w, t-.16*h), (b, k+.56*h), (a+.84*w, k+.24*h), (a+.42*w, k), (a+.10*w, k+.20*h), (a, k+.55*h), (a+.08*w, t-.10*h)]
        i = math.floor(v); x = v - i; A, B, C, D = (np.array(P[(i+q) % 8]) for q in (-1, 0, 1, 2))
        cr = .5*((2*B) + (C-A)*x + (2*A-5*B+4*C-D)*x*x + (-A+3*B-3*C+D)*x**3)
        q = cr*self.soft + (B + (C-B)*x)*(1-self.soft)
        return np.array([u, q[0], q[1]])

# ───────────────────────── the ship's lines
hull = Hull([
    ( 15.5, 3.24, 3.40,  .30,-1.46), ( 14.7, 2.74, 3.90, .76,-1.92), ( 13.2, 2.14, 4.56, 1.18,-2.20), ( 10.0, 1.92, 5.06, 1.48,-2.34),
    (  5.0, 1.88, 5.44, 1.66,-2.40), (  0.0, 1.88, 5.62, 1.74,-2.40), ( -5.0, 1.88, 5.56, 1.74,-2.32), ( -9.5, 1.88, 5.28, 1.62,-2.12),
    (-13.0, 1.96, 4.96, 1.36,-1.82), (-15.0, 2.14, 4.62, 1.06,-1.50)])
DECK = -1.12   # the flight deck's height
belly = Keeled([
    ( 12.9, (0, DECK), (1.1, DECK), (2.10, DECK), (2.14,-1.22), (1.3,-1.30), (0,-1.32)),
    ( 11.0, (0, DECK), (1.1, DECK), (2.10, DECK), (2.14,-1.40), (1.3,-1.66), (0,-1.74)),
    (  4.0, (0, DECK), (1.1, DECK), (2.10, DECK), (2.14,-1.56), (1.3,-2.02), (0,-2.16)),
    ( -6.0, (0, DECK), (1.1, DECK), (2.10, DECK), (2.14,-1.52), (1.3,-1.94), (0,-2.06)),
    (-14.2, (0, DECK), (1.1, DECK), (2.10, DECK), (2.14,-1.24), (1.3,-1.36), (0,-1.40))], soft=0.0)
ROOF = .92     # the underside of the bridge
gate = Keeled([
    (  1.6, (0, 1.34), (.90, 1.33), (1.70, 1.28), (2.30, 1.14), (2.30, ROOF), (0, ROOF)),
    (  0.2, (0, 2.02), (1.00, 1.98), (1.86, 1.76), (2.62, 1.20), (2.40, ROOF), (0, ROOF)),
    ( -1.6, (0, 3.02), (1.10, 2.94), (1.98, 2.46), (2.94, 1.30), (2.40, ROOF), (0, ROOF)),
    ( -3.2, (0, 3.44), (1.12, 3.34), (2.02, 2.76), (3.06, 1.34), (2.40, ROOF), (0, ROOF)),
    ( -5.6, (0, 3.26), (1.04, 3.16), (1.94, 2.62), (3.02, 1.32), (2.40, ROOF), (0, ROOF)),
    ( -8.2, (0, 2.46), (.94, 2.40), (1.76, 2.08), (2.76, 1.24), (2.40, ROOF), (0, ROOF)),
    (-10.4, (0, 1.62), (.86, 1.60), (1.56, 1.48), (2.40, 1.12), (2.30, ROOF), (0, ROOF))], soft=0.7)

# ───────────────────────── pressure hulls
for s in (1, -1):
    shell(hull, 'darksteel', 28, 2, s); shell(belly, 'gunmetal', 12, 1, s); shell(gate, 'darksteel', 15, 2, s)

# ───────────────────────── armour
def hull_paint(u, v):
    if u > 11.4: return TEAM                     # the axe bows
    if -13.6 < u < -11.2 and not 3 < v < 7: return TEAM
    if 3 < v < 5: return BARE
    return SILVER
gallery = lambda u, v: 1.7 < v < 2.6 and -9.4 < u < 8.6   # the broadside, open along the outer flank
clad(hull, [
    (0.03, 0.98, 15.0, -14.8, 1.2, 2.2, -.36), (1.02, 1.64, 15.0, -14.8, 1.1, 2.0, .30),
    (2.64, 3.40, 15.0, -14.8, 1.1, 1.9, .30), (3.44, 4.50, 14.9, -14.8, 1.4, 2.4, -.30), (4.54, 5.46, 14.9, -14.8, 1.4, 2.4, .30),
    (5.50, 6.30, 14.9, -14.8, 1.2, 2.1, -.20), (7.04, 7.97, 15.0, -14.8, 1.1, 2.0, .34)], 91, hull_paint)
clad(hull, [(1.68, 2.60, 15.0, 8.6, 1.0, 1.7, -.10), (1.68, 2.60, -9.4, -14.8, 1.0, 1.7, .10)], 92, hull_paint)
clad(belly, [(3.05, 3.95, 12.6, -14.0, 1.6, 2.6, .30), (4.03, 4.96, 12.5, -14.0, 1.6, 2.8, -.30)], 93, lambda u, v: BARE)
clad(gate, [(0.05, 0.98, -3.55, -10.0, 1.0, 1.7, -.26), (1.02, 1.98, -3.45, -10.0, .9, 1.6, .30), (2.02, 2.86, 1.2, -10.0, 1.0, 1.8, .24)], 94,
     lambda u, v: TEAM if v < 1 and u < -4.6 else SILVER)
clad(gate, [(0.05, 0.98, 1.3, -.92, .9, 1.4, -.10), (1.02, 1.98, 1.3, -.88, .9, 1.4, .12)], 95, lambda u, v: SILVER)

# ───────────────────────── the bridge: a panoramic visor right across the arch, over the flight deck
for s in (1, -1):
    sheet('glass', lambda u, v: gate.at(u, v, s, .035), np.linspace(-2.75, -1.10, 6), np.linspace(0, 2.0, 9), s)
    for u in (-2.84, -1.02): run('hull_trim', gate, [(u, 0), (u, .5), (u, 1), (u, 1.5), (u, 2.04)], s, .065, .03)
    for v in (.01, .33, .66, 1.0, 1.35, 1.7, 2.04): run('hull_trim', gate, [(-2.84, v), (-1.9, v), (-1.02, v)], s, .026, .045)
    run('bridge_glow', gate, [(-2.30, .02), (-2.30, .5), (-2.30, 1), (-2.30, 1.5), (-2.30, 1.96)], s, .016, .035)

# ───────────────────────── the flight deck
M = lambda x, y, z: Matrix.Translation((x, y, z))
for s in (1, -1):
    for i in range(44): lamp('bridge_glow' if i % 4 else 'light_white', M(12.4 - .605*i, 1.62*s, DECK+.012), .34, .07)      # edge lights
    for i in range(14): lamp('beacon', M(12.0 - .30*i, .62*s, DECK+.012) @ Matrix.Rotation(-.55*s, 4, 'Z'), .10, .62)        # launch chevrons at the bow
    for i in range(5): lamp('hazard', M(-13.9 + .34*i, .95*s, DECK+.012), .17, 1.1)                                           # landing threshold astern
    lamp('hazard', M(12.72, .98*s, DECK+.012), .14, 1.9)
    # the way in under the bridge: lit roof strips, lit walls, and a force field at each end
    for y in (.45, 1.35): sheet('light_white', lambda u, y2: np.array([u, y2*s, ROOF-.015]), np.linspace(.9, -9.8, 6), [y, y+.12], -s)
    sheet('field', lambda y, z: np.array([1.45, y*s, z]), [0, 1.0, 1.95], [DECK, 0, ROOF], s); sheet('field', lambda y, z: np.array([-10.2, y*s, z]), [0, 1.0, 1.95], [DECK, 0, ROOF], s)
    run('conduit', hull, [(12.4, 6.36), (6, 6.36), (0, 6.36), (-6, 6.36), (-14.2, 6.36)], s, .035, .07)
    for u in np.linspace(10.6, -13.0, 11): block('hull_trim', frame(hull, u, 6.7, s, .0), .20, .42, .10, .8)                 # frames up the walls
    windows(hull, -13.4, 12.0, 6.86, .075, step=.2, w=.10, h=.045, fill=.7)
    for x in (12.8, -14.1): bulb('beacon', (x, 1.86*s, DECK+.05), .05)
for i in range(30): lamp('light_white', M(11.0 - .84*i, 0, DECK+.012), .42, .06)                                             # centre line
# a light gantry over the forward deck, and tractor emitters under the bridge
for x, z in ((7.0, 1.95), (-12.3, 1.62)):
    for dx in (0, .55): pipe('steel', [(x-dx, y, z - .10*y*y) for y in np.linspace(-2.6, 2.6, 9)], .075, 6)
    for y in (-1.6, -.8, 0, .8, 1.6): block('hull_trim', M(x-.27, y, z - .10*y*y - .06), .62, .20, .16, .8); lamp('light_white', M(x-.27, y, z - .10*y*y - .10) @ Matrix.Rotation(math.pi, 4, 'X'), .30, .12)
for x in (-1.0, -4.4, -7.8): block('copper', M(x, 0, ROOF+.02) @ Matrix.Rotation(math.pi, 4, 'X'), .60, .50, .14, .7); lamp('conduit', M(x, 0, ROOF-.13) @ Matrix.Rotation(math.pi, 4, 'X'), .34, .28)

# ───────────────────────── the broadside galleries
machinery(hull, -9.2, 8.4, 1.72, 1.92, 58, 101); machinery(hull, -9.2, 8.4, 2.36, 2.58, 50, 102)
for s in (1, -1):
    run('conduit', hull, [(8.5, 1.80), (3, 1.80), (-3, 1.80), (-9.3, 1.80)], s, .030, .06); run('conduit', hull, [(8.5, 2.46), (3, 2.46), (-3, 2.46), (-9.3, 2.46)], s, .024, .06)
    run('copper', hull, [(8.5, 1.70), (3, 1.70), (-3, 1.70), (-9.3, 1.70)], s, .05, .06); run('steel', hull, [(8.5, 2.57), (3, 2.57), (-3, 2.57), (-9.3, 2.57)], s, .05, .06)
    for u in (8.6, 5.6, 2.6, -.4, -3.4, -6.4, -9.4): run('hull_trim', hull, [(u, 1.60), (u+.06, 2.0), (u+.06, 2.3), (u, 2.68)], s, .085, .09)
    for i in range(12): block('copper', frame(hull, -10.6 - .17*i, .55, s, .07), .055, .95, .10, .9)
    for i in range(9): block('darksteel', frame(gate, -7.0 - .19*i, 1.5, s, .07), .055, .60, .09, .9)

# ───────────────────────── keels under each hull, and a low sensor crest on the bridge
for s in (1, -1):
    blade([((-8.4, 3.5, -1.75), 4.6, .40, (1, 0)), ((-10.0, 3.6, -2.75), 3.2, .26, (1, 0)), ((-12.2, 3.7, -3.45), 1.2, .09, (1, 0))], s, [(0, 1.1, SILVER), (1.1, 2, TEAM)])
    blade([((8.4, 3.4, -1.95), 3.6, .34, (1, 0)), ((7.4, 3.45, -2.70), 2.3, .20, (1, 0)), ((6.0, 3.5, -3.10), .9, .07, (1, 0))], s, [(0, 1.2, SILVER), (1.2, 2, TEAM)])
    blade([((-4.0, .0, 3.42), 1.7, .28, (-.1, 1)), ((-4.3, 1.1, 3.58), 1.35, .18, (-.2, .98)), ((-4.9, 2.2, 3.92), .55, .07, (-.4, .9))], s, [(0, 1.1, SILVER), (1.1, 2, TEAM)])

# ───────────────────────── lit decks
windows(hull, -14.0, 14.0, 1.30, .078, fill=.65); windows(hull, -10.8, 11.0, 2.86, .078); windows(hull, -10.8, 9.0, 3.06, .078, fill=.6)
windows(gate, -9.2, -3.2, 1.35, .072); windows(gate, -9.2, -3.2, 1.65, .072); windows(gate, -9.4, .4, 2.35, .072); windows(gate, -9.4, .6, 2.58, .072)

# ───────────────────────── the kits
load_kit(KIT_LANCER); load_kit(KIT)
for s in (1, -1):
    put('big', frame(hull, 10.4, .45, s, .10), .95)
    for u, y in ((5.6, 12), (0.6, 16), (-5.6, 22)): put('big', frame(hull, u, .72, s, .10, rad(y)), .98)
    put('gun', frame(hull, -13.6, .4, s, .10, math.pi), .90); put('ion', frame(hull, -10.2, 1.25, s, .10, rad(155)), .95)
    put('ion', frame(hull, 12.8, .6, s, .10, rad(6)), 1.0)
    put('lance', fixed(11.6, 3.25*s, -2.36), .95)
    for u in (7.1, 4.1, 1.1, -1.9, -4.9, -7.9): put('culv', frame(hull, u, 2.14, s, -.12), .95)
    for u, v in ((8.0, .2), (-2.4, .3), (3.2, 3.2), (-6.0, 3.2)): put('pd', frame(hull, u, v, s, .08, rad(8)), 1.05)
    put('pd', frame(gate, -6.2, .8, s, .08, math.pi), 1.05)
    put('eng', fixed(-14.95, 3.38*s, .30), .98); put('eng', fixed(-14.95, 3.38*s, -.86), .86)
    put('dock', frame(hull, 9.9, 2.14, s, .09), 1.1); put('dock', frame(hull, -10.6, 2.14, s, .09), 1.1)
    put('dish', frame(gate, -7.4, .5, s, .06, rad(30)), 1.1); put('mast', frame(gate, -5.2, .55, s, .05), .85)
    for i in range(6): put('pod', frame(hull, -7.6 - .32*i, .45, s, .08))
    put('rcs', frame(hull, 13.9, 2.1, s, .08), 1.0); put('rcs', frame(hull, -14.2, 2.1, s, .08), 1.0)

for s, m in ((1, 'nav_red'), (-1, 'nav_green')):
    bulb(m, hull.at(0, 2, s, .16), .06); bulb(m, hull.at(15.1, 2, s, .06), .055); bulb(m, hull.at(-14.8, 2, s, .10), .055)
    bulb('beacon', (-5.35, 2.22*s, 3.95), .05); bulb('light_white', (-13.2, 3.7*s, -3.46), .05)

save('warden', OUT)
