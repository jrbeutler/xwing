#!/bin/sh
# Render pilots for the given seeds (default 1-8) at 512 px and build a contact sheet.
#   tools/characters/portraits/render_all.sh [seed ...]
# Env: OUT (default tools/characters/out), SIZE (default 512), EXTRA (extra make_pilot.py args).
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${OUT:-$HERE/../out}
SIZE=${SIZE:-512}
mkdir -p "$OUT"
SEEDS=${*:-1 2 3 4 5 6 7 8}
FILES=""
for i in $SEEDS; do
  # shellcheck disable=SC2086
  blender -b --python "$HERE/make_pilot.py" -- --seed "$i" --out "$OUT/pilot_$i.png" --size "$SIZE" $EXTRA 2>&1 \
    | grep -E "PILOT DONE|Traceback|Error" || true
  FILES="$FILES $OUT/pilot_$i.png"
done
# shellcheck disable=SC2086
blender -b --python "$HERE/make_sheet.py" -- "$OUT/sheet.png" $FILES 2>&1 | grep SHEET
