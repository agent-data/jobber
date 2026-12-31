#!/usr/bin/env bash
# Run an existing Jobber checkout in place. See docs/storage.md#installation.
set -e
if [[ $1 == --help || $1 == -h ]]; then
  echo 'Run bash setup.sh in this checkout to review installation and open setup.'
  echo 'jobber setup    Review or finish setup.'
  echo 'jobber start    Start Jobber and resume background work.'
  echo 'jobber stop     Stop Jobber and its background work.'
  echo 'jobber status   Check services and scheduled work.'
  echo 'jobber uninstall   Review removal. Keep or erase local data.'
  echo 'If the command is unavailable, use the full path setup prints instead.'
  exit 0
fi
unset CDPATH
umask 077
previous= saved= state= commit= download= acquisition=- launcher=- retained_revision=
[[ -n $HOME ]] || { echo "Set HOME to your account directory before retrying." >&2; exit 1; }

section() {
  local width=55 rule=
  setup_columns=$COLUMNS
  if [[ -z $setup_columns ]]; then
    setup_columns=$(stty size 2>/dev/null || true)
    setup_columns=${setup_columns##* }
  fi
  [[ $setup_columns =~ ^[1-9][0-9]{0,3}$ ]] || setup_columns=80
  if (( setup_columns <= 55 )); then width=$((setup_columns - 1)); fi
  if (( width > ${#1} + 4 )); then printf -v rule '%*s' "$((width - ${#1} - 4))" ''; fi
  printf '\n── %s %s\n\n' "$1" "${rule// /─}" >&2
}

# Use the section's width before Node is available. Never split a path
# or an escaped command into multiple lines of shell input.
show_location() {
  if (( 17 + ${#2} > setup_columns )); then
    printf '  %s\n    %s\n' "$1" "$2" >&2
  else
    printf '  %-15s%s\n' "$1" "$2" >&2
  fi
}

stop() { printf '%s\n' "$@" >&2; exit 1; }
confirm() {
  printf '\n%s [y/N] ' "$1" >&2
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
  if [[ $2 == file ]]; then
    [[ -f $1 && -O $1 && ! -L $1 && $mode == *00 ]] ||
      stop "Use a private file (600) owned by your account at $1."
  else
    [[ -d $1 && -O $1 && ! -L $1 && $mode == *00 ]] ||
      stop "Use a private directory (700) owned by your account at $1."
  fi
}

is_jobber() {
  [[ -f $1/agent/agent.ts && -f $1/scripts/jobber.mjs && -f $1/package-lock.json ]] &&
    grep -Eq '"name"[[:space:]]*:[[:space:]]*"jobber"' "$1/package.json"
}

# A new download can use another directory or an existing checkout.
# A completed checkout never becomes a download if its drive goes away.
inspect_target() {
  local dir
  for dir in "$home" "$base"; do
    [[ $dir != "$app" && $dir != "$app/"* ]] || stop 'Keep the private home outside the application directory.'
  done
  download=
  if [[ $state == retained-* && $acquisition == "download "* ]]; then
    download=yes
  elif [[ -n $commit && ! -e $app && ! -L $app && ( -z $state || $state == downloading* ) ]]; then
    if [[ -e $home/config.json || -e $home/.env || -d $home/workflow ]]; then
      stop 'Jobber already has private files. Run bash setup.sh in your existing Jobber folder.'
    fi
    download=yes
  elif ! is_jobber "$app"; then
    stop "Check $app. Reconnect the drive or run bash setup.sh in your existing Jobber folder."
  elif [[ ! -f $app/setup.sh || ! -f $app/scripts/setup-host.sh || ! -x $app/scripts/jobber ]]; then
    stop "This checkout lacks the current installer. Follow the instructions in $app/README.md."
  elif [[ -n $commit && $(<"$app/setup.sh") != "$BASH_EXECUTION_STRING" ]]; then
    # An earlier checkout owns its own installer and record format.
    printf -v retry 'JOBBER_HOME=%q bash %q' "$home" "$app/setup.sh"
    stop "This checkout has its own version of setup. Review it, then run" "$retry"
  fi
}

read_choice() {
  printf '\nChoose a number: ' >&2
  IFS= read -r choice || stop 'Setup cancelled.'
}

# Keep both locations and the command choice in memory until Install.
# Replacing existing packages needs separate approval (docs/storage.md).
review_install() {
  local change action choice command folders=
  if [[ -n $commit && -z $previous ]]; then folders=yes; fi
  while :; do
    change=
    command="$app/scripts/jobber"
    case $offer in
      add) command=$entry; change='Skip adding the jobber command' ;;
      skip) change='Add the jobber command' ;;
      occupied) command="$command (existing command untouched)" ;;
    esac
    action=$change
    if [[ $folders == yes ]]; then
      action='Choose another folder'
      if [[ $offer == add ]]; then action="$action or skip adding the jobber command"; fi
      if [[ $offer == skip ]]; then action="$action or add the jobber command"; fi
    fi
    section 'Install Jobber'
    show_location 'Application' "$app"
    show_location 'Personal data' "$home"
    show_location 'Command' "$command"
    echo >&2
    if [[ $download == yes ]]; then
      echo 'Jobber will download the app and run its package scripts.' >&2
    else
      echo 'Jobber will run its package scripts if needed.' >&2
    fi
    if [[ $state == retained-* ]]; then
      if [[ $retained_revision =~ ^[a-f0-9]{40}$ ]]; then
        printf '\nPrevious installation   %s\n' "$retained_revision" >&2
        if [[ $download == yes && $retained_revision != "$commit" ]]; then
          echo 'This download is a different revision. Changing Eve versions can prevent session resume.' >&2
        fi
      fi
      printf '\n  1  Install Jobber with saved data\n  2  Cancel\n' >&2
      read_choice
      case $choice in
        1) return ;;
        2) stop 'Setup cancelled.' ;;
        *) continue ;;
      esac
    fi
    printf '\n  1  Install\n' >&2
    if [[ -n $action ]]; then
      printf '  2  %s\n  3  Cancel\n' "$action" >&2
    else
      echo '  2  Cancel' >&2
    fi
    read_choice
    case $choice in
      1) return ;;
      2) [[ -n $action ]] || stop 'Setup cancelled.' ;;
      3) stop 'Setup cancelled.' ;;
      *) continue ;;
    esac

    if [[ $folders == yes ]]; then
      choice=1
      if [[ -n $change ]]; then
        printf '\n  1  Choose another folder\n  2  %s\n  3  Back\n' "$change" >&2
        read_choice
      fi
      if [[ $choice == 1 ]]; then
        printf '\nNew folder or existing checkout (Enter to go back): ' >&2
        IFS= read -r choice || stop 'Setup cancelled.'
        if [[ -n $choice ]]; then
          app=$(folder "$choice")
          inspect_target
        fi
        continue
      fi
      [[ $choice == 2 ]] || continue
    fi
    if [[ $offer == add ]]; then offer=skip; else offer=add; fi
  done
}

# Paths and Git revisions alone cannot identify the folder we created.
# stat and Node's bigint lstat agree on these decimal fields (docs/storage.md).
identity() {
  case $OSTYPE in
    darwin*) stat -f '%d:%i' "$1" ;;
    *) stat -c '%d:%i' "$1" ;;
  esac
}

# Mirror scripts/login.mjs before private Node is available. Use the device
# fallback only when the original host could not supply a volume UUID.
retained_identity() {
  local pair device uuid
  pair=$(identity "$1") || return 1
  if [[ $2 =~ ^[0-9]+:[0-9]+$ ]]; then
    [[ $pair == "$2" ]]
    return
  fi
  case $OSTYPE in
    darwin*)
      device=$(/bin/df -P "$1") || return 1
      device=${device##*$'\n'}
      uuid=$(/usr/sbin/diskutil info -plist "${device%% *}" | /usr/bin/plutil -extract VolumeUUID raw -o - -) || return 1 ;;
    *) uuid=$(/usr/bin/findmnt --noheadings --raw --output UUID --target "$1") || return 1 ;;
  esac
  [[ -n $uuid && $uuid:${pair#*:} == "$2" ]]
}

# Only a completed keep-data removal can permit an absent application
# beside existing private data. Never recreate a missing drive or checkout.
check_retained() {
  local source="$previous"
  if [[ $acquisition == "download "* ]]; then
    source=$(dirname -- "$previous")
    [[ -n $commit && ! -e $previous && ! -L $previous ]] ||
      stop "Check $previous and use the original download command to reinstall."
  elif [[ $acquisition != "checkout "* ]]; then
    stop "Check the retained installation record in $record."
  fi
  [[ $home == "$saved" && $app == "$previous" && -d $home && -d $source &&
     $(folder "$source") == "$source" && $(identity "$record") == "$reviewed" ]] &&
     retained_identity "$source" "${acquisition#* }" && retained_identity "$home" "$launcher" ||
    stop "Reconnect the original drive and check $previous and $saved before reinstalling." \
         "If either identity changed, inspect $record before any manual changes."
}

install() {
  local staged
  stage=$(mktemp -d "$(dirname -- "$app")/.jobber-install.XXXXXXXX") ||
    stop "Check the drive and write access for $app. Retry with" "$retry_download"
  trap 'rm -rf -- "$stage"; printf "Download unfinished. Retry in a private terminal with\\n%s\\n" "$retry_download" >&2' EXIT
  printf '\nDownloading Jobber…\n' >&2
  git init -q "$stage"
  git -C "$stage" fetch -q --depth=1 --no-tags https://github.com/agent-data/jobber.git "$commit"
  git -C "$stage" checkout -q --detach "$commit"
  is_jobber "$stage" && [[ -f $stage/setup.sh && -f $stage/scripts/setup-host.sh && -x $stage/scripts/jobber ]] ||
    stop 'The selected version is missing Jobber files. Setup stopped.'
  [[ $(<"$stage/setup.sh") == "$BASH_EXECUTION_STRING" ]] ||
    stop 'The downloaded installer does not match this checkout.'
  [[ ! -e $app && ! -L $app ]] || stop "The destination changed. Check $app before retrying."
  staged=$(identity "$stage")
  mv "$stage" "$app"
  trap - EXIT
  [[ -d $app && ! -L $app && $(identity "$app") == "$staged" ]] ||
    stop "The destination changed. Check $app before retrying."
  acquisition="downloaded $commit $staged"
  echo '✓ Jobber downloaded' >&2
}

# Persist the target before the transfer. Only an unfinished download
# can be retried into a missing folder. A lost drive is a different case.
remember() (
  temp=$(mktemp "$base/.installation.XXXXXXXX")
  trap 'rm -f -- "$temp"' EXIT
  printf '%s\n' "$app" "$home" "$1" "$acquisition" "$launcher" > "$temp"
  mv "$temp" "$record"
  trap - EXIT
)

check_private "$HOME/.jobber"
base=$(folder "$HOME/.jobber")
record="$base/installation"
if [[ -e $record || -L $record ]]; then
  [[ -f $record && -O $record && ! -L $record ]] &&
    { IFS= read -r previous && IFS= read -r saved && IFS= read -r state &&
      { IFS= read -r acquisition || acquisition=-; } &&
      { IFS= read -r launcher || launcher=-; } &&
      { IFS= read -r retained_revision || retained_revision=; }
    } < "$record" &&
    [[ $previous == /* && $saved == /* && $state =~ ^(installed|downloading|(downloading|preparing|retained)-(add|skip))$ ]] ||
    stop "Check the installation paths in $record before retrying."
fi
if [[ $1 == --jobber ]]; then
  [[ $state == installed || ( $state == preparing-* && $2 == setup && $# == 2 ) ]] ||
    stop 'Finish installing Jobber with the original install command.'
  export JOBBER_HOME="$saved"
fi
home=${JOBBER_HOME-"${saved:-$base}"}
[[ -n $home ]] || stop 'JOBBER_HOME must name a directory.'
[[ $home == /* ]] || home="$PWD/$home"
# A failed transfer has no setup.sh yet. Check the remembered locations
# before asking to download again, without recreating a missing parent.
if [[ $1 == --download && $state == downloading* ]]; then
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
if [[ $home != "$base" ]]; then
  check_private "$home"
  home=$(folder "$home")
fi
if [[ $1 == --download && $2 =~ ^[a-f0-9]{40}$ ]]; then
  commit=$2
  retry_download=$3
  app=${previous:-"$home/app"}
  if [[ -d $app ]]; then app=$(folder "$app"); fi
  if [[ -z $previous && ( -e $app || -L $app || -e $home/config.json || -e $home/.env || -d $home/workflow ) ]] &&
     ! is_jobber "$app"; then
    printf 'Jobber found existing files at %s.\n' "$home" >&2
    printf '\nChoose another folder or an existing checkout (Enter to cancel): ' >&2
    IFS= read -r choice && [[ -n $choice ]] || stop 'Setup cancelled.'
    app=$(folder "$choice")
  fi
else
  app=$(cd -P -- "$(dirname -- "$0")" && pwd)
fi
if [[ $state == retained-* ]]; then
  check_private "$record" file
  reviewed=$(identity "$record")
  check_retained
fi
inspect_target

# Inspect the owner's PATH before changing directories or selecting private tools.
entry="$HOME/.local/bin/jobber"
lookup=$(command -v jobber || true)
offer=occupied
if [[ ! -e $entry && ! -L $entry && -z $lookup &&
      ( ! -e $HOME/.local || -d $HOME/.local ) &&
      ( ! -e $HOME/.local/bin || ( -d $HOME/.local/bin && -w $HOME/.local/bin ) ) ]]; then
  offer=add
  if [[ $app == "$previous" && $home == "$saved" && $state == *-skip ]]; then offer=skip; fi
fi
if [[ $1 == --jobber ]]; then
  [[ $app == "$previous" && $home == "$saved" ]] ||
    stop "Check the selected application and private home in $record."
  # An existing launcher already knows the owner's choice of command.
  if [[ $state == installed ]]; then offer=launcher; fi
  shift
  if [[ $# != 1 || $1 != setup ]]; then
    cd -- "$app"
    if [[ $1 == uninstall ]]; then
      # Check the saved paths before selecting an executable from those paths.
      check_private "$record" file
      check_private "$home/installation-tools" file
    fi
    . scripts/setup-runtime.sh
    select_entry
    run_jobber "$@"
  fi
fi

if [[ -n $previous && ( $app != "$previous" || $home != "$saved" ) ]]; then
  printf '\nRemembered application   %s\nRemembered private home  %s\n' "$previous" "$saved" >&2
  echo >&2
  echo 'Continuing will remember the new selection. It will not move your files.' >&2
fi
if [[ ! -t 0 || ! -t 2 ]]; then
  printf -v retry 'JOBBER_HOME=%q bash %q' "$home" "$app/setup.sh"
  stop 'Run this command in a private terminal.' "$retry"
fi
install_approved=
if [[ $state == installed && $previous == "$app" && $saved == "$home" ]]; then
  section 'Jobber setup'
  show_location 'Application' "$app"
  show_location 'Personal data' "$home"
  [[ $offer != add ]] || offer=skip
else
  review_install
  install_approved=yes
  # Recheck after the prompt. Never recreate a missing parent on another drive.
  if [[ $state == retained-* ]]; then
    check_retained
    launcher=-
  fi
  for dir in "$base" "$home"; do
    if [[ -d $dir ]]; then
      check_private "$dir"
    else
      mkdir -- "$dir" || stop "Reconnect the drive and check $dir."
    fi
    if [[ $base == "$home" ]]; then break; fi
  done
  # The existing private locator carries the command choice until the
  # tools, packages and launcher are ready. Only the transfer is resumable
  # into a missing application directory. See docs/storage.md#installation.
  intent=skip
  if [[ $offer == add ]]; then intent=add; fi
  if [[ $download == yes ]]; then
    acquisition=-
    # Keep the confirmed return path intact if the transfer fails.
    if [[ $state != retained-* ]]; then remember "downloading-$intent"; fi
    install
  elif [[ $app != "$previous" || $state == downloading* || $state == retained-* ]]; then
    # This includes an existing checkout selected through the download
    # command. A failed transfer never claims a copy placed there later.
    revision=-
    if [[ -e $app/.git ]]; then
      revision=$(git -C "$app" rev-parse --verify 'HEAD^{commit}' 2>/dev/null) || revision=-
    fi
    acquisition="checkout $revision"
  fi
  remember "preparing-$intent"
fi
printf -v retry 'JOBBER_HOME=%q bash %q' "$home" "$app/setup.sh"
cd -- "$app"
export JOBBER_HOME="$home"
trap 'printf "\nSetup unfinished. Resume from any folder with\n%s\n" "$retry" >&2' EXIT
. scripts/setup-host.sh
exec node scripts/jobber.mjs setup
