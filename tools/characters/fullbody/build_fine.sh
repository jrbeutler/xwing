#!/usr/bin/env bash
# Build the detailed crew -> apps/web/src/assets/crew/fine/<id>.glb and <id>_{skin,face,folds}.webp. About a minute each, two at a time.
# Needs `blender` (with MPFB and its skins, hair, brows, lashes and eyes) on PATH and gltfpack (GLTFPACK=/path).
#   tools/characters/fullbody/build_fine.sh [pilot_m pilot_f admiral medic deck_a deck_b patient]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
export FINE="$ROOT/tools/characters/fullbody/fine.py" OUT="$ROOT/apps/web/src/assets/crew/fine"
mkdir -p "$OUT"
[ $# -gt 0 ] || set -- pilot_m pilot_f admiral medic deck_a deck_b patient
printf '%s\n' "$@" | xargs -P 2 -I{} sh -c 'L=$(mktemp); blender -b --python-exit-code 3 --python "$FINE" -- --id {} --out "$OUT" > "$L" 2>&1 || { tail -20 "$L"; exit 1; }; grep WROTE "$L"'
