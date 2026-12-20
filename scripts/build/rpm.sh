#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 022
name=$(node -p 'require("./package.json").name')
manifest_version=$(node -p 'require("./package.json").version')
version=${RPM_VERSION-$manifest_version}
# 命令行和其他平台的安装包都从 package.json 读取版本。
if [[ $version != "$manifest_version" ]]; then
    echo "RPM 版本 $version 与 package.json 版本 $manifest_version 不一致。" >&2
    exit 1
fi
# 同一应用版本用更高的 RPM Release 验收 dnf 升级。
release=${RPM_RELEASE:-1}
if [[ ! $release =~ ^[1-9][0-9]*$ ]]; then
    echo 'RPM_RELEASE 必须是正整数。' >&2
    exit 1
fi
top=$(mktemp -d /tmp/speakmore-rpm.XXXXXXXX)
trap 'rm -rf "$top"' EXIT
source_dir="$top/$name-$version"
mkdir -p "$source_dir" "$top/SOURCES" dist/rpm

# npm ci 只在临时副本里运行，避免改动工作区共享的 node_modules。
cp package.json package-lock.json "$source_dir/"
(
    cd "$source_dir"
    npm ci --omit=dev --prefer-offline --ignore-scripts --no-audit --no-fund
)
cp -R --parents LICENSE bin src native/linux assets/icon.svg assets/tray.svg assets/probe.wav packaging/rpm "$source_dir/"
# npm 可能静默跳过可选依赖，缺原生库时不能打出空子包。
test -f "$source_dir/node_modules/@transcribe-cpp/linux-x64-cpu-vulkan/libggml-vulkan.so"
# Fedora 只用 glibc 版的 koffi。
tar -C "$top" --mode='u+rwX,go+rX' \
    --exclude='*/musl_x64' -czf "$top/SOURCES/$name-$version.tar.gz" "$name-$version"
rpmbuild -bb --define "_topdir $top" --define "_tmppath $top" \
    --define "app_version $version" --define "app_release $release" "packaging/rpm/$name.spec"
install -vm644 "$top"/RPMS/x86_64/*.rpm dist/rpm/
