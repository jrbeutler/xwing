#!/usr/bin/env bash
# Build the ground missions' soldiers -> apps/web/src/assets/soldier/{soldier_m,soldier_f,guns}.glb. About 10 s.
# Needs `blender` (with MPFB) on PATH and gltfpack (npm i --prefix ~/.cache/crewtools gltfpack, or GLTFPACK=/path).
#   tools/characters/soldier/build.sh            # everything
#   tools/characters/soldier/build.sh --preview  # and pictures of every class and clip in tools/characters/out/soldier/
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
OUT="$ROOT/apps/web/src/assets/soldier"
LOG="$(mktemp -d)"
P=(); [ "${1:-}" = "--preview" ] && P=(--preview "$ROOT/tools/characters/out/soldier")
make() {
  blender -b --python-exit-code 3 --python "$ROOT/tools/characters/soldier/build.py" -- "$@" > "$LOG/log" 2>&1 || { tail -20 "$LOG/log"; exit 1; }
  grep -E "clip s\]|WROTE" "$LOG/log"
}
make --sex male --out "$OUT/soldier_m.glb" --guns "$OUT/guns.glb" ${P[@]+"${P[@]}"}
make --sex female --out "$OUT/soldier_f.glb"
ls -l "$OUT"
