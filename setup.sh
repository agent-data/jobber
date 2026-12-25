#!/usr/bin/env bash
# Run an existing Jobber checkout in place. See docs/storage.md#installation.
set -e
unset CDPATH
umask 077

stop() { printf '%s\n' "$@" >&2; exit 1; }
confirm() {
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

is_jobber() {
  [[ -f $1/agent/agent.ts && -f $1/scripts/jobber.mjs && -f $1/package-lock.json ]] &&
    grep -Eq '"name"[[:space:]]*:[[:space:]]*"jobber"' "$1/package.json"
}

install() (
  stage=$(mktemp -d "$(dirname -- "$app")/.jobber-install.XXXXXXXX")
  trap 'rm -rf -- "$stage"' EXIT
  git init -q "$stage"
  git -C "$stage" fetch -q --depth=1 --no-tags https://github.com/agent-data/jobber.git "$commit"
  git -C "$stage" checkout -q --detach "$commit"
  is_jobber "$stage" && [[ -f $stage/setup.sh && -f $stage/scripts/setup-host.sh ]] ||
    stop 'The selected version is missing Jobber files. Setup stopped.'
  [[ ! -e $app && ! -L $app ]] || stop "The destination changed. Check $app before retrying."
  mv "$stage" "$app"
  trap - EXIT
)

base=$(folder "$HOME/.jobber")
record="$base/installation"
if [[ -e $record || -L $record ]]; then
  [[ -f $record && -O $record && ! -L $record ]] &&
    { IFS= read -r previous && IFS= read -r saved; } < "$record" &&
    [[ $previous == /* && $saved == /* ]] ||
    stop "Check the installation paths in $record before retrying."
fi
home=${JOBBER_HOME-"${saved:-$base}"}
[[ -n $home ]] || stop 'JOBBER_HOME must name a directory.'
[[ ! -L $home && ! -L $HOME/.jobber ]] || stop 'Use the actual private home instead of a symbolic link.'
home=$(folder "$home")
if [[ $1 == --download && $2 =~ ^[a-f0-9]{40}$ ]]; then
  commit=$2
  app=${previous:-"$home/app"}
  if [[ ! -n $previous ]]; then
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

printf 'Application   %s\nPrivate home  %s\n' "$app" "$home" >&2
printf -v retry 'JOBBER_HOME=%q bash %q' "$home" "$app/setup.sh"
[[ -t 0 && -t 2 ]] || stop 'Run this command in a private terminal.' "$retry"
if [[ -n $commit && ! -e $app && ! -L $app && -z $previous ]]; then
  confirm "Download Jobber $commit into this folder?"
  download=yes
elif ! is_jobber "$app"; then
  stop "Check $app or run bash setup.sh in your existing Jobber folder."
elif [[ -n $previous || -n $commit ]]; then
  confirm 'Continue with this installation?'
fi
mkdir -p "$base" "$home"
if [[ $download == yes ]]; then
  install
fi
temp=$(mktemp "$base/.installation.XXXXXXXX")
printf '%s\n%s\n' "$app" "$home" > "$temp"
mv "$temp" "$record"
cd -- "$app"
export JOBBER_HOME="$home"
exec bash scripts/setup-host.sh
