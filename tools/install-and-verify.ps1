# 装 APK 到真机并采集「首启播种」证据（需要手机已开 USB 调试并授权）
# 用法：powershell -ExecutionPolicy Bypass -File tools\install-and-verify.ps1
#   可选参数：-Apk <apk 路径>  -KeepData（不清数据，保留已装应用）
param(
    [string]$Apk = '',
    [switch]$KeepData
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot\android-env.ps1"

$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
if (-not $Apk) {
    $Apk = Join-Path $root 'MusicFree-手机版\MusicFree-1.0.1-B站歌单版-arm64-v8a.apk'
}
if (-not (Test-Path $Apk)) { throw "APK 不存在：$Apk" }

Write-Host '== 设备 =='
& $adb devices
$devices = (& $adb devices) | Where-Object { $_ -match '\tdevice$' }
if (-not $devices) { throw '没有已授权的设备：先插线、打开 USB 调试并在手机上点允许' }

$pkg = 'fun.upup.musicfree'
$filesDir = "/sdcard/Android/data/$pkg/files"

Write-Host '== 卸载旧包（签名不同，必须先卸） =='
if (-not $KeepData) { & $adb uninstall $pkg | Out-Host }

Write-Host "== 安装 $Apk =="
& $adb install -r $Apk | Out-Host
if ($LASTEXITCODE -ne 0) { throw '安装失败' }

Write-Host '== 启动 App =='
& $adb shell monkey -p $pkg -c android.intent.category.LAUNCHER 1 | Out-Host

# 播种 = 装插件 + 导入 1563 首，首次启动要跑几秒到几十秒
Write-Host '== 等待播种完成（最多 90 秒） =='
$flag = "$filesDir/bundled-playlist.done"
$done = $false
for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep -Seconds 2
    $exists = (& $adb shell "test -f $flag && echo yes" 2>$null) -match 'yes'
    if ($exists) { $done = $true; break }
}

Write-Host '== 证据 =='
Write-Host "-- 插件目录 $filesDir/plugins --"
& $adb shell "ls -l $filesDir/plugins" | Out-Host
Write-Host "-- 播种标记 $flag --"
& $adb shell "ls -l $flag" | Out-Host
Write-Host '-- 插件源码里的平台名（确认装的是 B站插件） --'
& $adb shell "grep -a -m1 'platform:' $filesDir/plugins/*.js" | Out-Host

if ($done) {
    Write-Host "`n播种标记已写入：插件安装 + 歌单导入都跑完了。" -ForegroundColor Green
} else {
    Write-Host "`n90 秒内没等到播种标记：App 可能还在导歌单，或播种失败。" -ForegroundColor Yellow
    Write-Host '排查：adb logcat -d | Select-String -Pattern "musicfree|PlaylistOut"'
}

Write-Host "`n接下来在手机上确认：侧边栏「插件管理」有「PlaylistOut→B站」、歌单里有 1563 首、点一首能播。"
