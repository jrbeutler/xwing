#!/usr/bin/env bash
# Build what bolts on -> apps/web/src/assets/attachments/{gear,modules,kit}.glb. Several minutes: the textures are baked on the CPU.
# Needs `blender` on PATH, or a Python with Blender's own package (pip install bpy==5.3.1) given as PY=/path/to/python,
# and gltfpack (npm i --prefix ~/.cache/crewtools gltfpack, or GLTFPACK=/path).
#   tools/attachments/build.sh                    # all three
#   SIZE=640 tools/attachments/build.sh gear      # one of them, with small textures: a quick look while changing a shape
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/apps/web/src/assets/attachments"
GLTFPACK="${GLTFPACK:-$HOME/.cache/crewtools/node_modules/.bin/gltfpack}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"
[ $# -gt 0 ] || set -- gear modules kit
for s in "$@"; do
  size="${SIZE:-$([ "$s" = kit ] && echo 1024 || echo 1536)}"
  args=(--set "$s" --out "$TMP/$s.glb" --size "$size")
  if [ -n "${PY:-}" ]; then run=("$PY" "$ROOT/tools/attachments/build.py" "${args[@]}"); else run=(blender -b --python-exit-code 3 --python "$ROOT/tools/attachments/build.py" -- "${args[@]}"); fi
  "${run[@]}" > "$TMP/log" 2>&1 || { tail -20 "$TMP/log"; exit 1; }
  grep -E "PIECES|ATLAS" "$TMP/log"
  "$GLTFPACK" -i "$TMP/$s.glb" -o "$OUT/$s.glb" -cc -kn -km -vt 14 -vp 15
done
ls -l "$OUT"
