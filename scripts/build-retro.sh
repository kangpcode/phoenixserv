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

ALL_VERSIONS=(1.1.0 1.2.0 1.2.1 1.3.0 1.3.1 1.3.2 1.3.3 1.3.4 1.3.5 1.3.6 2.0.0 2.1.0)
VERSIONS=("$@")
[[ ${#VERSIONS[@]} -eq 0 ]] && VERSIONS=("${ALL_VERSIONS[@]}")

UNAME_S="$(uname -s)"
UNAME_M="$(uname -m)"
ARCH_LABEL="${PHOENIXSERV_MAC_BUILD_ARCH:-}"
if [[ -z "$ARCH_LABEL" ]]; then
  if [[ "$UNAME_M" == "arm64" || "$UNAME_M" == "aarch64" ]]; then
    ARCH_LABEL="arm64"
  else
    ARCH_LABEL="x64"
  fi
fi

PLATFORM_TAG="linux-${ARCH_LABEL}"
if [[ "$UNAME_S" == "Darwin" ]]; then
  PLATFORM_TAG="macos-${ARCH_LABEL}"
elif [[ "$UNAME_S" == MINGW* || "$UNAME_S" == MSYS* || "$UNAME_S" == CYGWIN* || "${OS:-}" == "Windows_NT" ]]; then
  PLATFORM_TAG="windows-${ARCH_LABEL}"
fi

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

BASE_VERSION="$(node -p "require('./package.json').version")"
NOTES_FILE="$OUT_DIR/RETRO-NOTES-${PLATFORM_TAG}.txt"
{
  echo "Retro reconstruction build (${PLATFORM_TAG})"
  echo "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "Base source: PhoeniXServ ${BASE_VERSION} (commit $(git rev-parse --short HEAD))"
  echo "These packages differ from ${BASE_VERSION} only in package metadata (version string)."
  echo
} > "$NOTES_FILE"

for version in "${VERSIONS[@]}"; do
  echo "==> Building ${version} (retro, ${PLATFORM_TAG})"
  node -e '
    const fs = require("fs")
    const version = process.argv[1]
    const baseVersion = process.argv[2]
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"))
    pkg.version = version
    pkg.description = `PhoeniXServ ${version} (retro reconstruction of the ${baseVersion} source tree)`
    fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n")
  ' "$version" "$BASE_VERSION"

  corepack yarn build
  cp "$PKG_BACKUP" package.json

  shopt -s nullglob
  candidates=(
    release/PhoeniXServ-"${version}"-*.deb
    release/PhoeniXServ-"${version}"-*.rpm
    release/PhoeniXServ-"${version}"-*.AppImage
    release/PhoeniXServ-Setup-"${version}"*.exe
    release/PhoeniXServ-Portable-"${version}"*.exe
    release/PhoeniXServ-"${version}"-mac-*.dmg
    release/PhoeniXServ-"${version}"-mac-*.zip
  )
  shopt -u nullglob

  matched=()
  for f in "${candidates[@]}"; do
    [ -e "$f" ] && matched+=("$f")
  done

  if [[ ${#matched[@]} -eq 0 ]]; then
    echo "Package for ${version} (${PLATFORM_TAG}) not found" >&2
    exit 1
  fi

  for src in "${matched[@]}"; do
    base="$(basename "$src")"
    retro_name="${base/${version}/${version}-retro}"
    if [[ "$retro_name" == *"-x64.deb" ]]; then
      retro_name="${retro_name/-x64.deb/-amd64.deb}"
    fi
    dest="$OUT_DIR/$retro_name"
    mv "$src" "$dest"
    if command -v sha256sum >/dev/null 2>&1; then
      hash="$(sha256sum "$dest" | cut -d' ' -f1)"
    else
      hash="$(shasum -a 256 "$dest" | cut -d' ' -f1)"
    fi
    echo "${version} (${retro_name}): $(du -h "$dest" | cut -f1) ${hash}" >> "$NOTES_FILE"
  done
done

if [[ "$PLATFORM_TAG" == "linux-x64" ]]; then
  cp "$NOTES_FILE" "$OUT_DIR/RETRO-NOTES.txt"
fi

echo "==> Done. Packages in ${OUT_DIR}/"
