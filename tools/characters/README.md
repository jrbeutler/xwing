# Character tools

(Gear for ships, fighters and soldiers' kit: `tools/attachments`.)

Offline, headless pipelines that generate realistic pilot imagery with Blender + MPFB2 (MakeHuman).
Nothing here runs at game build time; generated images are copied into the game by hand.

```
tools/characters/
  portraits/            head-and-shoulders pilot portraits (seed -> image)
    make_pilot.py         one portrait: MPFB human + procedural pressure suit / flight helmet + lights
    gear.py               procedural gear library (suit, neck ring, chest unit, hoses, helmet ...)
    render_all.sh         seeds 1-8 at 512 px + contact sheet
    render_pool.py        portrait pool for the game (seeds 1..N, 192 px PNG + WebP, pool.json)
    people.py             who the game's 64 pilots are: each one's features, hair, beard and marks (`CAST`), for portraits and 3D heads alike; pool.py writes them to pool.json
    make_sheet.py         contact sheet from PNGs
    to_webp.py            PNG -> WebP with Blender's encoder
    imgdiff.py            pixel diff of two images (regression checks)
  fullbody/             full-body animated game crew (seed -> skinned GLB for three.js)
    make_body.py          one character: MPFB low-poly proxy + outfit shell + gear hulls, baked 512² atlas,
                          23-bone rig, procedural clips, GLB (meshopt + WebP) - see its header
    anim.py / rigpose.py  procedural clips (idle, walk, talk, lie) and the FK/IK pose maths
    spec.py               seeded face/body/outfit choices (pure Python)
    render_preview.py     contact sheet of an exported GLB (front, 3/4, back, walk, talk, lie, face)
    fine.py               the same people in detail, for Graphics Detailed and Full: full face mesh, hair strands, sewn clothes, blink/open/smile shapes
    portrait.py           one of people.py's people in the 3D pilots' suit; portraits.sh -> the 64 in apps/web/src/assets/portraits/
    heads.py              the same 64 people's heads for the 3D pilots; build_heads.sh -> apps/web/src/assets/crew/heads/
    build_fine.sh         -> apps/web/src/assets/crew/fine/ (who they are: `CAST` in fine.py; how lean the faces are, as in the portraits: portraits/lean.py)
    build_crew.sh         the game's starter set -> apps/web/src/assets/crew/*.glb + out/fullbody/<id>.png
  soldier/              the ground missions' soldiers: armoured body, class kits, guns and clips (see "Soldiers" below)
  out/                  all generated output (gitignored)
```

## Prerequisites (macOS)

1. Blender 5.3+:

   ```sh
   brew install --cask --appdir=~/Applications blender
   ```

2. The MPFB extension, installed into your normal user profile:

   ```sh
   blender -b --online-mode -c extension install mpfb --enable
   ```

3. The MakeHuman CC0 system assets (skins, hair, eyebrows, eyelashes, clothes...): download
   <https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip>
   and unzip it into MPFB's user data dir:

   ```sh
   D="$HOME/Library/Application Support/Blender/5.3/extensions/.user/blender_org/mpfb/data"
   mkdir -p "$D" && curl -L -o /tmp/mh_assets.zip \
     https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
   unzip -o /tmp/mh_assets.zip -d "$D"    # -> $D/skins, $D/hair, $D/eyebrows, ...
   ```

Never pass `--factory-startup` to Blender: the MPFB extension must load from the user profile.
Rendering uses Cycles on the Metal GPU (`--cpu` to force CPU).

## Commands (run from the repo root)

```sh
# one portrait (default output tools/characters/out/pilot_<seed>.png)
blender -b --python tools/characters/portraits/make_pilot.py -- --seed 7 --size 512
#   [--out x.png|x.webp] [--helmet auto|on|off] [--expression auto|neutral|slight_smile|determined]
#   [--zoom 1.8] [--yaw 90] (debug views) [--samples 96] [--transparent] [--traits t.json]
#   [--save-blend x.blend]

# seeds 1-8 at 512 px + contact sheet -> tools/characters/out/{pilot_N.png,sheet.png}
tools/characters/portraits/render_all.sh [seeds...]

# the old portrait pool, in pressure suits (the game's own come from fullbody/portraits.sh): seeds 1..64 at 192 px -> tools/characters/out/portraits/
#   pilot_<seed>.png + pilot_<seed>.webp (quality 82) + pool.json (traits per seed)
python3 tools/characters/portraits/render_pool.py [--count 64] [--size 192] [--hidpi] [--jobs 2]
```

The game's `pool.json` records, per seed: sex, age, ethnicity weights, skin, eye/hair colour, hair style, features, beard, marks,
expression and suit colour, for picking story pilots. A seed always produces the same pilot.

To change a pilot's face, edit their line in `people.py`, then run `fullbody/portraits.sh <seed>`, `fullbody/build_heads.sh <seed>` (the first
time without seeds) and `python3 portraits/pool.py`. After a change to `paint` or `landmarks`, delete `out/suits/painting.npz` first.

```sh
# full-body crew (needs gltfpack: npm i --prefix ~/.cache/crewtools gltfpack, or GLTFPACK=/path)
tools/characters/fullbody/build_crew.sh [pilot_m pilot_f medic deck_a deck_b patient]
blender -b --python tools/characters/fullbody/make_body.py -- --seed 7 --outfit deckcrew --out /tmp/x.glb
blender -b --python tools/characters/fullbody/render_preview.py -- --glb /tmp/x.glb --out /tmp/x.png
#   in the game: apps/web/src/crewAsset.ts (loadCrew / spawnCrew); dev viewer: /crew-viewer.html
```

## Notes

- Timings (M-series Mac, Metal GPU): ~4-5 s per 512 px portrait; the 64-seed 192 px pool takes ~2 min
  with `--jobs 2` and is ~320 KiB of WebP (~5 KiB each).

- `gear.py` is a library with a documented, stable API at the top of the file (`gear_spec`, `Body`,
  `build_suit_all`, `build_helmet`, `dress_pilot`, ...). Other pipelines import it; keep its
  signatures backward compatible.
- Face/body, gear and expression choices use independent RNG streams, so tweaking one does not
  reshuffle the others.
- Expressions come from MakeHuman's facial expression-unit targets shipped with MPFB
  (`data/targets/expression/units/<ethnicity>/`).

## Soldiers (ground missions)

```sh
tools/characters/soldier/build.sh             # -> apps/web/src/assets/soldier/{soldier_m,soldier_f,guns}.glb and fine/folds_{m,f}.webp, about 2.5 min
python3 tools/characters/soldier/surfaces.py  # -> the scanned cloth, webbing, leather and paint in fine/ (needs Pillow)
tools/characters/soldier/build.sh --preview   # and pictures of every class and clip in tools/characters/out/soldier/ (about 1.5 min)
blender -b --python tools/characters/soldier/build.py -- --sex male --out /tmp/x.glb --no-export --preview /tmp/pv --only close,run,low_l
#   in the game: apps/web/src/ground/soldierAsset.ts + trooper.ts; dev viewer: /soldier-viewer.html
```

- Portraits: `python3 tools/characters/soldier/portraits.py` renders everyone in its `CAST` to `apps/web/src/assets/soldiers/`, one picture for each
  class they can have. `portrait.py` makes one person: a portraits/make_pilot.py face on this armour, helmet off. A new name in the game's
  list needs an entry in `CAST`; until then the game shows initials.
- `base.py` makes the body with fullbody/make_body.py's helpers (loaded without its last line, `main()`; the crew is not affected),
  with the hands closed round a grip. The woman's body is moved onto the man's skeleton, so clips, helmets and kits are shared.
- `geo.py` has the building blocks. A `Limb` fits a smooth radius to the body round an axis; `plate` lays bevelled armour over it.
- `armour.py` has the pieces: `limbs`, `torso`, `helmet`, `pauldron`, and `kits` for the eight classes. `guns.py` has the guns, each with
  its muzzle and fore grip.
- `cloth.py` makes the undersuit: the cloth is cut a quarter too big and settles over the body, gathering wherever no armour holds it down. The
  large folds go into the body's mesh, the rest into a picture on its own UVs.
- `detail.py` lays bolts, seams, straps and buckles on whatever pieces are there, by dropping them from outside (`Lay`).
- `moves.py` has the clips. Poses are plain numbers (`STAND`, `AIM`, `KNEEL`...). The gun leads and the hands follow by IK; clips
  blend the numbers and then solve. Hiding clips have the cover straight ahead with its face 0.75 m away.
- `moment(...)` in `moves.py` makes a single action. Most (reloads, `draw`, `signal`, `alert`, `heal`) are only for the arms: the game lays them
  over whatever stance the soldier is in, adding how far the back and head move from the first frame. So author them from `STAND`, and
  check them crouched too; `up(...)` lifts the gun for those. `treat`, `plant` and `lift` take the whole body. `marks` (seconds) say when the
  magazine leaves the hand, the charge is set and so on; the game times props and effects by them.
- What hands hold for a moment (magazine, shell, drum, injector) and the charge are `PROPS` in `guns.py`, in `guns.glb` as `gun_<name>`.
- Meshes are named `<set>__<material>` (`kit_medic__accent`). Shading is in vertex colours: both together in red, for the plain
  look; how worn an edge is in green and how open to the light in blue, for the detailed one. The game paints each material by side and class.
  `sash` is the class colour in cloth, `web` webbing and packs.
- Extra bones: `gun` (in the right hand), and `pad_`, `elbow_` and `knee_`, which turn part-way with the joint they cover. `knee_` turns about a
  point above and before the joint, which keeps the cap on the leg as it folds.
- Slow loops are stored three times too fast to save keys; `rate` in the file's extras says how to play them.
