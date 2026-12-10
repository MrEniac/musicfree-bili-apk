# 一键构建 Windows 桌面版：prepare → 依赖 → 门禁 → 打包 → 产物到 desktop\dist\
# 用法：powershell -ExecutionPolicy Bypass -File desktop\scripts\build.ps1 [-SkipChecks]
# 可选环境变量：
#   ISCC=C:\Program Files (x86)\Inno Setup 6\ISCC.exe   指定 Inno Setup 编译器（缺省自动找）
#   MUSICFREE_SKIP_INSTALLER=1                          只出免安装 zip，不编安装包
param([switch]$SkipChecks)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot          # desktop\
$Src = Join-Path $Root '.work\src'

& "$PSScriptRoot\prepare.ps1"

$version = (Get-Content (Join-Path $Src 'package.json') -Raw | ConvertFrom-Json).version
Write-Host "== 版本 $version =="

Push-Location $Src
try {
    Write-Host '== npm ci =='
    npm ci --no-audit --no-fund

    if (-not $SkipChecks) {
        Write-Host '== 门禁（lint / test） =='
        npm run lint
        npm run test
    }

    Write-Host '== electron-forge package =='
    npm run package
} finally {
    Pop-Location
}

$out = Join-Path $Src 'out\MusicFree-win32-x64'
if (-not (Test-Path $out)) { throw "没找到打包目录：$out" }

$dist = Join-Path $Root 'dist'
New-Item -ItemType Directory -Path $dist -Force | Out-Null

Write-Host '== 免安装版 zip =='
$zip = Join-Path $dist "MusicFree-$version-win32-x64-portable.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path $out -DestinationPath $zip -Force

if ($env:MUSICFREE_SKIP_INSTALLER -ne '1') {
    $iscc = $env:ISCC
    if (-not $iscc) {
        $iscc = @(
            'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
            'C:\Program Files\Inno Setup 6\ISCC.exe'
        ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    }
    if ($iscc) {
        Write-Host "== Inno Setup 安装包（$iscc） =="
        & $iscc "/DMyAppVersion=$version" (Join-Path $Src 'release\build-windows.iss')
        Copy-Item (Join-Path $Src 'out\MusicFreeSetup.exe') (Join-Path $dist "MusicFree-$version-win32-x64-setup.exe") -Force
    } else {
        Write-Host '!! 没找到 ISCC.exe，跳过安装包（装 Inno Setup 6，或设 $env:ISCC 指向它）'
    }
}

Write-Host '== 产物 =='
Get-ChildItem $dist | Select-Object Name, @{n='MB';e={[math]::Round($_.Length/1MB,1)}} | Format-Table -AutoSize
