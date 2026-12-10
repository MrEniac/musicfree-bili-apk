/**
 * B站分P选择的纯逻辑（能力探测 / 读写条目上的分P记录 / 文案）
 */
import {
    getPartsCapability,
    partLabel,
    readBiliPart,
    withBiliPart,
} from './biliPart';

import type { BiliPart } from './biliPart';
import type { Plugin } from '@/core/plugin';
import type { MusicItem } from '@/types';

const item = {
    id: '1',
    platform: 'PlaylistOut→B站',
    title: '鳥の詩',
} as MusicItem;

const part: BiliPart = {
    cid: 44297555360,
    index: 2,
    total: 3,
    title: '第二P',
    bvid: 'BV11uCvzKEnx',
};

describe('getPartsCapability', () => {
    it('插件定义里没有 getVideoParts → null', () => {
        expect(getPartsCapability(undefined)).toBeNull();
        expect(
            getPartsCapability({ definition: {} } as unknown as Plugin),
        ).toBeNull();
    });

    it('有 getVideoParts → 返回可调用函数', async () => {
        const getVideoParts = jest.fn(async () => ({ parts: [part] }));
        const capability = getPartsCapability({
            definition: { getVideoParts },
        } as unknown as Plugin);
        expect(capability).not.toBeNull();
        await expect(capability!(item)).resolves.toEqual({ parts: [part] });
        expect(getVideoParts).toHaveBeenCalledWith(item);
    });
});

describe('readBiliPart / withBiliPart', () => {
    it('没选过分P → null', () => {
        expect(readBiliPart(item)).toBeNull();
    });

    it('写入后能读回，且不改原对象', () => {
        const next = withBiliPart(item, part);
        expect(readBiliPart(next)).toEqual({
            cid: part.cid,
            index: part.index,
            total: part.total,
            title: part.title,
            bvid: part.bvid,
        });
        expect(readBiliPart(item)).toBeNull();
    });

    it('传 null 恢复默认（字段被删掉）', () => {
        const picked = withBiliPart(item, part);
        const restored = withBiliPart(picked, null);
        expect(readBiliPart(restored)).toBeNull();
        expect('_biliPart' in restored).toBe(false);
    });
});

describe('partLabel', () => {
    it('没选 → undefined', () => {
        expect(partLabel(null)).toBeUndefined();
    });

    it('有标题 → P序号 + 标题', () => {
        expect(partLabel(part)).toBe('P2 第二P');
    });

    it('没标题 → 只给 P序号', () => {
        expect(partLabel({ cid: 1, index: 5 })).toBe('P5');
    });
});
