#!/bin/bash
# Linux-compatible version of PhoeniXServ loader

# Color output setup
_phoenixserv_msg() {
  [[ -z "$1" ]] && return 0
  local color="$1"
  shift

  case "$color" in
    red)    color="\033[31m" ;;
    green)  color="\033[32m" ;;
    cyan)   color="\033[36m" ;;
    *)      color="\033[0m"  ;;
  esac

  if (( $# == 0 )); then
    echo -e "${color}[PhoeniXServ]\033[0m"
  else
    echo -e "${color}[PhoeniXServ] ${*:1}\033[0m"
  fi
}

# SHA256 hash calculation
_phoenixserv_hash() {
  local file_hash
  if file_hash=$(sha256sum "$1" 2>/dev/null); then
    echo "${file_hash%% *}"
  else
    echo "invalid"
    return 1
  fi
}

# Path storage and reload logic
declare -a _phoenixserv_allowed_paths=()
_phoenixserv_config_hash=""

_phoenixserv_reload() {
  local config_file="$HOME/.config/PhoeniXServ/bin/.phoenixserv.dir"
  local -a valid_paths=()
  local new_hash dir_path clean_dir

  if [[ ! -f "$config_file" ]]; then
    _phoenixserv_allowed_paths=()
    return 0
  fi

  new_hash=$(_phoenixserv_hash "$config_file") || return 0

  [[ "$new_hash" == "$_phoenixserv_config_hash" ]] && return 0

  _phoenixserv_config_hash="$new_hash"

  while IFS= read -r dir_path || [[ -n "$dir_path" ]]; do
    dir_path="${dir_path//$'\r'/}"
    if [[ "$dir_path" =~ ^/ ]]; then
      clean_dir=$(realpath -m "$dir_path" 2>/dev/null)
      clean_dir="${clean_dir%%/}"
      valid_paths+=("$clean_dir")
    fi
  done < "$config_file"

  if (( ${#valid_paths[@]} == 0 )); then
    _phoenixserv_allowed_paths=()
  else
    _phoenixserv_allowed_paths=("${valid_paths[@]}")
  fi

  return 0
}

# Directory change hook
phoenixserv_autoload() {
  _phoenixserv_reload || return 0
  local current_path="$PWD" found=0

  for allow_path in "${_phoenixserv_allowed_paths[@]:-}"; do
    [[ "$allow_path" == "$current_path" ]] && { found=1; break; }
  done

  (( found )) || return 0

  if [[ -f ".phoenixserv" ]]; then
    _phoenixserv_msg cyan "Loading environment variables..."
    source ".phoenixserv" && _phoenixserv_msg green "✓ Load successful" || _phoenixserv_msg red "✗ Load failed"
  fi

  return 0
}

# Bash equivalent of zsh's chpwd hook
cd() {
  builtin cd "$@" && phoenixserv_autoload
}

# Initial load
phoenixserv_autoload
