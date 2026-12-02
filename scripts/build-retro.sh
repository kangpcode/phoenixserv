#!/usr/bin/env bash
#
# Build retro reconstructions for versions that only ever existed as changelog
# entries. Each package is the current source tree stamped with an older version
# number, so it is NOT a historical build. Artifacts are named "*-retro-*" and
# land in release/retro/ with a checksum manifest.
#
#   ./scripts/build-retro.sh                 # all versions
#   ./scripts/build-retro.sh 1.2.0 1.3.2     # only these
#
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

ALL_VERSIONS=(1.2.0 1.2.1 1.3.0 1.3.1 1.3.2 1.3.3 1.3.4 1.3.5)
VERSIONS=("$@")
[[ ${#VERSIONS[@]} -eq 0 ]] && VERSIONS=("${ALL_VERSIONS[@]}")

OUT_DIR="release/retro"
mkdir -p "$OUT_DIR"

export PATH="$PWD/.bin:$PATH"
export NODE_OPTIONS="--max-old-space-size=8192"

echo "Retro reconstruction build" > "$OUT_DIR/RETRO-NOTES.txt"
echo "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$OUT_DIR/RETRO-NOTES.txt"
echo "Base source: PhoeniXServ 1.3.6 (commit $(git rev-parse --short HEAD))" >> "$OUT_DIR/RETRO-NOTES.txt"
echo "These packages differ from 1.3.6 only in package metadata (version string)." >> "$OUT_DIR/RETRO-NOTES.txt"
echo >> "$OUT_DIR/RETRO-NOTES.txt"

for version in "${VERSIONS[@]}"; do
  echo "==> Building ${version} (retro)"
  PHOENIX_RETRO_VERSION="$version" corepack yarn build

  src="$(ls -1 release/PhoeniXServ-${version}-retro-*.deb 2>/dev/null | head -n1)"
  [[ -n "$src" && -f "$src" ]] || { echo "Package for ${version} not found" >&2; exit 1; }
  mv "$src" "$OUT_DIR/"
  pkg="$OUT_DIR/$(basename "$src")"
  echo "${version}: $(du -h "$pkg" | cut -f1) $(sha256sum "$pkg" | cut -d' ' -f1)" >> "$OUT_DIR/RETRO-NOTES.txt"
done

echo "==> Done. Packages in ${OUT_DIR}/"
