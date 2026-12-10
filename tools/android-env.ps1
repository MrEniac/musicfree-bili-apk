# 构建环境（Windows）：只负责把 Android SDK 路径指对，其余按需覆盖
# 用法：. .\tools\android-env.ps1
$Root = Split-Path -Parent $PSScriptRoot

if (-not $env:ANDROID_HOME) {
    # 优先用仓库里自带的 SDK（如果有），否则用 Android Studio 默认位置
    $env:ANDROID_HOME = if (Test-Path "$Root\.android-sdk") {
        "$Root\.android-sdk"
    } else {
        "$env:LOCALAPPDATA\Android\Sdk"
    }
}
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME

# 仅当本机把 SDK 装在仓库里、且需要绕开 JNA 临时目录限制时才用得到：
# 把 prefab 自带版本的 jnidispatch.dll 预置到 boot library path
if (Test-Path "$Root\.jna-prefab\win32-x86-64") {
    $env:JAVA_TOOL_OPTIONS = "-Djna.boot.library.path=$Root\.jna-prefab\win32-x86-64 -Djna.nounpack=true"
}

Write-Host "ANDROID_HOME=$env:ANDROID_HOME"
