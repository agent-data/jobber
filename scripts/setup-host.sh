# Sourced by setup.sh after selecting the checkout, JOBBER_HOME and
# recovery trap. Share its stop and confirm helpers until the final exec.
. scripts/setup-runtime.sh
owner_path=$PATH
record_tools=$install_approved

case $(uname -s) in
  Darwin|Linux) ;;
  *) stop 'Use macOS or Linux. On Windows check wsl -l -v in PowerShell. If needed, run wsl --install as administrator, restart, then run setup in your WSL2 Linux terminal.' ;;
esac
runtime=reused
if ! select_runtime; then
  section 'Private Node.js and npm'
  echo 'Jobber needs Node.js 24 or later and npm.' >&2
  printf 'Your system tools will stay unchanged.\n\n' >&2
  bash scripts/setup-download.sh check >&2
  confirm 'Download private Node and npm?'
  printf '\nDownloading and verifying Node.js and npm…\n' >&2
  bash scripts/setup-download.sh install
  runtime=installed
  record_tools=yes
  export PATH="$JOBBER_HOME/node/bin:$PATH"
  check_runtime || stop 'Could not use the private Node and npm.'
fi
if [[ $runtime == reused ]]; then echo >&2; fi
printf '✓ Node.js %s and npm %s %s\n' "$node_info" "$npm_version" "$runtime" >&2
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
  printf '\nFor new terminals, append this line to the listed files.\n\n  %s\n\n' "$line" >&2
  printf '  %q\n' "${pending[@]}" >&2
  printf '\nUpdate these shell settings? [y/N] ' >&2
  if IFS= read -r answer && [[ $answer == [yY] || $answer == yes ]]; then
    for file in "${pending[@]}"; do
      if ! printf '\n%s\n' "$line" >> "$file"; then
        printf 'Could not update %q. Use the full command below.\n' "$file" >&2
        return
      fi
    done
    printf '\nOpen a new terminal and check command -v jobber.\n' >&2
  else
    printf '\nShell files unchanged. You can add the line above yourself.\n' >&2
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

if [[ $download == yes || $runtime == installed || ( -n $install_approved && ( -f .jobber-generated.json || -e .jobber-generated.json.lock || -L .jobber-generated.json.lock ) ) ]]; then
  artifacts=(select)
  if [[ $download == yes ]]; then artifacts+=(downloaded); fi
  if [[ $runtime == installed ]]; then artifacts+=(node); fi
  node scripts/generated-files.mjs "${artifacts[@]}"
fi

# npm ci clears node_modules. Check the direct dependencies and maintained
# Eve outputs before offering it. See docs/storage.md#installation.
packages=missing
if [[ -d node_modules ]]; then
  printf '\n' >&2
  if node scripts/setup-packages.mjs check; then
    packages=ready
  elif [[ $? != 2 ]]; then
    # Only an installed dependency failure can warrant replacement.
    exit 1
  fi
fi
if [[ $packages != ready ]]; then
  [[ -w . ]] || stop 'Use a writable Jobber checkout to install its packages.'
  [[ ! -L node_modules ]] || stop 'Check the linked node_modules. Setup leaves linked packages untouched.'
  if [[ -e node_modules ]]; then
    section 'Replace packages'
    echo 'npm ci replaces node_modules and runs package scripts.' >&2
    echo 'Stop Jobber and preserve any edits first.' >&2
    confirm 'Replace the existing packages?'
  elif [[ -z $install_approved ]]; then
    confirm 'Install base packages to open the wizard?'
  fi
  printf '\n' >&2
  node scripts/setup-packages.mjs install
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
    section 'Use jobber in this shell'
    echo '  export PATH="$PATH:$HOME/.local/bin"' >&2
    echo '  command -v jobber' >&2
    offer_command_path
  fi
elif [[ $JOBBER_ENTRY != jobber && ( -n $lookup || -e $entry || -L $entry ) ]]; then
  echo 'Another jobber command or file is present. Leaving it untouched.' >&2
fi
if [[ $JOBBER_ENTRY == jobber ]]; then
  printf '\n  Resume setup   jobber setup\n' >&2
else
  printf '\n  Resume setup\n    %q setup\n' "$JOBBER_ENTRY" >&2
fi
