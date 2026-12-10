# MusicFree · B站歌单内置版（安卓版 overlay 仓库）

给官方 [MusicFree](https://github.com/maotoumao/MusicFree) **安卓版**打一个「开箱即用」的包：
APK 里内置 B站音源插件 + 你的 1563 首歌单，**首次启动自动装插件、自动导入歌单**，
首页换成参考 [MusicLake](https://github.com/caiyonglong/MusicLake) 的布局 + 「明前奶绿」配色。

> **MusicFree 还有 Windows 桌面版**（[MusicFreeDesktop](https://github.com/maotoumao/MusicFreeDesktop)）。
> 本仓库**只做安卓版**，不涉及桌面版；桌面版那边装的是同一份 `playlistout-bili.js` 插件 + 同一份歌单 JSON。

本仓库**不 fork 上游**，只维护「叠在上游之上的那层」（overlay）+ 构建自动化。
上游代码由构建脚本按 `config/upstream.txt` 里钉住的 ref 现场拉取，所以**上游更新只需要改一行 ref**。

## 目录

```
config/upstream.txt          上游仓库地址 + 钉住的 ref（改这里即可跟进上游）
overlay/
  assets/bundled/            随包内置：bilibili.js（官方插件）、playlistout-bili.js、playlist.json
  src/app/bootstrap/         bundledPlaylist.ts（首启播种）+ 测试
  src/core/plugin/           随包插件在 App 沙箱里的编译 / 导入测试
  src/pages/home/            首页整份替换：奶绿品牌头 + 我的 / 发现 / 榜单 / 收藏 四个 Tab
  patches/                   对上游源码的小改动（bootstrap 里加播种调用、eslint 忽略 android/）
  delete.txt                 被 overlay 整份替换掉、需要从上游删掉的旧文件清单
scripts/
  prepare.sh / prepare.ps1   拉上游 + 套 overlay（含删除清单）+ 打补丁
  build.sh / build.ps1       prepare → 依赖 → 校验 → 门禁 → 打包 → dist/
tools/
  verify-plugin.cjs          歌单插件 + 歌单离线验证（1563 首 / 取流 / 歌词）
  verify-bilibili-plugin.cjs 官方 bilibili 插件离线验证
  verify-lyric-timing.cjs    量插件取词耗时，对照 App 的 10 秒取词预算
  patch-lyric-speed.cjs      给插件打「取词提速」补丁（候选 / 总预算 / 单请求超时 / 版本号）
  patch-lyric-budget.cjs     补丁二：预算耗尽抛错，避免 App 写 24 小时「无歌词」负缓存
  install-and-verify.ps1     真机一键装包 + 打印播种证据（仓库验证走真机，不依赖模拟器）
  android-env.ps1            Windows 构建环境
  force-cmake-version.gradle Windows 专用 init 脚本（统一 cmake 版本 / 挪 .cxx / 关调试信息 / 限 Metro worker）
  NinjaWrapper.cs            Windows 专用 ninja 并发包装器（本机内存紧张时用）
.github/workflows/build-apk.yml   CI：push 即出包
```

## 首页改了什么

- **品牌头**：深橄榄绿 `#2E3926` 通栏 AppBar（汉堡 + MusicFree + 搜索）+ Tab「我的 / 发现 / 榜单 / 收藏」
- **我的**：入口行卡片（本地音乐 / 最近播放 / 我喜欢 / 下载管理，圆形图标槽 + 数量 + 圆形播放键）+ 我的歌单卡片（圆形封面 + 首数 + 箭头）
- **发现**：三个圆形入口（榜单 / 推荐歌单 / 搜索）+ 热门曲目轮播 Banner + 圆形封面横滑
- **榜单**：插件 `getTopLists` 的大卡片列表（序号 + 名称 + 描述），点进上游已有的榜单详情页
- **收藏**：沿用上游的远程歌单行

配色取自「明前奶绿」：深橄榄绿来自 LAPLACE 站点截图的主色聚类，
奶绿 `#EFFEE3` 来自官方聊天浮层 [laplace-live/chat-overlay](https://github.com/laplace-live/chat-overlay) 的用户名色。
「发现」Tab 文案上游没有对应 i18n key，按需求直接写中文，没有新增三语言 key。

## 歌词是怎么打通的

App 给插件取词的预算是 **10 秒**（`core/lyric` 的 `LYRIC_FETCH_TIMEOUT_MS`），而插件的回退路径原来最多
10 个候选 ×（搜索 + 取词）、单请求 8–10 秒——慢网下必然超时，App 里就表现为「没歌词」。
另外 App 在插件**成功返回空歌词**时会写 24 小时「无歌词」负缓存，旧版本留下的标记会让新版也一直没词。

本仓库的 overlay 做了三件事：

1. **插件提速补丁**（`tools/patch-lyric-speed.cjs`）：回退搜索加 7 秒总预算、单请求超时降到 5 秒、版本号升到 1.15.1
2. **预算耗尽抛错**（`tools/patch-lyric-budget.cjs`）：超时没拿到词时抛错，App 就不会写负缓存、下次播放重试
3. **首启清一次负缓存**（`src/app/bootstrap/bundledLyricReset.ts`）：删掉 `lyric/cache-v3/*.none`
4. **插件每次启动核对**（`bundledPlaylist.ts`）：内置插件源码变了（按 SHA-256 判定）就覆盖安装——换插件不用重装 App

实测（`node tools/verify-lyric-timing.cjs`）：带原平台 ID 0.35–0.9 秒拿到歌词；纯 B站条目回退 2.2 秒拿到歌词。

## 怎么更新

| 想改什么 | 改哪里 | 之后 |
|---|---|---|
| 跟进上游新版本 | `config/upstream.txt` 第二行换成新 ref | push，CI 出包 |
| 换插件版本 | 覆盖 `overlay/assets/bundled/playlistout-bili.js` | push |
| 换歌单 | 覆盖 `overlay/assets/bundled/playlist.json` | push |
| 改播种逻辑 | `overlay/src/app/bootstrap/bundledPlaylist.ts` | push |
| 改首页 | `overlay/src/pages/home/**`（整份替换；被替掉的旧文件记进 `overlay/delete.txt`） | push |

> 上游如果改了 `src/app/bootstrap/index.ts` 或 `.eslintrc.js` 的上下文，`overlay/patches/*.patch`
> 可能打不上——`prepare` 会直接报错，按提示重新生成补丁即可：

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
# 本机内存 / 提交内存紧张时：
$env:NINJA_JOBS='2'; $env:MUSICFREE_FORCE_CMAKE='1'; $env:MUSICFREE_MAX_WORKERS='2'
powershell -ExecutionPolicy Bypass -File scripts\build.ps1
```

产物在 `dist/`。签名读上游的 `android/keystore.properties`（本地放在 `.work/src/android/` 下，**不要提交**）。

## CI

`.github/workflows/build-apk.yml` 在 ubuntu 上跑：拉上游 → 套 overlay → `npm ci` →
跑两个插件校验脚本（联网，失败不挡构建）→ `tsc / eslint / depcruise / jest` → 打包 → 传 artifact。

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
**本仓库必须保持私有**；要公开分发 APK，请先换一份不含个人数据的歌单。

## 许可

上游 MusicFree 为 AGPL-3.0。本仓库是修改版的一部分，保留出处：
<https://github.com/maotoumao/MusicFree>。随包的 `bilibili.js` 来自上游示例插件仓库，
并打了一行本地补丁（把该插件自己的 axios 超时从安卓默认 2 秒放宽到 15 秒）。
首页布局参考 MusicLake（Apache-2.0），代码为自行实现。
