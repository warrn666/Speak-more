#!/usr/bin/env bash
# 在本机复现 CI：同一个 fedora:44 镜像、官方 Node 二进制（和 setup-node 一样，自带的 SQLite
# 编译选项和 Fedora 的 nodejs 包不同）、同一份软件包清单，以普通用户运行 npm run check。
# 检查的是当前工作树：已跟踪和未被忽略的新文件都算，不需要先提交。
#
# 环境变量：
#   SPEAKMORE_CI_CACHE  下载缓存目录，默认 ~/.cache/speakmore-ci。dnf 包、npm 包和 Node 压缩包都留在这里，
#                       第二次运行基本不再下载。
#   SPEAKMORE_CI_NPM_CACHE  可选，npm 缓存目录，默认在下载缓存目录里。可以指向本机的 ~/.npm，已有的包不再下载。
#   SPEAKMORE_CI_RPMS   可选，一个放好 RPM 的目录。设置后不连软件源，直接用这些包安装；
#                       网络慢时可先在别处把依赖闭包下载好放进来。
set -euo pipefail

root=$(git rev-parse --show-toplevel)
cd "$root"
cache=${SPEAKMORE_CI_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/speakmore-ci}
major=$(tr -d '[:space:]' < .node-version)
npm_cache=${SPEAKMORE_CI_NPM_CACHE:-$cache/npm}
mkdir -p "$cache/dnf" "$npm_cache" "$cache/node"

tarball=$(find "$cache/node" -name "node-v$major.*-linux-x64.tar.xz" | sort -V | tail -n 1)
if [ -z "$tarball" ]; then
  base="https://nodejs.org/dist/latest-v$major.x"
  sums=$(curl -fsSL "$base/SHASUMS256.txt")
  name=$(awk '/linux-x64\.tar\.xz$/ {print $2}' <<< "$sums")
  curl -fL -o "$cache/node/$name.part" "$base/$name"
  (cd "$cache/node" && mv "$name.part" "$name" && grep " $name\$" <<< "$sums" | sha256sum -c -)
  tarball=$cache/node/$name
fi

# 软件包清单只认 CI 配置，不在这里另抄一份
packages=$(python3 - .github/workflows/ci.yml <<'EOF'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read().replace("\\\n", " ")
names = []
for command in re.findall(r"dnf -y install ([^\n]+)", text):
    names += command.split()
print(" ".join(names))
EOF
)
# CI 用 setup-node 装 Node；这里自己解官方压缩包，多要一个 xz
packages="$packages xz"

src=$(mktemp -d)
trap 'rm -rf "${src:?}"' EXIT
git ls-files -z --cached --others --exclude-standard | tar -cf "$src/src.tar" --null -T -

# 不重打 SELinux 标签（:Z 会改宿主机目录的标签，挂 ~/.npm 这类目录时不合适），改为关掉容器的标签隔离
mounts=(--security-opt label=disable -v "$cache/dnf:/var/cache/libdnf5" -v "$npm_cache:/npm-cache"
  -v "$tarball:/node.tar.xz:ro" -v "$src:/in:ro")
if [ -n "${SPEAKMORE_CI_RPMS:-}" ]; then
  mounts+=(-v "$SPEAKMORE_CI_RPMS:/rpms:ro")
fi

podman run --rm "${mounts[@]}" -e PACKAGES="$packages" registry.fedoraproject.org/fedora:44 bash -euo pipefail -c '
  if [ -d /rpms ]; then
    dnf -y --disablerepo="*" install /rpms/*.rpm
  else
    dnf -y --setopt=keepcache=1 install $PACKAGES
  fi
  mkdir -p /opt/node /src
  tar -xJf /node.tar.xz -C /opt/node --strip-components=1
  export PATH=/opt/node/bin:$PATH TMPDIR=/tmp
  tar -xf /in/src.tar -C /src
  cd /src
  npm ci --cache /npm-cache --prefer-offline
  # 和 CI 一样用普通用户：gnome-keyring-daemon 以 root 运行会在容器里退出
  useradd -m tester
  chown -R tester: /src
  setpriv --reuid=tester --regid=tester --init-groups env HOME=/home/tester PATH="$PATH" TMPDIR=/tmp npm run check
'
