#!/bin/bash
#
# Sets up TPlayer on a Linux class computer (Zorin/Ubuntu).
#
# Put this script on a USB stick together with:
#   tplayerrc                        becomes ~/.tplayerrc
#   *.ffs_batch                      the FreeFileSync batch job, copied to ~/
#   FreeFileSync_*_Linux/            the unpacked FreeFileSync download, only
#                                    needed if FreeFileSync isn't installed
#   tplayer-pa                       connects to the PA without typing its PIN
#   pa.conf                          the PA's address and PIN (see
#                                    pa.conf.example); without it the PA part
#                                    is skipped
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
ICON_URL=https://raw.githubusercontent.com/thoni56/tplayer/main/public/tplayer.png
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
# The file name has no version in it, so the updater replaces this file in
# place and the launchers below keep working after an update. (With a version
# in the name, the updater would write a new file next to it instead.)
APPIMAGE="$HOME/Applications/tplayer.AppImage"
mkdir -p "$HOME/Applications"
versioned=$(find "$HOME/Applications" -maxdepth 1 -name 'tplayer-*-linux.AppImage' | head -n 1)
if [ -f "$APPIMAGE" ]; then
    echo "Already installed: $APPIMAGE (it updates itself)"
elif [ -n "$versioned" ]; then
    mv "$versioned" "$APPIMAGE"
    echo "Renamed $versioned to $APPIMAGE"
else
    name=$(wget -qO- "$RELEASES/latest-linux.yml" | sed -n 's/^path: *//p' | tr -d '\r')
    [ -n "$name" ] || fail "could not find the latest TPlayer release"
    echo "Downloading $name"
    wget -q --show-progress -O "$APPIMAGE.part" "$RELEASES/$name"
    mv "$APPIMAGE.part" "$APPIMAGE"
    echo "Installed $APPIMAGE"
fi
chmod +x "$APPIMAGE"

say "TPlayer icon"
ICON="$HOME/.local/share/icons/tplayer.png"
mkdir -p "$(dirname "$ICON")"
if [ -f "$ICON" ]; then
    echo "Already installed: $ICON"
else
    wget -q -O "$ICON.part" "$ICON_URL"
    mv "$ICON.part" "$ICON"
    echo "Installed $ICON"
fi

say "Autostart and app menu"
# systemd-inhibit keeps the computer from sleeping for as long as TPlayer runs.
# GNOME's screen blanking and lock screen ignore that, so on GNOME (Zorin)
# gnome-session-inhibit blocks those too. Updates are installed when TPlayer
# quits, and it doesn't restart itself, so every TPlayer started from these
# launchers runs under the inhibitors.
exec_line="$APPIMAGE"
if command -v gnome-session-inhibit >/dev/null; then
    exec_line="gnome-session-inhibit --inhibit idle:suspend $exec_line"
fi
exec_line="systemd-inhibit --what=sleep:idle --who=TPlayer \"--why=Playing music\" $exec_line"
launcher=$(mktemp)
cat > "$launcher" <<EOF
[Desktop Entry]
Type=Application
Name=TPlayer
Comment=Music player for dance classes
Icon=$ICON
Exec=$exec_line
Terminal=false
Categories=AudioVideo;Audio;Player;
X-GNOME-Autostart-enabled=true
EOF
mkdir -p "$HOME/.config/autostart" "$HOME/.local/share/applications"
install_file "$launcher" "$HOME/.config/autostart/tplayer.desktop"
install_file "$launcher" "$HOME/.local/share/applications/tplayer.desktop"

# The desktop folder has a localized name (Skrivbord in Swedish), so ask for it.
# GNOME only runs a desktop launcher that is executable and marked as trusted.
desktop=$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")
if [ -n "$desktop" ] && [ "$desktop" != "$HOME" ]; then
    mkdir -p "$desktop"
    install_file "$launcher" "$desktop/tplayer.desktop"
    chmod +x "$desktop/tplayer.desktop"
    gio set "$desktop/tplayer.desktop" metadata::trusted true 2>/dev/null ||
        echo "Right-click TPlayer on the desktop and choose \"Allow Launching\""
fi
rm -f "$launcher"

say "PA connection"
if [ -f "$KIT/pa.conf" ]; then
    mkdir -p "$HOME/.local/bin" "$HOME/.config/tplayer"
    install_file "$KIT/tplayer-pa" "$HOME/.local/bin/tplayer-pa"
    chmod +x "$HOME/.local/bin/tplayer-pa"
    install_file "$KIT/pa.conf" "$HOME/.config/tplayer/pa.conf"
    chmod 600 "$HOME/.config/tplayer/pa.conf"

    # Asks with a popup whenever the PA is in range but not connected
    watcher=$(mktemp)
    cat > "$watcher" <<EOF
[Desktop Entry]
Type=Application
Name=TPlayer PA watcher
Exec=$HOME/.local/bin/tplayer-pa watch
NoDisplay=true
X-GNOME-Autostart-enabled=true
EOF
    install_file "$watcher" "$HOME/.config/autostart/tplayer-pa-watch.desktop"
    rm -f "$watcher"

    # Connects right away, for when the popup doesn't come
    connector=$(mktemp)
    cat > "$connector" <<EOF
[Desktop Entry]
Type=Application
Name=Connect PA
Comment=Connect to the PA over Bluetooth
Icon=bluetooth
Exec=$HOME/.local/bin/tplayer-pa connect
Terminal=false
Categories=AudioVideo;Audio;
EOF
    install_file "$connector" "$HOME/.local/share/applications/tplayer-pa-connect.desktop"
    rm -f "$connector"
else
    echo "No pa.conf next to this script, skipping"
fi

say "Done. TPlayer starts when $USER_NAME logs in, from the app menu or the desktop."
