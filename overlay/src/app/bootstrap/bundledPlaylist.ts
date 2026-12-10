/**
 * 内置资源播种：首次启动把随包携带的插件装进插件目录，并把内置歌单导入成一个本地歌单
 * 全程静默、只跑一次（标记文件兜底）；任何一步失败都不影响启动，用户仍可在插件页手动安装 / 导入
 */
import {
    exists,
    readFileAssets,
    unlink,
    writeFile,
} from '@dr.pogodin/react-native-fs';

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
/** 播种完成标记：存在即不再跑 */
const FLAG_FILE = `${basePath}/bundled-playlist.done`;
/** 内置歌单建成后的标题 */
const PLAYLIST_TITLE = '分享歌单（B站音源）';

/** 逐个装内置插件；返回歌单插件装上的 platform（它失败则返回 null） */
async function installBundledPlugins(): Promise<string | null> {
    let playlistPlatform: string | null = null;
    for (const [index, { asset, fileName }] of BUNDLED_PLUGINS.entries()) {
        // 安装器只收路径，先把 assets 里的源码落到私有目录临时文件
        const tmpFile = `${basePath}/bundled-${fileName}`;
        const source = await readFileAssets(asset);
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
    const raw = await readFileAssets(PLAYLIST_ASSET);
    try {
        return await plugin.methods.importPlaylist(raw);
    } catch {
        // 插件导入抛错（JSON 形状不对 / 插件内部异常）：静默失败，等用户手动导入
        return null;
    }
}

/** 首次启动播种：装内置插件 + 建歌单导入内置曲目；恒 resolve */
export async function seedBundledPlaylist(): Promise<void> {
    if (await exists(FLAG_FILE)) {
        return;
    }
    const platform = await installBundledPlugins();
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
