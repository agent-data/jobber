#!/usr/bin/env bash
# One group so a truncated pipe can't start setup. Fetch the complete
# installer and the application from the same commit (docs/storage.md).
{
  set -e
  retry_download='(set -o pipefail && curl -qfsS https://raw.githubusercontent.com/agent-data/jobber/codex/apt584-preview/install.sh | bash)'
  export retry_download
  if [[ ! -t 2 ]] || ! { exec </dev/tty; } 2>/dev/null; then
    echo 'Open a private terminal and run' >&2
    echo "$retry_download" >&2
    exit 1
  fi
  ref=refs/heads/codex/apt584-preview
  row=$(git ls-remote --exit-code --refs https://github.com/agent-data/jobber.git "$ref")
  commit=${row%%$'\t'*}
  if [[ ! $commit =~ ^[a-f0-9]{40}$ || $row != "$commit"$'\t'"$ref" ]]; then
    echo 'Could not identify the Jobber preview. Retry the install command.' >&2
    exit 1
  fi
  installer=$(curl -qfsS "https://raw.githubusercontent.com/agent-data/jobber/$commit/setup.sh")
  [[ -n $installer ]] || exit 1
  exec bash -c "$installer" jobber --download "$commit"
}
