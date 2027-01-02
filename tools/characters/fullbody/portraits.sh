#!/usr/bin/env bash
# Render the 64 pilots' portraits -> apps/web/src/assets/portraits/pilot_<seed>.webp, in the suits of the 3D pilots. About 5 minutes.
# Needs what build_fine.sh needs. The soldiers' are made by ../soldier/portraits.py.
#   tools/characters/fullbody/portraits.sh [seed ...]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
export HERE="$ROOT/tools/characters/fullbody" OUT="${OUT:-$ROOT/apps/web/src/assets/portraits}" SUITS="${SUITS:-$ROOT/tools/characters/out/suits}"
mkdir -p "$SUITS" "$OUT"
run() { L=$(mktemp); blender -b --python-exit-code 3 --python "$@" > "$L" 2>&1 || { tail -20 "$L"; exit 1; }; rm "$L"; }
for p in pilot_m pilot_f; do [ -f "$SUITS/$p.blend" ] || run "$HERE/fine.py" -- --id $p --out "$SUITS" --blend "$SUITS/$p.blend" --no-export; done
[ $# -gt 0 ] || set -- $(seq 1 64)
printf '%s\n' "$@" | xargs -P 3 -I{} sh -c 'L=$(mktemp); blender -b --python-exit-code 3 --python "$HERE/portrait.py" -- --seed {} --suits "$SUITS" --out "$OUT/pilot_{}.webp" > "$L" 2>&1 && grep -q "PILOT DONE" "$L" || { tail -20 "$L"; exit 255; }; rm "$L"'
