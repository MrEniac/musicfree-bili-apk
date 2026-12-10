/**
 * 内置资源播种（bundledPlaylist）：核对内置插件 +（首次）建歌单导入内置曲目
 * 只验证编排顺序与「失败不写标记、下轮可重试」；插件解析逻辑由 tools/verify-plugin.cjs 单独跑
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

import { seedBundledPlaylist } from './bundledPlaylist';

import type { MusicItem } from '@/types';

const BILI_SOURCE = 'module.exports = { platform: "bilibili" };';
const PLAYLIST_PLUGIN_SOURCE =
    'module.exports = { platform: "PlaylistOut→B站" };';
const BILI_HASH = CryptoJS.SHA256(BILI_SOURCE).toString();
const PLAYLIST_PLUGIN_HASH = CryptoJS.SHA256(PLAYLIST_PLUGIN_SOURCE).toString();
const PLAYLIST_JSON = '{"_playlistoutBili":true,"tracks":[]}';
const FLAG = '/base/bundled-playlist.done';
const BILI_TMP = '/base/bundled-bilibili.js';
const PLAYLIST_TMP = '/base/bundled-playlistout-bili.js';

const items: MusicItem[] = [
    {
        id: '1',
        platform: 'PlaylistOut→B站',
        title: '鳥の詩',
        artist: 'Lia',
        album: '',
        artwork: '',
        duration: 366,
    },
];

const importPlaylist = jest.fn(async (_raw: string) => items);
const load = jest.fn(async () => undefined);

jest.mock('@dr.pogodin/react-native-fs', () => ({
    exists: jest.fn(),
    readFileAssets: jest.fn(),
    unlink: jest.fn(async () => undefined),
    writeFile: jest.fn(async () => undefined),
}));

jest.mock('@/infra/paths', () => ({ basePath: '/base' }));

jest.mock('@/core/plugin', () => ({
    pluginManager: {
        installFromFile: jest.fn(),
        getByPlatform: jest.fn(),
        getAll: jest.fn(() => []),
    },
}));

jest.mock('@/core/playlist', () => ({
    playlist: {
        getLocalPlaylists: jest.fn(() => []),
        createLocalPlaylist: jest.fn(async () => 'sheet-1'),
        addMusicToLocalPlaylist: jest.fn(async () => ({
            added: 1,
            duplicates: 0,
            invalid: 0,
        })),
    },
}));

const mockedExists = exists as jest.MockedFunction<typeof exists>;
const mockedReadAssets = readFileAssets as jest.MockedFunction<
    typeof readFileAssets
>;
const mockedWriteFile = writeFile as jest.MockedFunction<typeof writeFile>;
const mockedUnlink = unlink as jest.MockedFunction<typeof unlink>;
const mockedInstall = pluginManager.installFromFile as jest.Mock;
const mockedGetByPlatform = pluginManager.getByPlatform as jest.Mock;
const mockedGetAll = pluginManager.getAll as jest.Mock;
const mockedGetLocalPlaylists = playlist.getLocalPlaylists as jest.Mock;
const mockedCreate = playlist.createLocalPlaylist as jest.Mock;
const mockedAdd = playlist.addMusicToLocalPlaylist as jest.Mock;

function setAssets(): void {
    mockedReadAssets.mockImplementation(async (path: string) => {
        if (path.endsWith('bilibili.js')) {
            return BILI_SOURCE;
        }
        if (path.endsWith('playlistout-bili.js')) {
            return PLAYLIST_PLUGIN_SOURCE;
        }
        return PLAYLIST_JSON;
    });
}

function setReadyPlugin(): void {
    mockedGetByPlatform.mockReturnValue({
        state: 'ready',
        load,
        methods: { importPlaylist },
    });
}

/** 音源插件装成 bilibili、歌单插件装成 PlaylistOut→B站 */
function setBothInstalled(): void {
    mockedInstall.mockImplementation(async (path: string) =>
        path.includes('bilibili.js')
            ? [{ ok: true, platform: 'bilibili' }]
            : [{ ok: true, platform: 'PlaylistOut→B站' }],
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    mockedExists.mockResolvedValue(false);
    setAssets();
    setReadyPlugin();
    setBothInstalled();
    mockedGetAll.mockReturnValue([]);
    mockedGetLocalPlaylists.mockReturnValue([]);
});

describe('seedBundledPlaylist', () => {
    it('首次启动：装两个插件 → 导入 → 建歌单 → 写标记', async () => {
        await seedBundledPlaylist();

        // 两个插件源码都先落到临时文件，再按文件名交给安装器判类型
        expect(mockedWriteFile).toHaveBeenCalledWith(
            BILI_TMP,
            BILI_SOURCE,
            'utf8',
        );
        expect(mockedWriteFile).toHaveBeenCalledWith(
            PLAYLIST_TMP,
            PLAYLIST_PLUGIN_SOURCE,
            'utf8',
        );
        expect(mockedInstall).toHaveBeenCalledWith(BILI_TMP, {
            fileName: 'bilibili.js',
        });
        expect(mockedInstall).toHaveBeenCalledWith(PLAYLIST_TMP, {
            fileName: 'playlistout-bili.js',
        });
        // 临时文件用完即删
        expect(mockedUnlink).toHaveBeenCalledWith(BILI_TMP);
        expect(mockedUnlink).toHaveBeenCalledWith(PLAYLIST_TMP);
        // 歌单内容来自歌单插件的导入方法，不是我们自己拼的
        expect(importPlaylist).toHaveBeenCalledWith(PLAYLIST_JSON);
        expect(mockedCreate).toHaveBeenCalledWith({
            title: '分享歌单（B站音源）',
        });
        expect(mockedAdd).toHaveBeenCalledWith('sheet-1', items);
        expect(mockedWriteFile).toHaveBeenLastCalledWith(
            FLAG,
            expect.any(String),
            'utf8',
        );
    });

    it('已播种过：仍然核对插件，但不重复导歌单', async () => {
        mockedExists.mockResolvedValue(true);

        await seedBundledPlaylist();

        // 插件每次启动都核对（APK 换了插件源码要能覆盖装上）
        expect(mockedInstall).toHaveBeenCalledTimes(2);
        expect(importPlaylist).not.toHaveBeenCalled();
        expect(mockedCreate).not.toHaveBeenCalled();
        expect(mockedWriteFile).not.toHaveBeenCalledWith(
            FLAG,
            expect.anything(),
            expect.anything(),
        );
    });

    it('内置插件源码没变（hash 命中）：不重装', async () => {
        mockedGetAll.mockReturnValue([
            { platform: 'bilibili', hash: BILI_HASH },
            { platform: 'PlaylistOut→B站', hash: PLAYLIST_PLUGIN_HASH },
        ]);

        await seedBundledPlaylist();

        expect(mockedInstall).not.toHaveBeenCalled();
        // 仍然按 platform 找到歌单插件把歌单导进去
        expect(mockedGetByPlatform).toHaveBeenCalledWith('PlaylistOut→B站');
        expect(importPlaylist).toHaveBeenCalledWith(PLAYLIST_JSON);
    });

    it('音源插件装失败：歌单照常播种（它只是可选音源）', async () => {
        mockedInstall.mockImplementation(async (path: string) =>
            path.includes('bilibili.js')
                ? [{ ok: false, reason: 'parseError' }]
                : [{ ok: true, platform: 'PlaylistOut→B站' }],
        );

        await seedBundledPlaylist();

        expect(mockedCreate).toHaveBeenCalled();
        expect(mockedWriteFile).toHaveBeenLastCalledWith(
            FLAG,
            expect.any(String),
            'utf8',
        );
    });

    it('歌单插件安装失败：不建歌单、不写标记（下轮启动重试）', async () => {
        mockedInstall.mockResolvedValue([{ ok: false, reason: 'parseError' }]);

        await seedBundledPlaylist();

        expect(mockedCreate).not.toHaveBeenCalled();
        expect(mockedWriteFile).not.toHaveBeenCalledWith(
            FLAG,
            expect.anything(),
            expect.anything(),
        );
    });

    it('插件未就绪（编译失败 / 版本不符）：不导入、不写标记', async () => {
        mockedGetByPlatform.mockReturnValue({
            state: 'error',
            load,
            methods: { importPlaylist },
        });

        await seedBundledPlaylist();

        expect(importPlaylist).not.toHaveBeenCalled();
        expect(mockedCreate).not.toHaveBeenCalled();
    });

    it('没随包带歌单（读 assets 抛错）：不建歌单、不写标记', async () => {
        mockedReadAssets.mockImplementation(async (path: string) => {
            if (path.endsWith('bilibili.js')) {
                return BILI_SOURCE;
            }
            if (path.endsWith('playlistout-bili.js')) {
                return PLAYLIST_PLUGIN_SOURCE;
            }
            throw new Error('asset not found: ' + path);
        });

        await seedBundledPlaylist();

        expect(importPlaylist).not.toHaveBeenCalled();
        expect(mockedCreate).not.toHaveBeenCalled();
        expect(mockedWriteFile).not.toHaveBeenCalledWith(
            FLAG,
            expect.anything(),
            expect.anything(),
        );
    });

    it('导入抛错：静默失败、不写标记', async () => {
        importPlaylist.mockRejectedValueOnce(new Error('boom'));

        await seedBundledPlaylist();

        expect(mockedCreate).not.toHaveBeenCalled();
        expect(mockedWriteFile).not.toHaveBeenCalledWith(
            FLAG,
            expect.anything(),
            expect.anything(),
        );
    });

    it('导入结果为空：不建空歌单、不写标记', async () => {
        importPlaylist.mockResolvedValueOnce([]);

        await seedBundledPlaylist();

        expect(mockedCreate).not.toHaveBeenCalled();
    });

    it('已有同名歌单：只补插件，不重复建', async () => {
        mockedGetLocalPlaylists.mockReturnValue([
            { id: 'existing', title: '分享歌单（B站音源）' },
        ]);

        await seedBundledPlaylist();

        expect(mockedInstall).toHaveBeenCalledTimes(2);
        expect(mockedCreate).not.toHaveBeenCalled();
        expect(mockedAdd).not.toHaveBeenCalled();
        // 仍然写标记：插件已装好，不必每轮启动重跑
        expect(mockedWriteFile).toHaveBeenLastCalledWith(
            FLAG,
            expect.any(String),
            'utf8',
        );
    });
});
