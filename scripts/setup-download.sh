#!/usr/bin/env bash
# Verify upstream archives before extraction. See docs/storage.md#private-tools.
set -e
umask 077
stop() { printf '%s\n' "$@" >&2; exit 1; }

# Only the pinned fallback has these minimums. Reuse working tools separately.
at_least() {
  [[ $1 =~ ^([0-9]+)\.([0-9]+) ]] &&
    (( BASH_REMATCH[1] > $2 || (BASH_REMATCH[1] == $2 && BASH_REMATCH[2] >= $3) ))
}
host=$(uname -s)-$(uname -m)
if [[ $2 == uv ]]; then
  case $host in
    Darwin-arm64) target=aarch64-apple-darwin; sha=9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1 ;;
    Darwin-x86_64) target=x86_64-apple-darwin; sha=07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45 ;;
    Linux-aarch64) target=aarch64-unknown-linux-gnu; sha=8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef ;;
    Linux-x86_64) target=x86_64-unknown-linux-gnu; sha=5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9 ;;
    *) stop "No private uv build for $host. Install a compatible uv to continue." ;;
  esac
  if [[ $host == Darwin-* ]]; then
    at_least "$(sw_vers -productVersion)" 13 0 || stop 'Private uv needs macOS 13 or later.'
  else
    minimum=28
    [[ $host != Linux-x86_64 ]] || minimum=17
    libc=$(getconf GNU_LIBC_VERSION 2>/dev/null || true)
    at_least "${libc#glibc }" 2 "$minimum" || stop "Check getconf GNU_LIBC_VERSION. Private uv needs glibc 2.$minimum or later."
  fi
  version=0.14.0
  name=uv-$target
  url=https://github.com/astral-sh/uv/releases/download/$version/$name.tar.gz
  destination=${JOBBER_HOME:?}/uv
  label="Private uv $version from Astral on GitHub"
else
  case $host in
    Darwin-*)
      at_least "$(sw_vers -productVersion)" 13 5 || stop 'Private Node requires macOS 13.5 or later.' ;;
    Linux-*)
      libc=$(getconf GNU_LIBC_VERSION 2>/dev/null || true)
      at_least "${libc#glibc }" 2 28 && at_least "$(uname -r)" 4 18 ||
        stop 'Private Node needs Linux kernel 4.18+ with glibc 2.28+. Check getconf GNU_LIBC_VERSION or supply working Node 24+ and npm.' ;;
  esac
  case $host in
    Darwin-arm64) target=darwin-arm64; sha=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    Darwin-x86_64) target=darwin-x64; sha=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    Linux-aarch64) target=linux-arm64; sha=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
    Linux-x86_64) target=linux-x64; sha=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
    *) stop "No private Node build for $host. Supply working Node 24+ and npm." ;;
  esac
  version=24.24.0
  name=node-v$version-$target
  url=https://nodejs.org/dist/v$version/$name.tar.gz
  destination=${JOBBER_HOME:?}/node
  label="Node.js $version with npm from nodejs.org
  Install in
    $destination"
fi
[[ ! -e $destination && ! -L $destination ]] || stop "Check the existing $destination before retrying. Setup leaves it intact."
for command in curl tar; do
  type -P "$command" >/dev/null || stop "Install $command to download private tools."
done
if type -P sha256sum >/dev/null; then
  hash=(sha256sum)
elif type -P shasum >/dev/null; then
  hash=(shasum -a 256)
else
  stop 'Install sha256sum or shasum to verify private tools.'
fi
if [[ $1 != install ]]; then
  echo "$label"
  exit 0
fi
stage=$(mktemp -d "$JOBBER_HOME/.download.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
curl -qfsSL --proto '=https' --proto-redir '=https' "$url" -o "$stage/archive" ||
  stop 'Download failed. Check HTTPS access and available space before retrying.'
digest=$("${hash[@]}" <"$stage/archive")
[[ ${digest%% *} == "$sha" ]] || stop "SHA-256 verification failed for $name. Setup stopped before extraction."
tar -xzf "$stage/archive" -C "$stage"
tool="$stage/$name"
if [[ $2 == uv ]]; then
  [[ $("$tool/uv" --version) == "uv $version"* ]] || stop 'Could not run private uv. Check permissions and host compatibility.'
else
  [[ $("$tool/bin/node" -p 'process.versions.node+"-"+process.platform+"-"+process.arch') == "$version-$target" &&
   $(PATH="$tool/bin:$PATH" "$tool/bin/npm" --version) == 11.21.3 ]] ||
  stop 'Check that the private home permits execution and your host supports this Node release.'
fi
[[ ! -e $destination && ! -L $destination ]] || stop "The destination changed. Check $destination."
mv "$tool" "$destination"
