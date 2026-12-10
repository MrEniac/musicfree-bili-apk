/**
 * 内置资源播种：装随包携带的插件，并把内置歌单导入成一个本地歌单
 * 插件每次启动都核对（APK 换了插件源码要能覆盖装上）；歌单只导一次（标记文件兜底）
 * 全程静默；任何一步失败都不影响启动，用户仍可在插件页手动安装 / 导入
 */
import {
    exists,
    readFileAssets,
    unlink,
    writeFile,
} from '@dr.pogodin/react-native-fs';
import CryptoJS from 'crypto-js';

import { playlist } from '@/core/playlist';
import { pluginManager } from '@/core/plugin';
import { basePath } from '@/infra/paths';

import type { MusicItem } from '@/types';

/**
 * 随包携带的插件源码（android/app/src/main/assets 下）：
 * - bilibili：官方 B站音源插件，供「路由方式 = plugin」时取流，以及 B站搜索 / 榜单
 * - playlistout-bili：PlaylistOut→B站 定向插件，负责导入内置歌单，默认自己取流
 */
const BUNDLED_PLUGINS: readonly { asset: string; fileName: string }[] = [
    { asset: 'bundled/bilibili.js', fileName: 'bilibili.js' },
    { asset: 'bundled/playlistout-bili.js', fileName: 'playlistout-bili.js' },
];

/** 负责导入内置歌单的插件在 BUNDLED_PLUGINS 里的下标；它装失败就不播种 */
const PLAYLIST_PLUGIN_INDEX = 1;
/** 随包携带的歌单（已匹配好 B站视频，导入不触发搜索） */
const PLAYLIST_ASSET = 'bundled/playlist.json';
/** 播种完成标记：存在即不再导歌单 */
const FLAG_FILE = `${basePath}/bundled-playlist.done`;
/** 内置歌单建成后的标题 */
const PLAYLIST_TITLE = '分享歌单（B站音源）';

/** 逐个核对内置插件；返回歌单插件的 platform（它不可用时返回 null） */
async function ensureBundledPlugins(): Promise<string | null> {
    let playlistPlatform: string | null = null;
    for (const [index, { asset, fileName }] of BUNDLED_PLUGINS.entries()) {
        const source = await readFileAssets(asset);
        // 已装的就是这份源码（插件 hash = SHA256(源码)）：跳过，免得每次启动都重写文件
        const installed = pluginManager
            .getAll()
            .find(plugin => plugin.hash === CryptoJS.SHA256(source).toString());
        if (installed) {
            if (index === PLAYLIST_PLUGIN_INDEX) {
                playlistPlatform = installed.platform;
            }
            continue;
        }
        // 安装器只收路径，先把 assets 里的源码落到私有目录临时文件
        const tmpFile = `${basePath}/bundled-${fileName}`;
        await writeFile(tmpFile, source, 'utf8');
        try {
            const results = await pluginManager.installFromFile(tmpFile, {
                fileName,
            });
            const ok = results.find(r => r.ok);
            if (index === PLAYLIST_PLUGIN_INDEX && ok && ok.ok) {
                playlistPlatform = ok.platform;
            }
        } finally {
            await unlink(tmpFile).catch(() => undefined);
        }
    }
    return playlistPlatform;
}

/** 调插件的导入方法把内置歌单解析成曲目；插件不可用时返回 null */
async function importBundledPlaylist(
    platform: string,
): Promise<MusicItem[] | null> {
    const plugin = pluginManager.getByPlatform(platform);
    if (!plugin) {
        return null;
    }
    try {
        await plugin.load();
    } catch {
        // 编译失败：下方 state 检查统一拦
    }
    if (plugin.state !== 'ready') {
        return null;
    }
    let raw: string;
    try {
        raw = await readFileAssets(PLAYLIST_ASSET);
    } catch {
        // 没随包带歌单（公开构建 / 仓库不提交个人歌单）：静默跳过，用户自己导入
        return null;
    }
    try {
        return await plugin.methods.importPlaylist(raw);
    } catch {
        // 插件导入抛错（JSON 形状不对 / 插件内部异常）：静默失败，等用户手动导入
        return null;
    }
}

/** 启动播种：核对内置插件 +（首次）建歌单导入内置曲目；恒 resolve */
export async function seedBundledPlaylist(): Promise<void> {
    const platform = await ensureBundledPlugins();
    if (await exists(FLAG_FILE)) {
        return;
    }
    if (!platform) {
        return;
    }
    const items = await importBundledPlaylist(platform);
    if (!items || items.length === 0) {
        return;
    }
    // 用户可能已经自己导入过同名歌单：命中就只补插件，不再建第二份
    const existsAlready = playlist
        .getLocalPlaylists()
        .some(sheet => sheet.title === PLAYLIST_TITLE);
    if (!existsAlready) {
        const id = await playlist.createLocalPlaylist({ title: PLAYLIST_TITLE });
        await playlist.addMusicToLocalPlaylist(id, items);
    }
    await writeFile(FLAG_FILE, new Date().toISOString(), 'utf8');
}
