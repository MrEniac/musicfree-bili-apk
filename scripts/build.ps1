# 一键构建（Windows）：prepare → 依赖 → 校验 → 门禁 → 打包 → 产物到 dist\
# 用法：powershell -ExecutionPolicy Bypass -File scripts\build.ps1 [-Abis arm64-v8a,x86_64]
# 可选环境变量：
#   NINJA_JOBS=2                限制原生编译并发（本机内存紧张时用）
#   MUSICFREE_FORCE_CMAKE=1     传 init 脚本统一 cmake 版本 / 挪 .cxx / 关调试信息（Windows 长路径 + 省内存）
param([string]$Abis = 'arm64-v8a,x86_64')

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Src = Join-Path $Root '.work\src'

& "$PSScriptRoot\prepare.ps1"

Write-Host '== npm ci =='
Push-Location $Src
try {
    npm ci --no-audit --no-fund

    Write-Host '== 校验（插件 + 歌单） =='
    node "$Root\tools\verify-plugin.cjs" $Src
    node "$Root\tools\verify-bilibili-plugin.cjs" $Src

    Write-Host '== 门禁 =='
    npx tsc --noEmit
    npx eslint .
    npm run depcruise
    npx jest --maxWorkers=2

    Write-Host "== 构建 APK（$Abis） =="
    $gradleArgs = @('assembleRelease', "-PreactNativeArchitectures=$Abis", '--console=plain')
    if ($env:MUSICFREE_FORCE_CMAKE -eq '1') {
        $gradleArgs = @('-I', "$Root\tools\force-cmake-version.gradle") + $gradleArgs
    }
    & "$Src\android\gradlew.bat" @gradleArgs
} finally {
    Pop-Location
}

Write-Host '== 收集产物 =='
$dist = Join-Path $Root 'dist'
New-Item -ItemType Directory -Path $dist -Force | Out-Null
Copy-Item "$Src\android\app\build\outputs\apk\release\*.apk" $dist -Force
Get-ChildItem $dist | Select-Object Name, Length | Format-Table -AutoSize
