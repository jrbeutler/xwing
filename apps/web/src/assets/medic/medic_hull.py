# Medevac Tender (Mercy class), the campaign's medic ship, in the Lancer's style. Original model: hull sculpted here in
# Blender, engines and fittings from Sculta (fighter_kit.sculta, and the Lancer's kit). ~60 m, modelled 22.5 units long.
#
# White plates and red crosses. A small command section on a braced neck; the hospital, two decks of lit wards with a
# ward pod on each flank; then the rescue bay, open from side to side under a deep roof, energy fields across its mouths,
# a crane holding a recovered escape pod; four canted engines and swept fins. Team colour only at the nose and the stern.
#
# Axes: nose +X, port +Y, Z up (exports to glTF Y-up). The sculpting tools are in apps/web/scripts/ship_sculpt.py.
# Rebuild (from the repo root; needs Blender 5 and Sculta):
#   sculta eval --strict --scene --out /tmp/medic/kit.glb < apps/web/src/assets/kestrel/fighter_kit.sculta
#   sculta eval --strict --scene --out /tmp/medic/k2.glb < apps/web/src/assets/lancer/lancer_kit.sculta
#   blender -b --factory-startup -P apps/web/src/assets/medic/medic_hull.py -- /tmp/medic/kit.glb /tmp/medic/k2.glb /tmp/medic/medic.glb
#   node apps/web/scripts/gen-hull-textures.mjs medic /tmp/medic/medic.glb apps/web/src/assets/medic
#   node apps/web/scripts/bake-glb.mjs /tmp/medic/medic.glb apps/web/src/assets/medic/medic.bin --length 72 --cell 0.01
#   node apps/web/scripts/pack-models.mjs medic
import os, sys, math
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "scripts"))
from ship_sculpt import *

KIT, KIT2, OUT = sys.argv[sys.argv.index("--") + 1:][:3]
rad = math.radians
panel[0] = 2.0

head = Keeled([
    ( 11.6, (0, 0.02), (.10, .00), (.18,-.08), (.20,-.18), (.12,-.28), (0,-.30)),
    ( 10.6, (0, 0.46), (.42, .38), (.72, .12), (.84,-.16), (.52,-.50), (0,-.58)),
    (  9.2, (0, 0.88), (.60, .76), (.98, .34), (1.12,-.10), (.72,-.68), (0,-.80)),
    (  7.8, (0, 0.86), (.60, .74), (.98, .36), (1.10,-.06), (.72,-.62), (0,-.74)),
    (  6.9, (0, 0.60), (.46, .52), (.74, .26), (.84,-.04), (.54,-.46), (0,-.54))])
neck = Keeled([
    (  7.2, (0, 0.36), (.26, .30), (.42, .12), (.46,-.06), (.28,-.30), (0,-.36)),
    (  4.6, (0, 0.40), (.30, .34), (.48, .14), (.54,-.06), (.32,-.34), (0,-.40))])
ward = Keeled([
    (  5.4, (0, 0.66), (.60, .58), (1.02, .30), (1.18,-.08), (.78,-.62), (0,-.74)),
    (  4.4, (0, 1.24), (1.00, 1.08), (1.70, .54), (1.94,-.06), (1.30,-1.00), (0,-1.18)),
    (  2.0, (0, 1.62), (1.24, 1.42), (2.08, .74), (2.36, .00), (1.62,-1.22), (0,-1.44)),
    ( -0.6, (0, 1.70), (1.30, 1.50), (2.18, .80), (2.46, .02), (1.70,-1.22), (0,-1.44)),
    ( -1.8, (0, 1.64), (1.26, 1.44), (2.10, .78), (2.38, .02), (1.64,-1.16), (0,-1.38))])
house = Keeled([
    (  2.6, (0, 1.52), (.26, 1.50), (.44, 1.42), (.54, 1.20)),
    (  1.7, (0, 2.14), (.60, 2.06), (.92, 1.76), (1.06, 1.24)),
    (  0.4, (0, 2.36), (.64, 2.26), (1.00, 1.92), (1.16, 1.30)),
    ( -1.6, (0, 2.06), (.42, 1.99), (.72, 1.74), (.92, 1.30))], soft=0.8)
# the bay: a deep arched roof and a keel deck, nothing between them but the frames
roof = Keeled([
    ( -1.8, (0, 1.66), (1.30, 1.46), (2.16, 1.00), (2.40, .74), (1.50, .74), (0, .74)),
    ( -4.2, (0, 1.76), (1.36, 1.56), (2.26, 1.08), (2.50, .80), (1.60, .80), (0, .80)),
    ( -6.8, (0, 1.60), (1.28, 1.42), (2.12, 1.00), (2.34, .74), (1.50, .74), (0, .74))])
deck = Keeled([
    ( -1.8, (0,-.80), (1.50,-.80), (2.40,-.80), (2.36,-.98), (1.50,-1.28), (0,-1.40)),
    ( -4.2, (0,-.82), (1.56,-.82), (2.56,-.82), (2.50,-1.00), (1.56,-1.32), (0,-1.46)),
    ( -6.8, (0,-.80), (1.46,-.80), (2.36,-.80), (2.30,-.98), (1.44,-1.24), (0,-1.36))])
stern = Keeled([
    ( -6.6, (0, 1.62), (1.28, 1.42), (2.10, .80), (2.34, .02), (1.60,-1.10), (0,-1.34)),
    ( -8.4, (0, 1.36), (1.14, 1.18), (1.84, .66), (2.04, .02), (1.40,-.94), (0,-1.12)),
    ( -9.8, (0, 1.06), (.96, .92), (1.46, .54), (1.58, .02), (1.12,-.76), (0,-.90))])
pod = Pod([
    (  4.2, 3.46,-.10, .04, .05, 1.00, .00),
    (  3.5, 3.46,-.10, .36, .38, 1.00, .00),
    (  2.2, 3.46,-.10, .58, .60, .86, .00),
    ( -0.6, 3.46,-.10, .58, .60, .86, .00),
    ( -1.8, 3.46,-.10, .34, .36, 1.00, .00)])

for s in (1, -1):
    for k, n in ((head, 11), (ward, 12), (stern, 7), (pod, 9)): shell(k, 'darksteel', n, 2, s)
    shell(neck, 'gunmetal', 5, 1, s); shell(house, 'darksteel', 9, 2, s, caps=False)
    shell(roof, 'gunmetal', 6, 2, s); shell(deck, 'gunmetal', 6, 2, s)

P = dict(lifts=(.034, .044, .054), gap=.022, bev=.022)
clad(head, [(.06, .98, 7.9, 7.0, .8, 1.2, 0), (1.03, 1.97, 11.2, 7.0, 1.2, 1.9, .2), (2.03, 2.97, 11.1, 7.0, 1.2, 1.9, -.2), (3.03, 3.97, 11.0, 7.0, 1.3, 2.0, .2), (4.03, 4.95, 10.9, 7.0, 1.4, 2.0, .2), (.06, .98, 11.3, 10.3, .9, 1.2, 0)], 671,
     lambda u, v: TEAM if u > 9.6 else SILVER, **P)
clad(ward, [(.06, .98, 5.3, -1.7, 1.3, 2.0, -.2), (1.03, 1.97, 5.2, -1.7, 1.3, 2.0, .2), (2.03, 2.97, 5.2, -1.7, 1.5, 2.2, -.2), (3.03, 3.97, 5.1, -1.7, 1.5, 2.2, .2), (4.03, 4.95, 5.0, -1.7, 1.6, 2.3, .2)], 673,
     lambda u, v: BARE if v > 4 else SILVER, **P)
clad(house, [(.06, .98, .2, -1.4, 1.0, 1.6, 0), (1.03, 1.97, .3, -1.4, 1.0, 1.6, .1), (2.03, 2.75, 2.0, -1.4, 1.1, 1.7, .1)], 675, lambda u, v: SILVER, **P)
clad(roof, [(.06, .98, -1.9, -6.6, 1.5, 2.2, -.2), (1.03, 1.97, -1.9, -6.6, 1.5, 2.2, .2), (2.05, 2.95, -1.9, -6.6, 1.6, 2.4, 0)], 677, lambda u, v: SILVER, **P)
clad(deck, [(3.05, 3.97, -1.9, -6.6, 1.6, 2.4, .1), (4.03, 4.95, -1.9, -6.6, 1.6, 2.4, .1)], 678, lambda u, v: SILVER if v < 4 else BARE, **P)
clad(stern, [(.06, .98, -6.7, -9.7, 1.3, 1.8, -.2), (1.03, 1.97, -6.7, -9.7, 1.2, 1.8, .2), (2.03, 2.97, -6.7, -9.7, 1.3, 1.8, -.2), (3.03, 3.97, -6.7, -9.7, 1.3, 1.8, .2), (4.03, 4.95, -6.7, -9.7, 1.4, 2.0, .2)], 679, lambda u, v: TEAM if v < 4 else BARE, **P)
clad(pod, [(.04, 1.4, 3.7, -1.6, 1.3, 2.0, -.2), (2.5, 4.0, 3.7, -1.6, 1.3, 2.0, -.2), (4.05, 5.9, 3.7, -1.6, 1.5, 2.2, .2), (6.6, 7.96, 3.7, -1.6, 1.3, 2.0, .2), (1.46, 2.44, 3.7, -1.6, 1.5, 2.2, .2)], 681, lambda u, v: TEAM if u > 3.0 else SILVER, **P)

def cross(skin, u, v, size, side, lift=.09):
    """A red cross lying on the plates; `size` is its full width."""
    k = np.linalg.norm(skin.pos(u, v+.3) - skin.pos(u, v-.3)) / .6; a, b = size/2, size/6
    for du, dv in ((a, b), (b, a)): plate(skin, u-du, u+du, v-dv/k, v+dv/k, side, 0, .02, base=lift, bev=.02, mat='medic_red')

for s in (1, -1):
    # canopy on the nose, windscreen on the bridge-house
    sheet('glass', lambda u, v: head.at(u, v, s, .035), np.linspace(8.0, 10.2, 7), np.linspace(0, .98, 5), s)
    for u in (7.96, 9.1, 10.24): run('hull_trim', head, [(u, 0), (u, .5), (u, 1.02)], s, .045, .04)
    run('hull_trim', head, [(7.96, 1.0), (9.1, 1.0), (10.24, 1.0)], s, .045, .04)
    sheet('glass', lambda u, v: house.at(u, v, s, .035), np.linspace(.42, 1.7, 5), np.linspace(0, 1.98, 8), s)
    for u in (.36, 1.76): run('steel', house, [(u, 0), (u, .5), (u, 1), (u, 1.5), (u, 2.02)], s, .045, .04)
    for v in (.4, 1.0, 1.5, 2.0): run('steel', house, [(.36, v), (1.1, v), (1.76, v)], s, .028, .045)
    # the neck: braces and lines round a bare tube
    for y, z, m, r in ((.62, .42, 'steel', .09), (.66, -.40, 'steel', .09), (.60, .02, 'copper', .055), (.56, .20, 'conduit', .035)): pipe(m, [(7.3, y*s, z), (6.2, y*1.02*s, z), (5.0, y*1.15*s, z)], r, 8)
    for x in (5.6, 6.1, 6.6): run('darksteel', neck, [(x, 0), (x, 1), (x, 2), (x, 3), (x, 4), (x, 5)], s, .09, .10)
    # strakes out to the ward pods
    for x, z in ((2.6, .10), (-.2, .10)): blade([((x+.9, 2.2, z), 1.8, .30, (0, 1)), ((x+.8, 2.7, z-.08), 1.5, .22, (0, 1)), ((x+.7, 3.1, z-.16), 1.7, .28, (0, 1))], s, [(0, 2, SILVER)], n=6)
    # the bay: yellow-edged mouths, frames, energy field, lit ceiling
    ys = 2.42*s
    for z in (.72, -.78): pipe('hazard', [(-1.95, ys, z), (-4.2, ys*1.04, z), (-6.55, ys*.98, z)], .06, 6)
    for x in (-1.92, -6.56): pipe('hazard', [(x, ys, -.78), (x, ys, .74)], .06, 6)
    F = [(x, y*s, z) for x, y in ((-1.95, 2.38), (-4.2, 2.48), (-6.55, 2.32)) for z in (-.78, .74)]
    emit('field', F, [(0, 1, 3, 2), (2, 3, 5, 4)])
    for x in (-2.8, -4.2, -5.6): lamp('light_white', fixed(x, .9*s, .725, (math.pi, 'X')), .7, .12)
    for i in range(6): lamp('hazard', fixed(-2.5 - .7*i, 1.95*s, -.785), .34, .10)
    cross(roof, -4.2, 1.5, 1.15, s); cross(ward, 3.2, 2.5, .95, s); cross(pod, .8, 2.0, .80, s, .08)
    # fins, high and low, with the engines canted between them
    blade([((-7.2, 1.25, 1.20), 2.7, .28, (.88, -.47)), ((-8.5, 1.72, 2.10), 1.9, .18, (.88, -.47)), ((-10.3, 2.22, 2.88), .8, .05, (.88, -.47))], s, [(0, .8, SILVER), (.8, 2, TEAM)], n=7)
    blade([((-7.0, 2.05, -.40), 2.8, .28, (.5, .86)), ((-8.3, 2.95, -.86), 1.9, .18, (.5, .86)), ((-10.2, 3.85, -1.24), .8, .05, (.5, .86))], s, [(0, .8, SILVER), (.8, 2, TEAM)], n=7)
    blade([((9.0, .95, -.10), 1.5, .16, (0, 1)), ((8.5, 1.42, -.14), 1.0, .11, (0, 1)), ((7.8, 1.86, -.20), .4, .04, (0, 1))], s, [(0, 2, TEAM)], n=6)
    for i in range(6): block('darksteel', frame(stern, -7.2 - .27*i, 1.45, s, .07), .10, .52, .09, .9)
# the crane and the pod it has brought in
pipe('hazard', [(-2.2, 0, .62), (-6.3, 0, .62)], .10, 6)
for x in (-3.7, -4.9): pipe('steel', [(x, 0, .60), (x, 0, .22)], .05, 6)
rescued = Pod([(-3.0, 0,-.12, .06, .06, 1, 0), (-3.3, 0,-.12, .34, .34, 1, 0), (-4.9, 0,-.12, .40, .40, 1, 0), (-5.5, 0,-.12, .30, .30, 1, 0)])
shell(rescued, 'missile', 7, 1, 1)
for u in (-3.7, -4.8): run('warhead', rescued, [(u, k) for k in range(9)], 1, .04, .02)
windows(ward, -1.4, 4.2, 1.75, .07, step=.27, w=.15, h=.065); windows(ward, -1.4, 4.4, 2.12, .07, step=.27, w=.15, h=.065); windows(pod, -1.0, 2.8, 1.5, .07, step=.27, w=.15, h=.065)

load_kit(KIT); load_kit(KIT2)
for s in (1, -1):
    put('eng', fixed(-9.5, .86*s, .56, (rad(3*s), 'Z')), .98); put('eng', fixed(-9.5, 1.04*s, -.44, (rad(3*s), 'Z')), .98)
    put('dock', frame(ward, 1.0, 2.95, s, .06), 1.1); put('rcs', frame(head, 7.4, 2, s, .05), .8); put('rcs', frame(stern, -9.2, 2.2, s, .06), 1.0)
put('dish', frame(house, -.4, .5, 1, .06), 1.5); put('mast', frame(house, -.9, .5, -1, .05), 1.2)
for s, m in ((1, 'nav_red'), (-1, 'nav_green')): bulb(m, (-11.05, 3.86*s, -1.25), .07); bulb(m, (-11.1, 2.23*s, 2.89), .06)
bulb('beacon', roof.at(-6.2, 0, 1, .1), .08); bulb('light_white', head.at(10.9, 0, 1, .06), .06)

save('medic', OUT)
