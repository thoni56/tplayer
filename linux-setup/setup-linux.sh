#!/bin/bash
#
# Sets up TPlayer on a Linux class computer (Zorin/Ubuntu).
#
# Put this script on a USB stick together with:
#   tplayerrc                        becomes ~/.tplayerrc
#   *.ffs_batch                      the FreeFileSync batch job, copied to ~/
#   FreeFileSync_*_Linux/            the unpacked FreeFileSync download, only
#                                    needed if FreeFileSync isn't installed
#
# Run it from a terminal as the user "ldt" (not with sudo; it asks for the
# password itself when something needs installing):
#
#   bash /media/ldt/<stick>/setup-linux.sh
#
# It can be run again: files that are already up to date are left alone, and
# changed ones are backed up with a timestamp before being replaced.

set -euo pipefail

USER_NAME=ldt
KIT="$(cd "$(dirname "$0")" && pwd)"
RELEASES=https://github.com/thoni56/tplayer/releases/latest/download
STAMP=$(date +%Y%m%d-%H%M%S)

say()  { echo; echo "== $*"; }
fail() { echo "ERROR: $*" >&2; exit 1; }

# Copies $1 to $2. An existing, different $2 is kept as $2.bak-<timestamp>.
install_file() {
    local src=$1 dest=$2
    if [ -e "$dest" ] && cmp -s "$src" "$dest"; then
        echo "$dest is already up to date"
        return
    fi
    if [ -e "$dest" ]; then
        cp -p "$dest" "$dest.bak-$STAMP"
        echo "Saved the old $dest as $dest.bak-$STAMP"
    fi
    cp "$src" "$dest"
    echo "Installed $dest"
}

say "Checking user"
[ "$(id -un)" = "$USER_NAME" ] || fail "run this as the user '$USER_NAME', not '$(id -un)'"
echo "Running as $USER_NAME"

say "Settings and sync job"
[ -f "$KIT/tplayerrc" ] || fail "tplayerrc is missing next to this script"
batches=("$KIT"/*.ffs_batch)
[ -f "${batches[0]}" ] || fail "no .ffs_batch file next to this script"
[ ${#batches[@]} -eq 1 ] || fail "more than one .ffs_batch file next to this script"
install_file "$KIT/tplayerrc" "$HOME/.tplayerrc"
install_file "${batches[0]}" "$HOME/$(basename "${batches[0]}")"
mkdir -p "$HOME/Musik"

say "FreeFileSync"
if command -v freefilesync >/dev/null || [ -x /opt/FreeFileSync/FreeFileSync ]; then
    echo "Already installed"
else
    dir=("$KIT"/FreeFileSync_*_Linux)
    [ -d "${dir[0]}" ] || fail "FreeFileSync isn't installed and no FreeFileSync_*_Linux directory is next to this script"
    installer=$(find "$dir" -name 'FreeFileSync_*_Install.run' | head -n 1)
    [ -n "$installer" ] || fail "no installer found in ${dir[0]}"
    chmod +x "$installer"
    echo "Starting the FreeFileSync installer; accept the defaults"
    sudo "$installer"
fi
[ -x /usr/local/bin/freefilesync ] || echo "WARNING: /usr/local/bin/freefilesync not found; check \"freeFileSync\" in ~/.tplayerrc"

say "AppImage support (libfuse2)"
if ldconfig -p | grep -q 'libfuse\.so\.2'; then
    echo "Already installed"
else
    sudo apt-get update
    sudo apt-get install -y libfuse2t64 || sudo apt-get install -y libfuse2
fi

say "TPlayer"
mkdir -p "$HOME/Applications"
existing=$(find "$HOME/Applications" -maxdepth 1 -name 'tplayer-*-linux.AppImage' | head -n 1)
if [ -n "$existing" ]; then
    echo "Already installed: $existing (it updates itself)"
else
    name=$(wget -qO- "$RELEASES/latest-linux.yml" | sed -n 's/^path: *//p' | tr -d '\r')
    [ -n "$name" ] || fail "could not find the latest TPlayer release"
    echo "Downloading $name"
    wget -q --show-progress -O "$HOME/Applications/$name.part" "$RELEASES/$name"
    mv "$HOME/Applications/$name.part" "$HOME/Applications/$name"
    chmod +x "$HOME/Applications/$name"
    echo "Installed $HOME/Applications/$name"
fi

say "Done. Start TPlayer from ~/Applications."
