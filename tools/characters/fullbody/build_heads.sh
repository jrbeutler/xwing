#!/usr/bin/env bash
# Build the 64 pilots' own heads for the detailed crew -> apps/web/src/assets/crew/heads/. About 3 minutes. Who they are: ../portraits/people.py.
# After a change there, run this and portraits.sh (each takes the seeds to redo) and ../portraits/pool.py. Needs what build_fine.sh needs, but not gltfpack.
#   tools/characters/fullbody/build_heads.sh [seed ...]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
export HERE="$ROOT/tools/characters/fullbody" OUT="${OUT:-$ROOT/apps/web/src/assets/crew/heads}" SUITS="${SUITS:-$ROOT/tools/characters/out/suits}" PARTS="${PARTS:-$ROOT/tools/characters/out/heads}"
mkdir -p "$SUITS" "$PARTS" "$OUT"
run() { L=$(mktemp); blender -b --python-exit-code 3 --python "$@" > "$L" 2>&1 || { tail -20 "$L"; exit 1; }; rm "$L"; }
export -f run
for p in pilot_m pilot_f; do [ -f "$SUITS/$p.blend" ] || run "$HERE/fine.py" -- --id $p --out "$SUITS" --blend "$SUITS/$p.blend" --no-export; done
[ $# -gt 0 ] || set -- $(seq 1 64)
# The last one first: the others take which points are the head's from it. Then a few at a time.
run "$HERE/heads.py" -- --suits "$SUITS" --parts "$PARTS" 64
printf '%s\n' "$@" | { grep -vx 64 || true; } | xargs -r -P 3 -n 11 bash -c 'run "$HERE/heads.py" -- --suits "$SUITS" --parts "$PARTS" "$@"' _
run "$HERE/heads.py" -- --suits "$SUITS" --parts "$PARTS" --out "$OUT"
