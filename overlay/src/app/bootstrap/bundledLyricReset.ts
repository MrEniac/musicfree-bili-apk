/**
 * 一次性清掉历史「无歌词」标记（lyric/cache-v3/*.none）
 * App 会在插件成功返回空歌词时写 24 小时负缓存；旧版本插件 / 慢网超时留下的标记会让新版本也一直「没歌词」
 * 只跑一次（标记文件兜底），不影响用户自己的自定义歌词与已缓存的正文
 */
import { exists, readDir, unlink, writeFile } from '@dr.pogodin/react-native-fs';

import { basePath, lyricDir } from '@/infra/paths';

/** 与 core/lyric fileStore 的 CACHE_DIR 一致 */
const LYRIC_CACHE_DIR = `${lyricDir}/cache-v3`;
const FLAG_FILE = `${basePath}/bundled-lyric-reset.done`;

/** 首次启动清一次负缓存；恒 resolve */
export async function resetBundledLyricMisses(): Promise<void> {
    if (await exists(FLAG_FILE)) {
        return;
    }
    try {
        const entries = await readDir(LYRIC_CACHE_DIR);
        await Promise.all(
            entries
                .filter(entry => entry.isFile() && entry.name.endsWith('.none'))
                .map(entry =>
                    unlink(`${LYRIC_CACHE_DIR}/${entry.name}`).catch(
                        () => undefined,
                    ),
                ),
        );
    } catch {
        // 目录不存在 = 没有缓存，直接收工
    }
    await writeFile(FLAG_FILE, new Date().toISOString(), 'utf8');
}
