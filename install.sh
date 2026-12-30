#!/usr/bin/env bash
# One group so a truncated pipe can't start setup. Fetch the complete
# installer and the application from the same commit (docs/storage.md).
{
  set -e
  retry_download='curl -fsSL https://raw.githubusercontent.com/agent-data/jobber/codex/apt584-preview/install.sh | bash'
  if [[ $1 == --help || $1 == -h ]]; then
    echo 'Run this command in a private terminal to review installation and open setup.'
    echo "$retry_download"
    echo 'jobber setup    Review or finish setup.'
    echo 'jobber start    Start Jobber and resume background work.'
    echo 'jobber stop     Stop Jobber and its background work.'
    echo 'jobber status   Check services and scheduled work.'
    echo 'jobber uninstall   Review removal. Keep or erase local data.'
    echo 'If the command is unavailable, use the full path setup prints instead.'
    exit 0
  fi
  if [[ -n $JOBBER_HOME ]]; then
    [[ $JOBBER_HOME == /* ]] || JOBBER_HOME="$PWD/$JOBBER_HOME"
    printf -v retry_download '(export JOBBER_HOME=%q && %s)' "$JOBBER_HOME" "$retry_download"
  fi
  if [[ ! -t 2 ]] || ! { exec </dev/tty; } 2>/dev/null; then
    echo 'Open a private terminal and run' >&2
    echo "$retry_download" >&2
    exit 1
  fi
  trap 'printf "Could not open setup. Check Git, curl and your connection, then retry with\n%s\n" "$retry_download" >&2' EXIT
  echo 'Checking the Jobber preview…' >&2
  ref=refs/heads/codex/apt584-preview
  row=$(git ls-remote --exit-code --refs https://github.com/agent-data/jobber.git "$ref")
  commit=${row%%$'\t'*}
  if [[ ! $commit =~ ^[a-f0-9]{40}$ || $row != "$commit"$'\t'"$ref" ]]; then
    echo 'Could not identify the Jobber preview. Retry the install command.' >&2
    exit 1
  fi
  installer=$(curl -qfsS "https://raw.githubusercontent.com/agent-data/jobber/$commit/setup.sh")
  [[ -n $installer ]] || exit 1
  exec bash -c "$installer" jobber --download "$commit" "$retry_download"
}
