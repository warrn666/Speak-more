#!/usr/bin/env bash
# 用法：scripts/dev/rpm-smoke.sh [--in-container] [dist/rpm/speakmore-….x86_64.rpm]
set -euo pipefail
runner=(podman run --rm -i registry.fedoraproject.org/fedora:44)
if [[ ${1:-} == --in-container ]]; then
    # 仅用于一次性 Fedora 容器，直接在当前系统安装主包并清除测试数据。
    runner=()
    shift
fi
if (( $# == 0 )); then
    cd "$(dirname "$0")/../.."
    set -- dist/rpm/speakmore-[0-9]*.x86_64.rpm
fi
if (( $# != 1 )) || [[ ! -f $1 ]]; then
    echo '请先用 npm --force run rpm 构建，再指定一个本地 RPM。' >&2
    exit 1
fi

# 用标准输入传包，无需给容器挂载项目或修改宿主机文件的 SELinux 标签。
# 变量由容器内的 Bash 展开。
# shellcheck disable=SC2016
"${runner[@]}" bash -euc '
    cat > /tmp/speakmore.rpm
    dnf -y install /tmp/speakmore.rpm
    app=/usr/libexec/speakmore
    test -x /usr/bin/speakmore
    test -r "$app/src/app/main.mjs"
    test -r "$app/assets/icon.svg"
    test -s "$app/assets/probe.wav"
    test -r "$app/node_modules/ws/package.json"
    test ! -e "$app/node_modules/@biomejs"
    test ! -e "$app/node_modules/@transcribe-cpp"
    test ! -e /usr/lib/udev/rules.d/70-speakmore-follow-mode.rules
    test ! -e /usr/lib/modules-load.d/speakmore-follow-mode.conf
    test -x "$app/build/key-helper"
    test -r /usr/lib/systemd/user/speakmore.service
    id=io.github.warrn666.VoiceInput
    test -r "/usr/share/applications/$id.desktop"
    test -r "/usr/share/icons/hicolor/scalable/apps/$id.svg"
    test -r "/usr/share/icons/hicolor/scalable/apps/$id-symbolic.svg"
    test "$(speakmore --version)" = "$(rpm -q --qf "%{VERSION}" speakmore)"
    export XDG_CONFIG_HOME=/tmp/config XDG_DATA_HOME=/tmp/data
    mkdir -p "$XDG_CONFIG_HOME/speakmore" "$XDG_DATA_HOME/speakmore"
    speakmore purge
    test ! -e "$XDG_CONFIG_HOME/speakmore"
    test ! -e "$XDG_DATA_HOME/speakmore"
' < "$1"
