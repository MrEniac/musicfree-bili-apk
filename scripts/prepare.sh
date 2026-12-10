# 准备构建目录：克隆 / 更新上游到 .work/src，套上 overlay（内置插件、歌单、播种代码、补丁）
# 用法：scripts/prepare.sh [上游 ref]
#   ref 缺省取 config/upstream.txt 第二行
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UPSTREAM_URL="$(sed -n '1p' "$ROOT/config/upstream.txt")"
UPSTREAM_REF="${1:-$(sed -n '2p' "$ROOT/config/upstream.txt")}"
WORK="$ROOT/.work"
SRC="$WORK/src"

echo "== 上游 $UPSTREAM_URL @ $UPSTREAM_REF =="
mkdir -p "$WORK"
if [ -d "$SRC/.git" ]; then
    git -C "$SRC" fetch --depth 1 origin "$UPSTREAM_REF" || git -C "$SRC" fetch origin
    git -C "$SRC" checkout -q "$UPSTREAM_REF"
else
    git clone --recurse-submodules "$UPSTREAM_URL" "$SRC"
    git -C "$SRC" checkout -q "$UPSTREAM_REF"
fi
# taglib 的嵌套子模块（utfcpp）在部分环境要手动补
git -C "$SRC" submodule update --init --recursive

echo "== 套 overlay =="
mkdir -p "$SRC/android/app/src/main/assets/bundled"
cp -f "$ROOT"/overlay/assets/bundled/* "$SRC/android/app/src/main/assets/bundled/"
cp -f "$ROOT/overlay/src/app/bootstrap/bundledPlaylist.ts" "$SRC/src/app/bootstrap/"
cp -f "$ROOT/overlay/src/app/bootstrap/bundledPlaylist.test.ts" "$SRC/src/app/bootstrap/"
cp -f "$ROOT/overlay/src/core/plugin/bundledPluginSandbox.test.ts" "$SRC/src/core/plugin/"

for patch in "$ROOT"/overlay/patches/*.patch; do
    echo "  apply $(basename "$patch")"
    git -C "$SRC" apply --whitespace=nowarn "$patch"
done

echo "== 完成：$SRC =="
