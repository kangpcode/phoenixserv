autoload -Uz colors && colors

_phoenixserv_allowed_paths=()
_phoenixserv_config_hash=""

_phoenixserv_msg() {
  [[ -z "$1" ]] && return
  local color="$1"
  shift

  if (( $# == 0 )); then
    print -P "%F{$color}[PhoeniXServ]%f"
  else
    print -P "%F{$color}[PhoeniXServ] ${*:1}%f"
  fi
}

_phoenixserv_hash() {
  local hash
  if hash=$(shasum -a 256 "$1" 2>/dev/null); then
    echo ${hash%% *}
  else
    echo "invalid"
    return 1
  fi
}

_phoenixserv_reload() {
  local config_file
  local -a valid_paths
  local new_hash dir_path clean_dir

    if [[ -f "$HOME/Library/PhoeniXServ/bin/.phoenixserv.dir" ]]; then
      config_file="$HOME/Library/PhoeniXServ/bin/.phoenixserv.dir"
    elif [[ -f "$HOME/Library/PhpWebStudy/bin/.phoenixserv.dir" ]]; then
      config_file="$HOME/Library/PhpWebStudy/bin/.phoenixserv.dir"
    else
      return 1
    fi

  new_hash=$(_phoenixserv_hash "$config_file") || return

  [[ "$new_hash" == "$_phoenixserv_config_hash" ]] && return

  _phoenixserv_allowed_paths=()
  _phoenixserv_config_hash="$new_hash"

  if [[ -f "$config_file" ]]; then
    while IFS= read -r dir_path || [[ -n "$dir_path" ]]; do
      dir_path="${dir_path//$'\r'/}"
      if [[ "$dir_path" =~ ^/ ]]; then
        clean_dir="${dir_path:A}"
        clean_dir="${clean_dir%%/}"
        valid_paths+=("$clean_dir")
      fi
    done < "$config_file"
  else
    return 1
  fi

  _phoenixserv_allowed_paths=("${valid_paths[@]}")
}

phoenixserv_autoload() {
  _phoenixserv_reload || return
  local current_path="${PWD}" found=0
  for allow_path in "${_phoenixserv_allowed_paths[@]}"; do
    [[ "$allow_path" == "$current_path" ]] && { found=1; break; }
  done
  (( found )) || return

  if [[ -f ".phoenixserv" ]]; then
    _phoenixserv_msg cyan "Loading environment variables..."
    source ".phoenixserv" && _phoenixserv_msg green "✓ Load successful" || _phoenixserv_msg red "✗ Load failed"
  fi
}

autoload -Uz add-zsh-hook
add-zsh-hook chpwd phoenixserv_autoload

phoenixserv_autoload
