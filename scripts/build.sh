#!/usr/bin/env bash
# 一键构建：prepare → 依赖 → 校验 → 打包 → 产物到 dist/
# 用法：scripts/build.sh [abi 列表，缺省 arm64-v8a,x86_64]
# 签名：读 android/keystore.properties（本地）或环境变量（CI）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ABIS="${1:-arm64-v8a,x86_64}"
SRC="$ROOT/.work/src"

bash "$ROOT/scripts/prepare.sh"

echo "== npm ci =="
cd "$SRC"
npm ci --no-audit --no-fund

echo "== 校验（插件 + 歌单） =="
node "$ROOT/tools/verify-plugin.cjs" "$SRC"
node "$ROOT/tools/verify-bilibili-plugin.cjs" "$SRC"

echo "== 门禁 =="
npx tsc --noEmit
npx eslint .
npm run depcruise
npx jest --maxWorkers=2

echo "== 构建 APK（$ABIS） =="
cd "$SRC/android"
./gradlew assembleRelease "-PreactNativeArchitectures=$ABIS" --console=plain

echo "== 收集产物 =="
mkdir -p "$ROOT/dist"
cp -f "$SRC"/android/app/build/outputs/apk/release/*.apk "$ROOT/dist/"
ls -l "$ROOT/dist"
