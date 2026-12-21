#!/usr/bin/env bash
# Build the game's starter crew set (GLBs -> apps/web/src/assets/crew/) + preview sheets
# (-> tools/characters/out/fullbody/). Run from anywhere; needs `blender` (with MPFB) on PATH and
# gltfpack (`npm i --prefix ~/.cache/crewtools gltfpack`, or set GLTFPACK=/path/to/gltfpack).
#
#   tools/characters/fullbody/build_crew.sh            # all
#   tools/characters/fullbody/build_crew.sh medic      # just the named ids
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
OUT="$ROOT/apps/web/src/assets/crew"
PREV="$ROOT/tools/characters/out/fullbody"
WORK="$PREV/work"
mkdir -p "$OUT" "$PREV" "$WORK"

# id | make_body.py args
CREW=(
  "pilot_m|--seed 11 --sex male --outfit pilot --helmet off"
  "pilot_f|--seed 3 --sex female --outfit pilot --helmet on"
  "medic|--seed 21 --sex female --outfit medic --suit white"
  "deck_a|--seed 5 --sex male --outfit deckcrew --headwear cap"
  "deck_b|--seed 8 --outfit deckcrew --headwear headset"
  "patient|--seed 14 --sex male --outfit patient"
)

for entry in "${CREW[@]}"; do
  id="${entry%%|*}"
  a="${entry#*|}"
  if [ $# -gt 0 ] && [[ ! " $* " =~ " $id " ]]; then continue; fi
  echo "=== $id: $a"
  # shellcheck disable=SC2086
  blender -b --python "$ROOT/tools/characters/fullbody/make_body.py" -- $a --out "$OUT/$id.glb" \
    --debug-dir "$WORK" > "$WORK/$id.log" 2>&1 || { echo "FAILED, see $WORK/$id.log"; tail -20 "$WORK/$id.log"; exit 1; }
  grep -E "STATS|WROTE|WARN" "$WORK/$id.log" || true
  blender -b --python "$ROOT/tools/characters/fullbody/render_preview.py" -- --glb "$OUT/$id.glb" \
    --out "$PREV/$id.png" --h 640 > "$WORK/$id.preview.log" 2>&1 || { echo "preview FAILED"; tail -20 "$WORK/$id.preview.log"; }
done
ls -l "$OUT"
du -ch "$OUT"/*.glb | tail -1
