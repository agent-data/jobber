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

app=$(cd -P -- "$(dirname -- "$0")" && pwd)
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
for dir in "$home" "$base"; do
  [[ $dir != "$app" && $dir != "$app/"* ]] || stop 'Keep the private home outside the application directory.'
done

printf 'Application   %s\nPrivate home  %s\n' "$app" "$home" >&2
printf -v retry 'JOBBER_HOME=%q bash %q' "$home" "$app/setup.sh"
[[ -t 0 && -t 2 ]] || stop 'Run this command in a private terminal.' "$retry"
if [[ -n $previous ]]; then
  confirm 'Continue with this installation?'
fi
mkdir -p "$base" "$home"
temp=$(mktemp "$base/.installation.XXXXXXXX")
printf '%s\n%s\n' "$app" "$home" > "$temp"
mv "$temp" "$record"
cd -- "$app"
export JOBBER_HOME="$home"
exec bash scripts/setup-host.sh
