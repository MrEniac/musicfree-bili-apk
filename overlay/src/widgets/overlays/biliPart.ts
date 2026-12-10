/**
 * B站多P（分P）选择的纯逻辑：能力探测 / 读写条目上的分P记录 / 文案
 *
 * 桌面版靠插件自己的 KV 存储记住「指定视频 / 分P」，安卓沙箱没有那套存储，
 * 所以这里把选择写在 MusicItem 上（`_biliPart`），随歌单一起持久化；
 * 插件的 getMediaSource / getLyric 本来就认这个字段
 */
import type { Plugin } from '@/core/plugin';
import type { MusicItem } from '@/types';

/** 插件 getVideoParts 返回的一P */
export interface BiliPart {
    cid: string | number;
    index: number;
    total?: number;
    title?: string;
    bvid?: string;
    duration?: number;
}

/** 插件 getVideoParts 的返回形状（自定义方法，不在标准插件协议里） */
export interface BiliPartsResult {
    bvid?: string;
    title?: string;
    currentCid?: string | number | null;
    part?: BiliPart | null;
    parts?: BiliPart[];
}

/** 带分P能力的插件定义（自定义方法，走 definition 直调） */
interface PartsCapableDefinition {
    getVideoParts?: (item: MusicItem) => Promise<BiliPartsResult>;
}

/** 条目上的分P记录（插件读取的字段名是 `_biliPart`） */
interface MusicItemWithPart extends MusicItem {
    _biliPart?: BiliPart | null;
}

/** 插件是否支持分P列表；不支持返回 null */
export function getPartsCapability(
    plugin: Plugin | undefined,
): ((item: MusicItem) => Promise<BiliPartsResult>) | null {
    const definition = plugin?.definition as PartsCapableDefinition | undefined;
    if (typeof definition?.getVideoParts !== 'function') {
        return null;
    }
    const getVideoParts = definition.getVideoParts.bind(definition);
    return item => getVideoParts(item);
}

/** 读条目上已选的分P（没有则 null） */
export function readBiliPart(item: MusicItem): BiliPart | null {
    const part = (item as MusicItemWithPart)._biliPart;
    return part && part.cid != null ? part : null;
}

/** 返回带/不带分P记录的新条目（不改原对象；part 为 null 即恢复默认） */
export function withBiliPart(item: MusicItem, part: BiliPart | null): MusicItem {
    const next: MusicItemWithPart = { ...item };
    if (part) {
        next._biliPart = {
            cid: part.cid,
            index: part.index,
            total: part.total,
            title: part.title ?? '',
            bvid: part.bvid,
        };
    } else {
        delete next._biliPart;
    }
    return next;
}

/** 面板里显示的当前分P文案 */
export function partLabel(part: BiliPart | null): string | undefined {
    if (!part) {
        return undefined;
    }
    const title = (part.title ?? '').trim();
    return title ? `P${part.index} ${title}` : `P${part.index}`;
}
