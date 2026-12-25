# Sourced by setup.sh after selecting the checkout, JOBBER_HOME and
# recovery trap. Share its stop and confirm helpers until the final exec.
. scripts/setup-runtime.sh
owner_path=$PATH

case $(uname -s) in
  Darwin|Linux) ;;
  *) stop 'Use macOS or Linux. On Windows check wsl -l -v in PowerShell. If needed, run wsl --install as administrator, restart, then run setup in your WSL2 Linux terminal.' ;;
esac
if ! select_runtime; then
  echo 'Jobber needs a working Node 24+ and npm. System tools and shell settings stay unchanged.' >&2
  bash scripts/setup-download.sh check >&2
  confirm 'Download private Node and npm?'
  bash scripts/setup-download.sh install
  export PATH="$JOBBER_HOME/node/bin:$PATH"
  check_runtime || stop 'Could not use the private Node and npm.'
fi
printf 'Node %s\nnpm %s %s\n' "$node_info" "$npm_version" "$(type -P npm)" >&2
# Preserve the actual tool directories, not the owner's entire PATH.
remember_runtime() (
  local temp tool path
  temp=$(mktemp "$JOBBER_HOME/.tools.XXXXXXXX")
  trap 'rm -f -- "$temp"' EXIT
  for tool in node npm uv; do
    path=$(type -P "$tool" || true)
    if [[ -n $path ]]; then
      path=$(cd -P -- "$(dirname -- "$path")" && pwd)
      [[ $path != *$'\n'* && $path != *:* ]] || exit 1
    fi
    printf '%s\n' "$path"
  done >"$temp"
  mv "$temp" "$JOBBER_HOME/installation-tools"
)
remember_runtime

# npm ci clears node_modules. Check the direct dependencies and maintained
# Eve outputs before offering it. See docs/storage.md#installation.
base_ready() {
  [[ -d node_modules ]] && npm ls --offline --depth=0 --include=dev >/dev/null 2>&1 &&
    node scripts/check-eve-patch.mjs >/dev/null 2>&1
}
if ! base_ready; then
  [[ -w . ]] || stop 'Use a writable Jobber checkout to install its packages.'
  [[ ! -L node_modules ]] || stop 'Check the linked node_modules. Setup leaves linked packages untouched.'
  if [[ -e node_modules ]]; then
    echo 'Package checks failed. npm ci replaces node_modules. Stop Jobber and preserve any edits first.' >&2
  fi
  echo 'npm ci downloads the locked packages here, runs installation scripts and applies the Eve patch.' >&2
  confirm 'Install base packages to open the wizard?' command
  npm ci --include=dev --ignore-scripts=false --no-audit --no-fund >&2 ||
    stop 'Base installation failed. Check npm output, network and disk space.'
  base_ready || stop 'Check the installed packages and Eve patch before retrying.'
  echo 'Base packages and Eve patch verified.' >&2
fi
export JOBBER_ENTRY="$app/scripts/jobber"
if [[ $offer == pending ]]; then
  printf 'Add the jobber command at %s for this account? [y/N] ' "$entry" >&2
  if IFS= read -r answer && [[ $answer == [yY] || $answer == yes ]]; then
    offer=add
  fi
fi
if [[ $offer == add ]]; then
  node scripts/install-command.mjs "$entry" || echo 'Could not add the jobber command. Using the checkout instead.' >&2
fi
if [[ -f $entry && -x $entry ]] && cmp -s "$entry" "$JOBBER_ENTRY"; then
  lookup=$(PATH="$owner_path" command -v jobber || true)
  if [[ $lookup == /* && $lookup -ef $entry ]]; then
    export JOBBER_ENTRY=jobber
  else
    export JOBBER_ENTRY="$entry"
    if [[ -z $lookup ]]; then
      echo 'To enable jobber in this shell, run export PATH="$PATH:$HOME/.local/bin" and check command -v jobber.' >&2
    fi
  fi
elif [[ -n $lookup || -e $entry || -L $entry ]]; then
  echo 'Another jobber command or file is present. Leaving it untouched.' >&2
fi
printf 'Check Jobber from any folder with\n%q status\n' "$JOBBER_ENTRY" >&2
exec node scripts/jobber.mjs setup
