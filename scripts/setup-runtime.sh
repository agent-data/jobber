# Sourced by setup and the launcher with an absolute JOBBER_HOME.
# The three lines are directories, never shell input. See docs/storage.md#installation.
select_runtime() {
  local original=$PATH saved="$JOBBER_HOME/installation-tools" node_bin npm_bin uv_bin
  if [[ -f $saved ]]; then
    { IFS= read -r node_bin && IFS= read -r npm_bin && IFS= read -r uv_bin; } <"$saved" || return 1
    [[ $node_bin == /* && $npm_bin == /* && ( -z $uv_bin || $uv_bin == /* ) ]] || return 1
    export PATH="$node_bin:$npm_bin:${uv_bin:+$uv_bin:}$PATH"
  fi
  check_runtime && return 0
  export PATH="$original"
  check_runtime && return 0
  [[ -x $JOBBER_HOME/node/bin/node ]] || return 1
  export PATH="$JOBBER_HOME/node/bin:$PATH"
  check_runtime
}

check_runtime() {
  node_info=$(node -p 'if (+process.versions.node.split(".")[0] < 24) process.exit(1); process.version + " (" + process.arch + ") " + process.execPath' 2>/dev/null) &&
    npm_version=$(npm --version 2>/dev/null) && [[ $npm_version == [0-9]* ]]
}
