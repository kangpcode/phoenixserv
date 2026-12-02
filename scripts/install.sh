#!/usr/bin/env bash
#
# PhoeniXServ installer (Debian / Ubuntu based distributions)
#
#   sudo ./scripts/install.sh                 # install the newest build in release/
#   sudo ./scripts/install.sh path/to.deb     # install a specific package
#   sudo ./scripts/install.sh --uninstall     # remove the application (keeps user data)
#   sudo ./scripts/install.sh --purge         # remove the application and ~/.config/PhoenixServ
#        ./scripts/install.sh --dry-run       # only print what would happen
#
set -euo pipefail

APP_NAME="PhoeniXServ"
BIN_NAME="phoenixserv"
INSTALL_DIR="/opt/PhoeniXServ"
PACKAGE_NAME="phoenixserv"
DATA_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/PhoenixServ"
DESKTOP_FILE="/usr/share/applications/phoenixserv.desktop"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

MODE="install"
DEB=""
DRY_RUN=0

usage() {
  sed -n '3,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help) usage ;;
    --uninstall) MODE="uninstall"; shift ;;
    --purge) MODE="purge"; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -*) echo "Unknown option: $1" >&2; usage ;;
    *) DEB="$1"; shift ;;
  esac
done

log() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

run() {
  if [[ $DRY_RUN -eq 1 ]]; then
    printf '    would run: %s\n' "$*"
  else
    "$@"
  fi
}

need_root() {
  if [[ $EUID -ne 0 ]]; then
    die "This step needs root. Re-run with sudo."
  fi
}

uninstall() {
  [[ $DRY_RUN -eq 1 ]] || need_root
  log "Removing $APP_NAME"
  if dpkg -s "$PACKAGE_NAME" >/dev/null 2>&1; then
    run dpkg --remove "$PACKAGE_NAME"
  else
    warn "Package '$PACKAGE_NAME' is not installed; removing leftover files instead."
    run rm -rf "$INSTALL_DIR"
    run rm -f "/usr/bin/$BIN_NAME" "$DESKTOP_FILE"
  fi
  run update-desktop-database /usr/share/applications || true
  log "Application removed."

  if [[ "$MODE" == "purge" ]]; then
    log "Deleting user data at $DATA_DIR"
    run rm -rf "$DATA_DIR"
  else
    log "User data kept at $DATA_DIR (use --purge to delete it)."
  fi
}

resolve_deb() {
  if [[ -n "$DEB" ]]; then
    [[ -f "$DEB" ]] || die "Package not found: $DEB"
    return
  fi
  local newest
  newest="$(ls -1t "$REPO_DIR"/release/"${APP_NAME}"-*.deb 2>/dev/null | head -n1 || true)"
  [[ -n "$newest" ]] || die "No package in $REPO_DIR/release. Build it first: yarn build"
  DEB="$newest"
}

install_app() {
  resolve_deb
  [[ $DRY_RUN -eq 1 ]] || need_root

  log "Package : $DEB"
  if command -v dpkg-deb >/dev/null 2>&1; then
    local pkg_ver arch
    pkg_ver="$(dpkg-deb -f "$DEB" Version)"
    arch="$(dpkg-deb -f "$DEB" Architecture)"
    log "Version : $pkg_ver ($arch)"
    [[ "$arch" == "$(dpkg --print-architecture)" ]] || \
      die "Package architecture '$arch' does not match this system."
  fi

  log "Installing (dpkg)"
  run dpkg -i "$DEB" || {
    warn "dpkg reported missing dependencies; resolving them."
    run apt-get install -f -y
  }

  command -v update-desktop-database >/dev/null 2>&1 && \
    run update-desktop-database /usr/share/applications || true

  if [[ $DRY_RUN -eq 0 ]]; then
    [[ -x "$INSTALL_DIR/$BIN_NAME" ]] || die "Installation failed: $INSTALL_DIR/$BIN_NAME is missing"
    log "Installed: $INSTALL_DIR/$BIN_NAME"
    log "Launcher : $BIN_NAME  (desktop entry: $DESKTOP_FILE)"
    log "Data dir : $DATA_DIR"
    log "Start the app with: $BIN_NAME"
    warn "The privileged helper is installed by the app on first launch (hosts file, ports < 1024)."
  fi
}

case "$MODE" in
  install) install_app ;;
  uninstall|purge) uninstall ;;
esac
