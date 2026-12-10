# MusicFree · B站歌单内置版（overlay 仓库）

给官方 [MusicFree](https://github.com/maotoumao/MusicFree) 安卓版打一个「开箱即用」的包：
APK 里内置 B站音源插件 + 你的 1563 首歌单，**首次启动自动装插件、自动导入歌单**。

本仓库**不 fork 上游**，只维护「叠在上游之上的那层」（overlay）+ 构建自动化。
上游代码由构建脚本按 `config/upstream.txt` 里钉住的 ref 现场拉取，所以**上游更新只需要改一行 ref**。

## 目录

```
config/upstream.txt          上游仓库地址 + 钉住的 ref（改这里即可跟进上游）
overlay/
  assets/bundled/            随包内置：bilibili.js（官方插件）、playlistout-bili.js、playlist.json
  src/app/bootstrap/         bundledPlaylist.ts（首启播种）+ 测试
  src/core/plugin/           随包插件在 App 沙箱里的编译 / 导入测试
  patches/                   对上游源码的两处小改动（bootstrap 里加调用、eslint 忽略 android/）
scripts/
  prepare.sh / prepare.ps1   拉上游 + 套 overlay
  build.sh / build.ps1       prepare → 依赖 → 校验 → 门禁 → 打包 → dist/
tools/
  verify-plugin.cjs          歌单插件 + 歌单离线验证（1563 首 / 取流 / 歌词）
  verify-bilibili-plugin.cjs 官方 bilibili 插件离线验证
  install-and-verify.ps1     真机一键装包 + 打印播种证据
  android-env.ps1            Windows 构建环境
  force-cmake-version.gradle Windows 专用 init 脚本（统一 cmake 版本 / 挪 .cxx / 关调试信息）
  NinjaWrapper.cs            Windows 专用 ninja 并发包装器（本机内存紧张时用）
.github/workflows/build-apk.yml   CI：push 即出包
```

## 怎么更新

| 想改什么 | 改哪里 | 之后 |
|---|---|---|
| 跟进上游新版本 | `config/upstream.txt` 第二行换成新 ref | push，CI 出包 |
| 换插件版本 | 覆盖 `overlay/assets/bundled/playlistout-bili.js` | push |
| 换歌单 | 覆盖 `overlay/assets/bundled/playlist.json` | push |
| 改播种逻辑 | `overlay/src/app/bootstrap/bundledPlaylist.ts` | push |

> 上游如果改了 `src/app/bootstrap/index.ts` 或 `.eslintrc.js` 的上下文，`overlay/patches/*.patch`
> 可能打不上——`prepare` 会直接报错，按提示重新生成补丁即可（见下）。

### 重新生成补丁

```bash
# 在已套好 overlay 的源码树里
git diff -- src/app/bootstrap/index.ts > /path/to/overlay/patches/0001-bootstrap-hook.patch
git diff -- .eslintrc.js              > /path/to/overlay/patches/0002-eslint-ignore.patch
```

## 本地构建

Linux / macOS：

```bash
bash scripts/build.sh                 # arm64-v8a + x86_64（顺带出 universal）
bash scripts/build.sh arm64-v8a       # 只要手机包
```

Windows（PowerShell）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build.ps1
# 本机内存紧张 / 路径超长时：
$env:NINJA_JOBS='2'; $env:MUSICFREE_FORCE_CMAKE='1'
powershell -ExecutionPolicy Bypass -File scripts\build.ps1
```

产物在 `dist/`。签名读上游的 `android/keystore.properties`（本地放在 `.work/src/android/` 下，**不要提交**）。

## CI

`.github/workflows/build-apk.yml` 在 ubuntu 上跑：拉上游 → 套 overlay → `npm ci` →
跑两个插件校验脚本 → `tsc / eslint / depcruise / jest` → 打包 → 传 artifact。

签名走 GitHub Secrets（与上游发版一致）：

| Secret | 说明 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | keystore 文件的 base64 |
| `ANDROID_KEYSTORE_PASSWORD` | store 口令 |
| `ANDROID_KEY_ALIAS` | key 别名 |
| `ANDROID_KEY_PASSWORD` | key 口令 |

没配 secrets 时 CI 会用**临时 keystore** 出包（能装、不能正式分发），日志里会 warning。

## 隐私

`overlay/assets/bundled/playlist.json` 是你的真实歌单（1563 首 + B站视频对应关系）。
**建议把本仓库设为私有**；要公开分发 APK，请先换一份不含个人数据的歌单。

## 许可

上游 MusicFree 为 AGPL-3.0。本仓库是修改版的一部分，保留出处：
<https://github.com/maotoumao/MusicFree>。随包的 `bilibili.js` 来自上游示例插件仓库，
并打了一行本地补丁（把该插件自己的 axios 超时从安卓默认 2 秒放宽到 15 秒）。
