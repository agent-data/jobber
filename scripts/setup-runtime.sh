# Sourced by setup and the launcher with an absolute JOBBER_HOME.
# The three lines are directories, never shell input. See docs/storage.md#installation.
select_runtime() {
  local original=$PATH saved="$JOBBER_HOME/installation-tools" node_bin npm_bin uv_bin
  if [[ -f $saved ]]; then
    { IFS= read -r node_bin && IFS= read -r npm_bin && IFS= read -r uv_bin; } <"$saved" || return 1
    [[ $node_bin == /* && $npm_bin == /* && ( -z $uv_bin || $uv_bin == /* ) ]] || return 1
    export PATH="$node_bin:$npm_bin:${uv_bin:+$uv_bin:}$PATH"
    check_runtime "$1" && return 0
    export PATH="$original"
  fi
  check_runtime "$1" && return 0
  [[ -x $JOBBER_HOME/node/bin/node ]] || return 1
  export PATH="$JOBBER_HOME/node/bin:$PATH"
  check_runtime "$1"
}

check_runtime() {
  node_info=$(node -p 'if (+process.versions.node.split(".")[0] < 24) process.exit(1); process.version + " (" + process.arch + ") " + process.execPath' 2>/dev/null) || return 1
  if [[ $1 == node ]]; then return 0; fi
  npm_version=$(npm --version 2>/dev/null) && [[ $npm_version == [0-9]* ]]
}

# Reuse only this release’s locator. A renamed, edited or shadowed file
# never becomes the short command in setup or recovery hints.
select_entry() {
  export JOBBER_ENTRY="$app/scripts/jobber"
  if [[ -f $entry && -x $entry && ! -L $entry ]] && cmp -s "$entry" "$JOBBER_ENTRY"; then
    if [[ $lookup == /* && $lookup -ef $entry ]]; then
      export JOBBER_ENTRY=jobber
    else
      export JOBBER_ENTRY="$entry"
    fi
  fi
}

# Plain setup can repair Node or packages. Flags go straight to Jobber’s
# parser so structured setup and one-shot output stay free of prompts.
run_jobber() {
  local retry
  printf -v retry '%q setup' "$JOBBER_ENTRY"
  select_runtime node || stop 'Restore Node in your private terminal with' "$retry"
  if [[ $# == 0 || $1 == -* ]]; then set -- connect "$@"; fi
  case $1 in
    start|stop|status)
      [[ $# == 1 ]] || stop "Use $1 alone. No action taken." ;;
  esac
  exec node scripts/jobber.mjs "$@"
}
