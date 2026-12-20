#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
version=$(node -p 'require("./package.json").version')
app="$HOME/Applications/SpeakMore.app"
if [[ -e "$app" ]]; then
    echo "已有 $app，安装冒烟需要干净的用户目录。" >&2
    exit 1
fi
mount=$(mktemp -d /tmp/speakmore-mount.XXXXXXXX)
hdiutil attach "dist/SpeakMore-$version-universal.dmg" -readonly -nobrowse -mountpoint "$mount"
trap 'hdiutil detach "$mount"' EXIT
mkdir -p "$HOME/Applications"
ditto "$mount/SpeakMore.app" "$app"
hdiutil detach "$mount"
trap - EXIT
node scripts/dev/installer-smoke.mjs "$app/Contents/MacOS"
