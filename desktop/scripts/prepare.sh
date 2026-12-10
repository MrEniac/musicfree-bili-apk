#!/usr/bin/env bash
# 准备构建目录（Linux / macOS）：克隆 / 更新上游到 desktop/.work/src，套上 overlay
# 用法：bash desktop/scripts/prepare.sh [上游 ref]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UPSTREAM_URL="$(sed -n '1p' "$ROOT/config/upstream.txt")"
UPSTREAM_REF="${1:-$(sed -n '2p' "$ROOT/config/upstream.txt")}"
WORK="$ROOT/.work"
SRC="$WORK/src"

echo "== 上游 $UPSTREAM_URL @ $UPSTREAM_REF =="
mkdir -p "$WORK"
if [ -d "$SRC/.git" ]; then
    git -C "$SRC" fetch origin
    git -C "$SRC" checkout -q "$UPSTREAM_REF"
else
    git clone "$UPSTREAM_URL" "$SRC"
    git -C "$SRC" checkout -q "$UPSTREAM_REF"
fi
git -C "$SRC" submodule update --init --recursive

echo "== 套 overlay（整份替换 / 新增文件） =="
# overlay 目录结构与上游根目录一致：src/、res/、CHANGELOG.md …
# delete.txt / patches 是给 prepare 自己用的，不进源码树
for entry in "$ROOT"/overlay/*; do
    name="$(basename "$entry")"
    case "$name" in
        delete.txt|patches) continue ;;
    esac
    cp -rf "$entry" "$SRC/"
    echo "  overlay $name"
done

# 被 overlay 整份替换掉的上游旧文件（清单见 desktop/overlay/delete.txt）
if [ -f "$ROOT/overlay/delete.txt" ]; then
    while IFS= read -r path; do
        [ -z "$path" ] && continue
        if [ -e "$SRC/$path" ]; then
            rm -f "$SRC/$path"
            echo "  delete $path"
        fi
    done < "$ROOT/overlay/delete.txt"
fi

# 可选补丁（目前桌面版没有补丁）
if [ -d "$ROOT/overlay/patches" ]; then
    for patch in "$ROOT"/overlay/patches/*.patch; do
        [ -e "$patch" ] || continue
        echo "  apply $(basename "$patch")"
        if git -C "$SRC" apply --check --whitespace=nowarn "$patch" >/dev/null 2>&1; then
            git -C "$SRC" apply --whitespace=nowarn "$patch"
        else
            echo "    (已应用，跳过)"
        fi
    done
fi

echo "== 完成：$SRC =="
