import axios from 'axios';

import type { MediaRef, MusicItem } from '@/types';

type Cid = string | number;

export interface BiliPart {
    cid: Cid;
    index: number;
    title: string;
    duration: number;
}

export interface BiliParts {
    bvid?: string;
    parts: BiliPart[];
}

interface BiliItem extends MusicItem {
    bvid?: string;
    aid?: string | number;
    cid?: Cid;
    _biliPart?: Omit<BiliPart, 'duration'> & { bvid?: string; total?: number };
    _playlistout?: { bvid?: string };
}

const CACHE_SIZE = 128;
const MAX_AGE_MS = 30 * 60 * 1000;
const RETRY_AFTER_MS = 30 * 1000;
const cache = new Map<string, { info: BiliParts | null; expires: number }>();
const pending = new Map<string, Promise<BiliParts | null>>();

function videoOf(item: MusicItem): { bvid: string } | { aid: string } | null {
    if (
        item.platform !== 'PlaylistOut→B站' &&
        !/^bilibili/i.test(item.platform)
    ) {
        return null;
    }
    const { bvid, aid, _playlistout } = item as BiliItem;
    const video = bvid || _playlistout?.bvid;
    if (typeof video === 'string' && video.startsWith('BV')) {
        return { bvid: video };
    }
    return (typeof aid === 'number' || typeof aid === 'string') &&
        /^\d+$/.test(String(aid))
        ? { aid: String(aid) }
        : null;
}

function keyOf(video: NonNullable<ReturnType<typeof videoOf>>): string {
    return 'bvid' in video ? video.bvid : 'av' + video.aid;
}

export function canHaveBiliParts(item: MusicItem): boolean {
    return videoOf(item) !== null;
}

/** undefined 表示需要查询，null 表示没有可用的分 P 列表。 */
export function cachedBiliParts(item: MusicItem): BiliParts | null | undefined {
    const video = videoOf(item);
    if (!video) {
        return null;
    }
    const entry = cache.get(keyOf(video));
    return entry && entry.expires > Date.now() ? entry.info : undefined;
}

async function requestParts(
    video: NonNullable<ReturnType<typeof videoOf>>,
): Promise<BiliParts | null> {
    const response = await axios.get(
        'https://api.bilibili.com/x/web-interface/view',
        {
            params: video,
            headers: {
                Referer: 'https://www.bilibili.com/',
                'User-Agent':
                    'Mozilla/5.0 (Android) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36',
            },
            timeout: 4000,
        },
    );
    const data = response.data?.data;
    if (!Array.isArray(data?.pages)) {
        return null;
    }
    const parts: BiliPart[] = data.pages.flatMap(
        (page: unknown, index: number) => {
            if (page === null || typeof page !== 'object' || !('cid' in page)) {
                return [];
            }
            const { cid } = page;
            if (
                !(typeof cid === 'number' || typeof cid === 'string') ||
                !/^\d+$/.test(String(cid)) ||
                String(cid) === '0'
            ) {
                return [];
            }
            const title =
                'part' in page && typeof page.part === 'string'
                    ? page.part
                    : '';
            const duration =
                'duration' in page &&
                typeof page.duration === 'number' &&
                Number.isFinite(page.duration) &&
                page.duration > 0
                    ? page.duration
                    : 0;
            return [{ cid, index: index + 1, title, duration }];
        },
    );
    return {
        bvid: typeof data.bvid === 'string' ? data.bvid : undefined,
        parts,
    };
}

/** 队列展开与播放器预取共用按视频缓存的查询。 */
export function loadBiliParts(item: MusicItem): Promise<BiliParts | null> {
    const video = videoOf(item);
    if (!video) {
        return Promise.resolve(null);
    }
    const cached = cachedBiliParts(item);
    if (cached !== undefined) {
        return Promise.resolve(cached);
    }
    const key = keyOf(video);
    const existing = pending.get(key);
    if (existing) {
        return existing;
    }
    const request = requestParts(video)
        .catch(() => null)
        .then(info => {
            cache.delete(key);
            cache.set(key, {
                info,
                expires: Date.now() + (info ? MAX_AGE_MS : RETRY_AFTER_MS),
            });
            if (cache.size > CACHE_SIZE) {
                const oldest = cache.keys().next().value;
                if (oldest !== undefined) {
                    cache.delete(oldest);
                }
            }
            pending.delete(key);
            return info;
        });
    pending.set(key, request);
    return request;
}

export function selectedBiliCid(item: MediaRef): Cid | undefined {
    const cid = (item as BiliItem)._biliPart?.cid;
    return typeof cid === 'number' || typeof cid === 'string' ? cid : undefined;
}

export function currentBiliCid(
    item: MusicItem,
    info: BiliParts,
): Cid | undefined {
    return (
        selectedBiliCid(item) ?? (item as BiliItem).cid ?? info.parts[0]?.cid
    );
}

/** 保持 platform/id 及父行顺序，切换同一视频的实际音源和显示信息。 */
export function playBiliPart(
    item: MusicItem,
    info: BiliParts,
    part: BiliPart,
): MusicItem {
    const base = (typeof item.title === 'string' ? item.title : '').replace(
        / · P\d+(?: .*)?$/,
        '',
    );
    const next: BiliItem = {
        ...item,
        cid: part.cid,
        ...(info.bvid ? { bvid: info.bvid } : {}),
        title: [
            base,
            ['P' + part.index, part.title.trim()].filter(Boolean).join(' '),
        ].join(' · '),
        duration: part.duration || item.duration,
        _biliPart: {
            bvid: info.bvid ?? (item as BiliItem).bvid,
            cid: part.cid,
            index: part.index,
            title: part.title,
            total: info.parts.length,
        },
    };
    // 这些字段也可能指向原分 P 的下载音源或时间轴。
    delete next.source;
    delete next.url;
    delete next.rawLrc;
    delete next.lyric;
    delete next.lrc;
    return next;
}

export function nextBiliPart(
    item: MusicItem,
    info: BiliParts,
): MusicItem | null {
    const index = info.parts.findIndex(
        part => String(part.cid) === String(currentBiliCid(item, info)),
    );
    const next = info.parts[Math.max(0, index) + 1];
    return next ? playBiliPart(item, info, next) : null;
}
