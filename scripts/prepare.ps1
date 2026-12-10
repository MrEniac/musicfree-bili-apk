# 准备构建目录（Windows）：克隆 / 更新上游到 .work\src，套上 overlay
# 用法：powershell -ExecutionPolicy Bypass -File scripts\prepare.ps1 [上游 ref]
param([string]$Ref = '')

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$lines = Get-Content "$Root\config\upstream.txt"
$UpstreamUrl = $lines[0].Trim()
if (-not $Ref) { $Ref = $lines[1].Trim() }

$Work = Join-Path $Root '.work'
$Src = Join-Path $Work 'src'

Write-Host "== 上游 $UpstreamUrl @ $Ref =="
New-Item -ItemType Directory -Path $Work -Force | Out-Null
if (Test-Path (Join-Path $Src '.git')) {
    git -C $Src fetch origin
    git -C $Src checkout -q $Ref
} else {
    git clone --recurse-submodules $UpstreamUrl $Src
    git -C $Src checkout -q $Ref
}
git -C $Src submodule update --init --recursive

Write-Host '== 套 overlay =='
$assets = Join-Path $Src 'android\app\src\main\assets\bundled'
New-Item -ItemType Directory -Path $assets -Force | Out-Null
Copy-Item "$Root\overlay\assets\bundled\*" $assets -Force
Copy-Item "$Root\overlay\src\app\bootstrap\bundledPlaylist.ts" (Join-Path $Src 'src\app\bootstrap') -Force
Copy-Item "$Root\overlay\src\app\bootstrap\bundledPlaylist.test.ts" (Join-Path $Src 'src\app\bootstrap') -Force
Copy-Item "$Root\overlay\src\core\plugin\bundledPluginSandbox.test.ts" (Join-Path $Src 'src\core\plugin') -Force

Get-ChildItem "$Root\overlay\patches\*.patch" | ForEach-Object {
    Write-Host "  apply $($_.Name)"
    git -C $Src apply --whitespace=nowarn $_.FullName
}

Write-Host "== 完成：$Src =="
