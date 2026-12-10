/**
 * 随包携带的插件（android/app/src/main/assets/bundled）能否在 App 沙箱里真正编译并跑通导入
 * 覆盖的风险点：插件只依赖内置 npm 包、顶层代码在沙箱下可求值、方法名被识别
 * 导入不联网：歌单已预匹配好 B站视频（bvid + cid），插件直接映射
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

jest.mock('cheerio', () => ({}));
jest.mock('webdav', () => ({}));
jest.mock('@/infra/device', () => ({
    appVersion: '1.0.1',
    os: 'android',
}));

// jest.mock 会被提升到 import 之前，这里不需要额外的 disable 注释
import { compile, createSandboxEnv } from './sandbox';

import type { MusicItem } from '@/types';

const ASSETS = join(__dirname, '../../../android/app/src/main/assets/bundled');

describe('bundled playlist plugin in app sandbox', () => {
    const source = readFileSync(
        join(ASSETS, 'playlistout-bili.js'),
        'utf8',
    );
    const { definition, supportedMethods } = compile(
        source,
        createSandboxEnv(() => ({})),
    );

    it('编译成功且平台名 / 版本稳定', () => {
        expect(definition.platform).toBe('PlaylistOut→B站');
        expect(definition.version).toBe('1.15.1');
    });

    it('被识别为支持导入歌单 / 取流 / 歌词', () => {
        expect(supportedMethods).toEqual(
            expect.arrayContaining([
                'importPlaylist',
                'getMediaSource',
                'getLyric',
            ]),
        );
    });

    it('内置歌单经插件导入得到 1563 首、字段完整', async () => {
        const raw = readFileSync(join(ASSETS, 'playlist.json'), 'utf8');
        const items = (await definition.importPlaylist!(raw)) as MusicItem[];

        expect(items).toHaveLength(1563);
        expect(items[0]).toMatchObject({
            platform: 'PlaylistOut→B站',
            title: expect.any(String),
            artist: expect.any(String),
            duration: expect.any(Number),
        });
        expect(items.every(item => item.id && item.bvid)).toBe(true);
    });
});

describe('bundled bilibili plugin in app sandbox', () => {
    const source = readFileSync(join(ASSETS, 'bilibili.js'), 'utf8');
    const { definition, supportedMethods } = compile(
        source,
        createSandboxEnv(() => ({})),
    );

    it('编译成功且平台名为 bilibili', () => {
        expect(definition.platform).toBe('bilibili');
    });

    it('被识别为支持搜索 / 取流', () => {
        expect(supportedMethods).toEqual(
            expect.arrayContaining(['search', 'getMediaSource']),
        );
    });

    it('源码里带安卓 2 秒超时的放宽补丁', () => {
        // 插件源码顶层就把自己的 axios 实例超时放宽到 15 秒（沙箱按插件隔离实例，不影响别的插件）
        expect(source).toContain('defaults.timeout = 15000');
    });
});
