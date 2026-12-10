# 准备构建目录（Windows）：克隆 / 更新上游到 .work\src，套上 overlay
# 用法：powershell -ExecutionPolicy Bypass -File scripts\prepare.ps1 [上游 ref]
param([string]$Ref = '')

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$lines = Get-Content (Join-Path $Root 'config\upstream.txt')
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
$assetsDir = Join-Path $Src 'android\app\src\main\assets\bundled'
New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null
Copy-Item (Join-Path $Root 'overlay\assets\bundled\*') $assetsDir -Force
# 个人歌单不入库：没有 playlist.json 就不播种歌单（App 侧静默跳过），插件照常内置
if (-not (Test-Path (Join-Path $Root 'overlay\assets\bundled\playlist.json'))) {
    Write-Host '  !! 没有 overlay\assets\bundled\playlist.json：本次 APK 不会自动播种歌单（格式见 overlay\assets\playlist.example.json）'
}

# overlay\src 整棵覆盖到上游 src（新增 / 整份替换的页面都在这里）
$overlaySrc = Join-Path $Root 'overlay\src'
Copy-Item (Join-Path $overlaySrc '*') (Join-Path $Src 'src') -Recurse -Force

# 被 overlay 整份替换掉的上游旧文件要删掉（清单见 overlay\delete.txt）
$deleteFile = Join-Path $Root 'overlay\delete.txt'
if (Test-Path -LiteralPath $deleteFile) {
    foreach ($rel in (Get-Content -LiteralPath $deleteFile)) {
        if (-not $rel.Trim()) { continue }
        $target = Join-Path $Src $rel.Trim()
        if (Test-Path -LiteralPath $target) {
            Remove-Item -LiteralPath $target -Force
            Write-Host "  delete $rel"
        }
    }
}

foreach ($patch in (Get-ChildItem (Join-Path $Root 'overlay\patches') -Filter '*.patch')) {
    Write-Host "  apply $($patch.Name)"
    # 幂等：补丁已打过就跳过（重复跑 prepare 不该失败）
    # --check 失败会往 stderr 写「patch does not apply」，Stop 模式下会变成终止错误，这里临时放宽
    $prevPreference = $ErrorActionPreference
    $ErrorActionPreference = 'SilentlyContinue'
    git -C $Src apply --check --whitespace=nowarn $patch.FullName | Out-Null
    $canApply = $LASTEXITCODE -eq 0
    $ErrorActionPreference = $prevPreference
    if ($canApply) {
        git -C $Src apply --whitespace=nowarn $patch.FullName
    } else {
        Write-Host '    (already applied, skip)'
    }
}

Write-Host "== 完成：$Src =="
