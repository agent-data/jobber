# Sourced by setup.sh after selecting the checkout, JOBBER_HOME and
# recovery trap. Share its stop and confirm helpers until the final exec.
. scripts/setup-runtime.sh
owner_path=$PATH
record_tools=$install_approved

case $(uname -s) in
  Darwin|Linux) ;;
  *) stop 'Use macOS or Linux. On Windows check wsl -l -v in PowerShell. If needed, run wsl --install as administrator, restart, then run setup in your WSL2 Linux terminal.' ;;
esac
if ! select_runtime; then
  echo 'Jobber needs a working Node 24+ and npm. Private tools leave your system installation unchanged.' >&2
  bash scripts/setup-download.sh check >&2
  confirm 'Download private Node and npm?'
  bash scripts/setup-download.sh install
  record_tools=yes
  export PATH="$JOBBER_HOME/node/bin:$PATH"
  check_runtime || stop 'Could not use the private Node and npm.'
fi
printf 'Node %s\nnpm %s %s\n' "$node_info" "$npm_version" "$(type -P npm)" >&2
# Bash uses separate login and interactive files. Zsh reads .zshrc in
# both kinds of interactive shell. See docs/terminal.md#return-from-any-folder.
offer_command_path() {
  local shell_name file login_file answer
  local -a files pending
  local line='case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) export PATH="$PATH:$HOME/.local/bin" ;; esac'
  # Bash can invent SHELL for a process with no login-shell information.
  shell_name=$(printenv SHELL || true)
  case ${shell_name##*/} in
    bash)
      login_file="$HOME/.profile"
      for file in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do
        if [[ -e $file || -L $file ]]; then login_file=$file; break; fi
      done
      files=("$HOME/.bashrc" "$login_file") ;;
    zsh) files=("${ZDOTDIR:-$HOME}/.zshrc") ;;
    *) echo 'To keep this change, add the export to your interactive shell startup file.' >&2; return ;;
  esac
  pending=()
  for file in "${files[@]}"; do
    if [[ $file != /* || -L $file || ( -e $file && ( ! -f $file || ! -O $file || ! -r $file || ! -w $file ) ) ]]; then
      printf 'Check your shell configuration manually. Leaving %q unchanged.\n' "$file" >&2
      return
    fi
    if [[ -e $file ]] && grep -Fqx -- "$line" "$file"; then continue; fi
    pending+=("$file")
  done
  if [[ ${#pending[@]} == 0 ]]; then
    echo 'The PATH entry is already saved. Check command -v jobber in a new terminal.' >&2
    return
  fi
  printf 'To make jobber available in new terminals, append this line to the files below.\n  %s\n' "$line" >&2
  printf '  %q\n' "${pending[@]}" >&2
  printf 'Update these shell settings? [y/N] ' >&2
  if IFS= read -r answer && [[ $answer == [yY] || $answer == yes ]]; then
    for file in "${pending[@]}"; do
      if ! printf '\n%s\n' "$line" >> "$file"; then
        printf 'Could not update %q. Use the full command below.\n' "$file" >&2
        return
      fi
    done
    echo 'Open a new terminal and check command -v jobber.' >&2
  else
    echo 'Shell files unchanged. You can add the line above yourself.' >&2
  fi
}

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

# npm ci clears node_modules. Check the direct dependencies and maintained
# Eve outputs before offering it. See docs/storage.md#installation.
base_ready() {
  [[ -d node_modules ]] && npm ls --offline --depth=0 --include=dev >/dev/null 2>&1 &&
    node scripts/check-eve-patch.mjs >/dev/null 2>&1
}
if ! base_ready; then
  [[ -w . ]] || stop 'Use a writable Jobber checkout to install its packages.'
  [[ ! -L node_modules ]] || stop 'Check the linked node_modules. Setup leaves linked packages untouched.'
  echo 'npm ci installs the locked packages, runs installation scripts and applies the Eve patch.' >&2
  if [[ -e node_modules ]]; then
    echo 'Package checks failed. npm ci replaces node_modules. Stop Jobber and preserve any edits first.' >&2
    confirm 'Replace the existing packages?'
  elif [[ -z $install_approved ]]; then
    confirm 'Install base packages to open the wizard?'
  fi
  npm ci --include=dev --ignore-scripts=false --no-audit --no-fund >&2 ||
    stop 'Base installation failed. Check npm output, network and disk space.'
  base_ready || stop 'Check the installed packages and Eve patch before retrying.'
  echo 'Base packages and Eve patch verified.' >&2
  record_tools=yes
fi
if [[ $record_tools == yes ]]; then remember_runtime; fi
if [[ $offer == add ]]; then
  launcher=$(node scripts/install-command.mjs "$entry")
  [[ -n $launcher ]] || launcher=-
fi
# A shell edit is optional. Save the verified installation before asking.
if [[ $install_approved == yes ]]; then remember installed; fi
lookup=$(PATH="$owner_path" command -v jobber || true)
select_entry
if [[ $JOBBER_ENTRY == "$entry" && -z $lookup ]]; then
  # A return through the full launcher already works, even if the owner
  # previously declined a shell edit. Offer the change from setup.sh only.
  if [[ $offer != launcher ]]; then
    echo 'To enable jobber in this shell, run export PATH="$PATH:$HOME/.local/bin" and check command -v jobber.' >&2
    offer_command_path
  fi
elif [[ $JOBBER_ENTRY != jobber && ( -n $lookup || -e $entry || -L $entry ) ]]; then
  echo 'Another jobber command or file is present. Leaving it untouched.' >&2
fi
printf 'Return to setup later with\n%q setup\n' "$JOBBER_ENTRY" >&2
printf 'Check Jobber from any folder with\n%q status\n' "$JOBBER_ENTRY" >&2
