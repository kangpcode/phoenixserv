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

PKG_BACKUP="$(mktemp)"
cp package.json "$PKG_BACKUP"
restore_package() {
  cp "$PKG_BACKUP" package.json
  rm -f "$PKG_BACKUP"
}
trap restore_package EXIT

{
  echo "Retro reconstruction build"
  echo "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "Base source: PhoeniXServ 1.3.6 (commit $(git rev-parse --short HEAD))"
  echo "These packages differ from 1.3.6 only in package metadata (version string)."
  echo
} > "$OUT_DIR/RETRO-NOTES.txt"

for version in "${VERSIONS[@]}"; do
  echo "==> Building ${version} (retro)"
  node -e '
    const fs = require("fs")
    const version = process.argv[1]
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"))
    pkg.version = version
    pkg.description = `PhoeniXServ ${version} (retro reconstruction of the 1.3.6 source tree)`
    fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n")
  ' "$version"

  corepack yarn build
  cp "$PKG_BACKUP" package.json

  src="$(ls -1t release/PhoeniXServ-${version}-*.deb 2>/dev/null | head -n1)"
  [[ -n "$src" && -f "$src" ]] || { echo "Package for ${version} not found" >&2; exit 1; }
  pkg="$OUT_DIR/PhoeniXServ-${version}-retro-amd64.deb"
  mv "$src" "$pkg"
  echo "${version}: $(du -h "$pkg" | cut -f1) $(sha256sum "$pkg" | cut -d' ' -f1)" >> "$OUT_DIR/RETRO-NOTES.txt"
done

echo "==> Done. Packages in ${OUT_DIR}/"
