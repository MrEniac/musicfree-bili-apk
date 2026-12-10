#!/usr/bin/env bash
# 一键构建桌面版（Linux / macOS）：prepare → 依赖 → 门禁 → make → 产物到 desktop/dist/
# 用法：bash desktop/scripts/build.sh [--skip-checks]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/.work/src"
SKIP_CHECKS=0
[ "${1:-}" = "--skip-checks" ] && SKIP_CHECKS=1

bash "$ROOT/scripts/prepare.sh"

VERSION="$(node -p "require('$SRC/package.json').version")"
echo "== 版本 $VERSION =="

cd "$SRC"
echo "== npm ci =="
npm ci --no-audit --no-fund

if [ "$SKIP_CHECKS" -eq 0 ]; then
    echo "== 门禁（lint / test） =="
    npm run lint
    npm run test
fi

echo "== electron-forge make =="
npm run make

DIST="$ROOT/dist"
mkdir -p "$DIST"
find "$SRC/out/make" -type f \( -name '*.dmg' -o -name '*.deb' -o -name '*.rpm' -o -name '*.zip' -o -name '*.exe' \) \
    -exec cp -f {} "$DIST/" \;

echo "== 产物 =="
ls -lh "$DIST"
