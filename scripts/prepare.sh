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
# 个人歌单不入库：没有 playlist.json 就不播种歌单（App 侧静默跳过），插件照常内置
if [ ! -f "$ROOT/overlay/assets/bundled/playlist.json" ]; then
    echo "  !! 没有 overlay/assets/bundled/playlist.json：本次 APK 不会自动播种歌单（格式见 overlay/assets/playlist.example.json）"
fi
# overlay/src 整棵覆盖到上游 src（新增 / 整份替换的页面都在这里）
mkdir -p "$SRC/src"
cp -rf "$ROOT"/overlay/src/. "$SRC/src/"

# overlay 整份替换页面后，上游里被替掉的旧文件要删掉（清单见 overlay/delete.txt）
if [ -f "$ROOT/overlay/delete.txt" ]; then
    while IFS= read -r path; do
        [ -z "$path" ] && continue
        if [ -e "$SRC/$path" ]; then
            rm -f "$SRC/$path"
            echo "  delete $path"
        fi
    done < "$ROOT/overlay/delete.txt"
    # 删空目录顺手清掉
    find "$SRC/src/pages/home" -type d -empty -delete 2>/dev/null || true
fi

for patch in "$ROOT"/overlay/patches/*.patch; do
    echo "  apply $(basename "$patch")"
    # 幂等：补丁已打过就跳过（重复跑 prepare 不该失败）
    if git -C "$SRC" apply --check --whitespace=nowarn "$patch" >/dev/null 2>&1; then
        git -C "$SRC" apply --whitespace=nowarn "$patch"
    else
        echo "    (已应用，跳过)"
    fi
done

echo "== 完成：$SRC =="
