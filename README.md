# MusicFree · B站增强版（Windows 桌面版 + 安卓手机版）

在官方 [MusicFree](https://github.com/maotoumao/MusicFree) 之上加一层「B站音源」能力的修改版合集，
**一个仓库同时管两端**：

| | 🖥 Windows 桌面版 | 📱 安卓手机版 |
|---|---|---|
| 上游 | [MusicFreeDesktop](https://github.com/maotoumao/MusicFreeDesktop) | [MusicFree](https://github.com/maotoumao/MusicFree) |
| 本仓库位置 | [`desktop/`](desktop) | 仓库根目录（`overlay/`、`scripts/`、`tools/`） |
| 拿到手的形式 | 源码 overlay，自己构建 | 源码 overlay + **现成 APK**（[`release/android/`](release/android)） |
| B站插件 | 装好后手动装 `playlistout-bili.js` | APK 内置，首次启动自动装 |
| 歌单 | 手动导入 | 首次启动自动播种（歌单文件自备，见下文） |

本仓库**不 fork 上游**，只维护「叠在上游之上的那层」（overlay）+ 构建脚本。
上游源码由构建脚本按 `config/upstream.txt` 里钉住的 ref 现场拉取，所以**跟进上游只需要改一行 ref**。

---

## 装起来用

### 📱 手机版：直接下 APK

| 机型 | 文件 | 大小 |
|---|---|---|
| 近几年的大部分手机（64 位 ARM） | [MusicFree-1.0.1-B站歌单版-arm64-v8a.apk](https://github.com/MrEniac/musicfree-bili-apk/raw/main/release/android/MusicFree-1.0.1-B%E7%AB%99%E6%AD%8C%E5%8D%95%E7%89%88-arm64-v8a.apk) | 27 MiB |
| 不确定机型 / 想一次装全 | [MusicFree-1.0.1-B站歌单版-universal.apk](https://github.com/MrEniac/musicfree-bili-apk/raw/main/release/android/MusicFree-1.0.1-B%E7%AB%99%E6%AD%8C%E5%8D%95%E7%89%88-universal.apk) | 67 MiB |
| 模拟器 / x86 平板 | [MusicFree-1.0.1-B站歌单版-x86_64.apk](https://github.com/MrEniac/musicfree-bili-apk/raw/main/release/android/MusicFree-1.0.1-B%E7%AB%99%E6%AD%8C%E5%8D%95%E7%89%88-x86_64.apk) | 28 MiB |

1. 先卸载手机上已有的官方 MusicFree（签名不同，不能覆盖安装）
2. 装对应 ABI 的 APK
3. 首次启动等几秒：自动装两个内置插件 → 建歌单并导入（**前提是构建时带了歌单**，见[插件与歌单](#插件与歌单)）

没自动播种成功也不影响用：插件管理 → 右上角添加插件 → 从本地安装 `bilibili.js` / `playlistout-bili.js`，
再到插件页面导入歌单 JSON 即可。

### 🖥 Windows 版：构建后安装

仓库里只放**源码改动**，不放安装包（安装包 280 MB，且未签名）。构建：

```powershell
powershell -ExecutionPolicy Bypass -File desktop\scripts\build.ps1
# 产物在 desktop\dist\：
#   MusicFree-1.0.1-win32-x64-setup.exe       安装包（需要 Inno Setup 6；没装就只出 zip）
#   MusicFree-1.0.1-win32-x64-portable.zip    免安装版，解压即用
```

装好之后**必须手动装 B站插件**，否则 B站相关功能都不可用：
左下角「插件管理」→ 右上角「安装插件」→ 本地安装 → 选 `playlistout-bili.js`。

---

## 改了什么

### 🖥 Windows 桌面版

| 功能 | 说明 |
|---|---|
| 本地歌单倒序 + 分页 | 默认按加入时间倒序，每页 20 首（`PlaylistPager`） |
| 「B站热歌」页 | 侧边栏新入口，按音乐区 / 鬼畜区 / 流行展示 B站热门音乐 |
| 搜索结果卡片网格 | B站插件的搜索结果改成封面卡片网格（`BiliCard`） |
| 选择 B站音源 | 歌曲右键菜单（仅 `PlaylistOut→B站` 插件的歌）：搜候选视频并指定，选中后同步更新标题与封面，并**原地重新取源**（保留播放进度与状态） |
| 多P视频选集 | 播放队列里 B站多P视频可展开分P列表直接选集；顺序播放时自动按分P依次播（随机播放不按分P走） |
| B站歌词兜底 | 官方 bilibili 插件没有 `getLyric`；B站条目改由 `PlaylistOut→B站` 插件按标题 / 分P歌名匹配歌词，条目自带的 `rawLrc` 优先使用 |
| 抽屉误触修复 | 打开播放队列抽屉的那一下点击不再被当成「点击外部」又关掉（监听延后 150ms 挂载） |

三语文案（简 / 繁 / 英）都补齐了对应 i18n key，改动记录在上游 `CHANGELOG.md` 的 `Unreleased` 段。

### 📱 手机版

- **开箱即用**：APK 内置 B站音源插件（`bilibili.js`）+ 歌单插件（`playlistout-bili.js`）+ 歌单（`playlist.json`），
  首次启动自动装插件、建歌单、导入，**导入不触发搜索**（每首都预先匹配好 B站视频）
- **首页整份替换**：参考 [MusicLake](https://github.com/caiyonglong/MusicLake) 的布局 + 「明前奶绿」配色
  - 品牌头：深橄榄绿 `#2E3926` 通栏 AppBar + 搜索
  - 四个 Tab：我的 / 发现 / 榜单 / 收藏
  - 我的 = 入口行卡片（本地音乐 / 最近播放 / 我喜欢 / 下载管理）+ 圆形封面歌单卡片
  - 发现 = 三个圆形入口 + 热门曲目轮播 + 圆形封面横滑
  - 榜单 = 插件 `getTopLists` 的大卡片列表（封面 + 序号 + 名称 + 描述）
- **B站多P（分P）选择**：歌曲「更多」面板里多一行「选择 B 站分P」（插件提供 `getVideoParts` 时才出现），
  选中后弹出分P列表（`P2 第二P` 这样带标题），也可「恢复默认（不指定分P）」。
  选中的分P写在条目自己的 `_biliPart` 字段上、**随本地歌单持久化**，
  插件取流 / 取词时按这个分P走（安卓沙箱没有桌面版那套插件 KV 存储，所以不靠插件记）。
  逻辑收在 `biliPart.ts`（能力探测 / 读写分P / 文案）+ `useBiliPartAction.ts`（动作），
  `MusicItemOptionsPanel.tsx` 只挂一行入口。
- **播放队列分 P**：点 B 站条目旁的箭头展开或收起分 P，点一 P 立即播放。
  列表循环时，「下一曲」和自然播完都会先进入同一视频的下一 P，最后一 P 播完后进入队列下一首。
  随机模式按歌曲切换，单曲循环自然播完会重播当前分 P。
- **歌词打通**：App 给插件取词的预算是 10 秒，原插件回退路径最多 10 个候选 × 8–10 秒，慢网必超时 →「没歌词」；
  并且插件**成功返回空歌词**时 App 会写 24 小时负缓存，旧标记会让新版也一直没词。本仓库做了四件事：
  1. 取词提速补丁：回退搜索加 7 秒总预算、单请求超时降到 5 秒
  2. 预算耗尽抛错：不写负缓存，下次播放重试
  3. 首启清一次历史负缓存（`lyric/cache-v3/*.none`）
  4. 插件每次启动按 SHA-256 核对内置源码，变了就覆盖安装（换插件不用重装 App）

  实测：带原平台 ID 0.35–0.9 秒拿到歌词；纯 B站条目回退 2.2 秒拿到歌词。

---

## 仓库结构

```
# ── 安卓手机版（仓库根目录）──
config/upstream.txt          上游仓库地址 + 钉住的 ref（改这里即可跟进上游）
overlay/
  assets/bundled/            随包内置：bilibili.js、playlistout-bili.js（playlist.json 不入库）
  assets/playlist.example.json  歌单格式示例
  src/app/bootstrap/         bundledPlaylist.ts（首启播种）+ bundledLyricReset.ts + bundledTheme.ts + 测试
  src/core/plugin/           随包插件在 App 沙箱里的编译 / 导入测试
  src/pages/home/            首页整份替换：奶绿品牌头 + 四个 Tab
  src/widgets/overlays/      B站分P选择：biliPart.ts + useBiliPartAction.ts + 测试 + 面板里的一行入口
  patches/                   对上游源码的小改动（bootstrap 里加播种调用、eslint 忽略 android/）
  delete.txt                 被 overlay 整份替换掉、需要从上游删掉的旧文件清单
scripts/
  prepare.sh / prepare.ps1   拉上游 + 套 overlay（含删除清单）+ 打补丁
  build.sh / build.ps1       prepare → 依赖 → 校验 → 门禁 → 打包
tools/
  verify-plugin.cjs          歌单插件 + 歌单离线验证（没有歌单时自动跳过歌单部分）
  verify-bilibili-plugin.cjs 官方 bilibili 插件离线验证
  verify-lyric-timing.cjs    量插件取词耗时，对照 App 的 10 秒取词预算
  patch-lyric-speed.cjs      取词提速补丁
  patch-lyric-budget.cjs     预算耗尽抛错补丁
  install-and-verify.ps1     真机一键装包 + 打印播种证据
  android-env.ps1 / force-cmake-version.gradle / NinjaWrapper.cs   Windows 构建环境

# ── Windows 桌面版 ──
desktop/
  config/upstream.txt        上游 MusicFreeDesktop + 钉住的 ref
  overlay/                   整份替换 / 新增的文件，目录结构与上游根目录一致
    src/…                    20 个改动文件 + 9 个新增文件（BiliCard / BiliHotPage / BiliSourcePickerModal / PlaylistPager 组件 + biliParts.ts）
    res/lang/*.json          三语文案
    CHANGELOG.md             改动记录
  scripts/prepare.sh|ps1     拉上游 + 套 overlay
  scripts/build.sh|ps1       prepare → npm ci → lint / test → electron-forge package →（Windows）Inno Setup 安装包 + 免安装 zip

# ── 产物 ──
release/android/*.apk        手机版三个 ABI 的成品 APK

# ── CI ──
.github/workflows/build-apk.yml      push 即出 APK（ubuntu）
.github/workflows/build-desktop.yml   手动触发出 Windows 免安装版（windows-latest）
```

---

## 插件与歌单

**歌单是个人数据，不入库。** `overlay/assets/bundled/playlist.json`（1563 首 + B站视频对应关系）已从版本库移除，
构建时自备：

```bash
cp 你的歌单.json overlay/assets/bundled/playlist.json   # 已被 .gitignore 忽略，不会误提交
```

格式见 [`overlay/assets/playlist.example.json`](overlay/assets/playlist.example.json)：
每首需要 `title / artist / album / duration / artwork / bvid / cid`，
`bvid + cid` 齐全时导入**不触发搜索**（否则 App 会逐首去搜 B站，慢且容易失败）。

没有这个文件时构建照常通过，只是 APK **不会自动播种歌单**（App 侧静默跳过，插件照常内置）。

| 文件 | 作用 | 装在哪 |
|---|---|---|
| `bilibili.js` | 官方 B站音源插件（搜索 / 播放 / 榜单 / 专辑 / 歌手 / 评论） | 两端 |
| `playlistout-bili.js` | PlaylistOut→B站 定向插件：导入歌单、自己取流、歌词、分P列表缓存 | 两端 |
| `playlist.json` | 你的歌单（个人数据） | 手机版随包 / 桌面版手动导入 |

随包的 `bilibili.js` 打了一行本地补丁：把它自己的 axios 超时从安卓默认 2 秒放宽到 15 秒。
手机版默认由 `playlistout-bili.js` 自己取流；想让 B站音源交给官方 bilibili 插件播放，
在「PlaylistOut→B站」的插件设置里把「路由方式」改成 `plugin`。

---

## 改完之后怎么更新

| 想改什么 | 改哪里 | 之后 |
|---|---|---|
| 跟进安卓上游新版本 | `config/upstream.txt` 第二行换成新 ref | push，CI 出包 |
| 跟进桌面上游新版本 | `desktop/config/upstream.txt` 第二行换成新 ref | 手动跑 Build Desktop |
| 换插件版本 | 覆盖 `overlay/assets/bundled/playlistout-bili.js`（手机版随包）；桌面版把新插件发给用户重装 | push |
| 换歌单 | 覆盖 `overlay/assets/bundled/playlist.json`（本地文件，不提交） | 本地构建 |
| 改手机版首页 | `overlay/src/pages/home/**`（整份替换；被替掉的旧文件记进 `overlay/delete.txt`） | push |
| 改桌面版界面 | 改完 `desktop/.work/src` 后，把改动文件同步回 `desktop/overlay/` | 手动跑 Build Desktop |

> 上游如果改了 `src/app/bootstrap/index.ts` 或 `.eslintrc.js` 的上下文，`overlay/patches/*.patch` 可能打不上——
> `prepare` 会直接报错，按提示重新生成补丁即可：
>
> ```bash
> # 在已套好 overlay 的源码树里
> git diff -- src/app/bootstrap/index.ts > /path/to/overlay/patches/0001-bootstrap-hook.patch
> git diff -- .eslintrc.js              > /path/to/overlay/patches/0002-eslint-ignore.patch
> ```

---

## 本地构建

### 安卓手机版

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

### Windows 桌面版

```powershell
powershell -ExecutionPolicy Bypass -File desktop\scripts\build.ps1
powershell -ExecutionPolicy Bypass -File desktop\scripts\build.ps1 -SkipChecks   # 跳过 lint / test
$env:MUSICFREE_SKIP_INSTALLER='1'; powershell -ExecutionPolicy Bypass -File desktop\scripts\build.ps1   # 只要免安装 zip
```

- 需要 Node 22；出安装包还需要 [Inno Setup 6](https://jrsoftware.org/isinfo.php)（或用 `$env:ISCC` 指定 `ISCC.exe`）
- 产物在 `desktop/dist/`
- Linux / macOS 用 `bash desktop/scripts/build.sh`（出 dmg / deb / rpm）

> 仓库里所有 `.ps1` 都带 UTF-8 BOM。Windows PowerShell 5.1 会按 GBK 读无 BOM 的脚本，
> 中文注释末尾的字节可能把下一行吞进注释里，导致变量为空——改完脚本记得保留 BOM。

---

## CI

| 工作流 | 触发 | 产物 |
|---|---|---|
| [build-apk.yml](.github/workflows/build-apk.yml) | push 到 `main` / 手动 | 三个 ABI 的 APK（artifact，保留 30 天） |
| [build-desktop.yml](.github/workflows/build-desktop.yml) | 仅手动 | Windows 免安装 zip（artifact，保留 30 天） |

安卓 CI 在 ubuntu 上跑：拉上游 → 套 overlay → `npm ci` → 跑两个插件校验脚本（联网，失败不挡构建）→
`tsc / eslint / depcruise / jest` → 打包 → 传 artifact。

签名走 GitHub Secrets（与上游发版一致）：

| Secret | 说明 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | keystore 文件的 base64 |
| `ANDROID_KEYSTORE_PASSWORD` | store 口令 |
| `ANDROID_KEY_ALIAS` | key 别名 |
| `ANDROID_KEY_PASSWORD` | key 口令 |

没配 secrets 时 CI 会用**临时 keystore** 出包（能装、不能正式分发），日志里会 warning。

---

## 已知问题

- **安装包未签名**：Windows 会提示「已阻止」，点「更多信息」→「仍要运行」
- **B站接口有风控**：搜索或榜单偶尔失败，稍后重试即可
- **歌词来源**：来自 QQ音乐 / 网易云公开接口，部分歌没有；B站条目靠标题 / 分P歌名匹配，可能匹配到同名歌
- **音源来自 B站视频**：仅供个人学习使用，请遵守相关平台规则

---

## 隐私

- 本地的独立歌单文件 `overlay/assets/bundled/playlist.json` 由 Git 忽略。
- 本仓库提供的 B 站歌单版 APK 内嵌构建时使用的歌单，APK 持有者可以读取该歌单。

## 许可

上游 MusicFree / MusicFreeDesktop 为 AGPL-3.0。本仓库是修改版的一部分，保留出处：
<https://github.com/maotoumao/MusicFree>、<https://github.com/maotoumao/MusicFreeDesktop>。
随包的 `bilibili.js` 来自上游示例插件仓库。
首页布局参考 MusicLake（Apache-2.0），代码为自行实现。
