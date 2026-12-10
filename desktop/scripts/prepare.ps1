# 准备构建目录（Windows 桌面版）：克隆 / 更新上游到 desktop\.work\src，套上 overlay
# 用法：powershell -ExecutionPolicy Bypass -File desktop\scripts\prepare.ps1 [上游 ref]
param([string]$Ref = '')

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot          # desktop\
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
    git clone $UpstreamUrl $Src
    git -C $Src checkout -q $Ref
}
git -C $Src submodule update --init --recursive

Write-Host '== 套 overlay（整份替换 / 新增文件） =='
$overlay = Join-Path $Root 'overlay'
foreach ($item in (Get-ChildItem $overlay -Force)) {
    # delete.txt / patches 是给 prepare 自己用的，不进源码树
    if ($item.Name -in 'delete.txt', 'patches') { continue }
    $target = Join-Path $Src $item.Name
    if ($item.PSIsContainer) {
        # 目录：把内容合并进上游同名目录（直接 Copy-Item 目录会套成 src\src）
        Copy-Item (Join-Path $item.FullName '*') $target -Recurse -Force
    } else {
        Copy-Item $item.FullName $target -Force
    }
    Write-Host "  overlay $($item.Name)"
}

# 被 overlay 整份替换掉、需要从上游删掉的旧文件（清单见 desktop\overlay\delete.txt）
$deleteFile = Join-Path $overlay 'delete.txt'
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

# 可选补丁（目前桌面版没有补丁，目录不存在就跳过）
$patchDir = Join-Path $overlay 'patches'
if (Test-Path -LiteralPath $patchDir) {
    foreach ($patch in (Get-ChildItem $patchDir -Filter '*.patch')) {
        Write-Host "  apply $($patch.Name)"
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
}

Write-Host "== 完成：$Src =="
