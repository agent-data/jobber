#!/usr/bin/env bash
# Run an existing Jobber checkout in place. See docs/storage.md#installation.
set -e
unset CDPATH
umask 077
previous= saved= state= commit= download=
[[ -n $HOME ]] || { echo "Set HOME to your account directory before retrying." >&2; exit 1; }

stop() { printf '%s\n' "$@" >&2; exit 1; }
confirm() {
  if [[ $2 == command && $offer == pending ]]; then
    printf 'Yes also adds the jobber command at %s. Type s to continue without it.\n' "$entry" >&2
    printf '%s [y/s/N] ' "$1" >&2
    IFS= read -r answer || stop 'Setup stopped.'
    case $answer in
      [yY]|yes) offer=add ;;
      [sS]) offer=skip ;;
      *) stop 'Setup stopped.' ;;
    esac
    return
  fi
  printf '%s [y/N] ' "$1" >&2
  IFS= read -r answer && [[ $answer == [yY] || $answer == yes ]] || stop 'Setup stopped.'
}

# Resolve the existing parent before creating anything. A missing mount
# must not turn a selected external path into a new folder on this disk.
folder() {
  local path=$1 parent
  [[ $path != *$'\n'* ]] || stop 'Use a directory name without line breaks.'
  [[ $path == /* ]] || path="$PWD/$path"
  if [[ -d $path ]]; then
    (cd -P -- "$path" && pwd)
  else
    parent=$(cd -P -- "$(dirname -- "$path")" && pwd) ||
      stop "Check the drive and parent directory for $path."
    printf '%s/%s\n' "${parent%/}" "$(basename -- "$path")"
  fi
}

# Match the ownership and permission checks in scripts/setup-credentials.mjs
# before writing even a location record. See docs/storage.md#private-input.
check_private() {
  local mode
  [[ -e $1 || -L $1 ]] || return 0
  case $OSTYPE in
    darwin*) mode=$(stat -f %Lp "$1") ;;
    *) mode=$(stat -c %a "$1") ;;
  esac
  [[ -d $1 && -O $1 && ! -L $1 && $mode == *00 ]] ||
    stop "Use a private directory (700) owned by your account at $1."
}

is_jobber() {
  [[ -f $1/agent/agent.ts && -f $1/scripts/jobber.mjs && -f $1/package-lock.json ]] &&
    grep -Eq '"name"[[:space:]]*:[[:space:]]*"jobber"' "$1/package.json"
}

install() (
  stage=$(mktemp -d "$(dirname -- "$app")/.jobber-install.XXXXXXXX") ||
    stop "Check the drive and write access for $app. Retry with" "$retry_download"
  trap 'rm -rf -- "$stage"; printf "Download unfinished. Retry in a private terminal with\\n%s\\n" "$retry_download" >&2' EXIT
  git init -q "$stage"
  git -C "$stage" fetch -q --depth=1 --no-tags https://github.com/agent-data/jobber.git "$commit"
  git -C "$stage" checkout -q --detach "$commit"
  is_jobber "$stage" && [[ -f $stage/setup.sh && -f $stage/scripts/setup-host.sh ]] ||
    stop 'The selected version is missing Jobber files. Setup stopped.'
  [[ ! -e $app && ! -L $app ]] || stop "The destination changed. Check $app before retrying."
  mv "$stage" "$app"
  trap - EXIT
)

# Persist the target before the transfer. Only an unfinished download
# can be retried into a missing folder. A lost drive is a different case.
remember() (
  temp=$(mktemp "$base/.installation.XXXXXXXX")
  trap 'rm -f -- "$temp"' EXIT
  printf '%s\n%s\n%s\n' "$app" "$home" "$1" > "$temp"
  mv "$temp" "$record"
  trap - EXIT
)

check_private "$HOME/.jobber"
base=$(folder "$HOME/.jobber")
record="$base/installation"
if [[ -e $record || -L $record ]]; then
  [[ -f $record && -O $record && ! -L $record ]] &&
    { IFS= read -r previous && IFS= read -r saved && IFS= read -r state; } < "$record" &&
    [[ $previous == /* && $saved == /* && ( $state == installed || $state == downloading ) ]] ||
    stop "Check the installation paths in $record before retrying."
fi
if [[ $1 == --jobber ]]; then
  [[ $state == installed ]] || stop 'Finish installing Jobber with the original install command.'
  export JOBBER_HOME="$saved"
fi
home=${JOBBER_HOME-"${saved:-$base}"}
[[ -n $home ]] || stop 'JOBBER_HOME must name a directory.'
[[ $home == /* ]] || home="$PWD/$home"
# A failed transfer has no setup.sh yet. Check the remembered locations
# before asking to download again, without recreating a missing parent.
if [[ $1 == --download && $state == downloading ]]; then
  if [[ ! -d $saved || ! -d $(dirname -- "$previous") ]]; then
    stop "Reconnect the drive for $previous and $saved, then retry with" "$3"
  fi
fi
if [[ $home == "$saved" && ! -d $saved ]]; then
  # The launcher always uses the recorded home. Reselect with the checkout
  # directly. Quoting the missing path keeps an unchanged retry harmless.
  # https://www.gnu.org/software/bash/manual/html_node/Bash-Builtins.html#index-printf
  script="$previous/setup.sh"
  if [[ ! -f $script ]]; then
    echo 'Also locate the existing Jobber checkout and open its folder first.' >&2
    script=setup.sh
  fi
  printf -v retry 'JOBBER_HOME=%q bash %q' "$saved" "$script"
  stop "The private home is unavailable at $saved." \
       'Reconnect the drive. If the folder moved, replace the old JOBBER_HOME path below with its existing location.' \
       "$retry"
fi
check_private "$home"
home=$(folder "$home")
if [[ $1 == --download && $2 =~ ^[a-f0-9]{40}$ ]]; then
  commit=$2
  retry_download=$3
  app=${previous:-"$home/app"}
  if [[ -z $previous ]]; then
    printf 'Application folder [%s] (Enter to accept or type another path) ' "$app" >&2
    IFS= read -r choice || stop 'Setup stopped.'
    if [[ -n $choice ]]; then app=$(folder "$choice"); fi
  fi
else
  app=$(cd -P -- "$(dirname -- "$0")" && pwd)
fi
for dir in "$home" "$base"; do
  [[ $dir != "$app" && $dir != "$app/"* ]] || stop 'Keep the private home outside the application directory.'
done

# Inspect the owner's PATH before changing directories or selecting private tools.
entry="$HOME/.local/bin/jobber"
lookup=$(command -v jobber || true)
offer=skip
if [[ ! -e $entry && ! -L $entry && -z $lookup ]]; then offer=pending; fi
if [[ $1 == --jobber ]]; then
  [[ $app == "$previous" && $home == "$saved" ]] && is_jobber "$app" ||
    stop "Check the selected application and private home in $record."
  # An existing launcher already knows the owner's choice of command.
  offer=launcher
  shift
  if [[ $# != 1 || $1 != setup ]]; then
    cd -- "$app"
    . scripts/setup-runtime.sh
    select_entry
    run_jobber "$@"
  fi
fi

if [[ -n $previous && ( $app != "$previous" || $home != "$saved" ) ]]; then
  printf 'Remembered application   %s\nRemembered private home  %s\n' "$previous" "$saved" >&2
  echo 'Continuing will remember the new selection. It will not move your files.' >&2
fi
printf 'Application   %s\nPrivate home  %s\n' "$app" "$home" >&2
printf -v retry 'JOBBER_HOME=%q bash %q' "$home" "$app/setup.sh"
[[ -t 0 && -t 2 ]] || stop 'Run this command in a private terminal.' "$retry"
if [[ -n $commit && ! -e $app && ! -L $app && ( -z $previous || $state == downloading ) ]]; then
  if [[ -e $home/config.json || -e $home/.env || -d $home/workflow ]]; then
    stop 'Jobber already has private files. Repeat the command and enter your existing application folder.'
  fi
  confirm "Download Jobber $commit into this folder?"
  download=yes
elif ! is_jobber "$app"; then
  stop "Check $app or run bash setup.sh in your existing Jobber folder."
elif [[ -n $previous && ( $app != "$previous" || $home != "$saved" ) ]] ||
     [[ -z $previous && -n $commit ]]; then
  [[ -f $app/scripts/jobber ]] || offer=skip
  confirm 'Continue with this installation?' command
fi
mkdir -p "$base" "$home"
if [[ $download == yes ]]; then
  remember downloading
  install
fi
remember installed
cd -- "$app"
export JOBBER_HOME="$home"
trap 'printf "\nApplication ready. Resume setup from any folder with\n%s\n" "$retry" >&2' EXIT
if [[ -f scripts/setup-host.sh ]]; then
  # Its final exec replaces this shell. Only Jobber prints the next action
  # after handoff. Until then, the EXIT trap covers failed prerequisites.
  . scripts/setup-host.sh
else
  # Existing previews before setup.sh already have the setup dispatcher.
  printf -v retry '(cd %q && JOBBER_HOME=%q node scripts/jobber.mjs setup)' "$app" "$home"
  node scripts/jobber.mjs setup
fi
trap - EXIT
