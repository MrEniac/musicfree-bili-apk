/**
 * biliParts — B 站视频的分P信息与条目构造
 *
 * 「B站热歌」页、搜索页与分P抽屉共用。
 * 分P选择本身记在插件里（播放器会把队列条目精简成 7 个字段，挂在条目上的标记会丢），
 * 这里只负责读取分P列表、把选中的分P写进条目的展示字段（标题 / 专辑 / cid）。
 */

import pluginManager from '@infra/pluginManager/renderer';

/** 提供 B 站数据的插件名 */
export const BILI_PLUGIN_PLATFORM = 'PlaylistOut→B站';

export interface BiliPart {
    cid: number;
    index: number;
    title: string;
    duration: number;
}

/** 插件记录里的分P选择 */
export interface BiliPartSelection {
    cid: number;
    index: number;
    total: number;
    title: string;
    bvid?: string;
}

export interface BiliPartsInfo {
    bvid: string;
    title: string;
    currentCid: number | null;
    part?: BiliPartSelection | null;
    original?: { title?: string; album?: string } | null;
    parts: BiliPart[];
}

/** 条目上记录的分P来源信息 */
export interface BiliPartTag {
    bvid?: string;
    cid: number;
    index: number;
    total: number;
    title: string;
}

/** 第一次选分P前的原始展示资料，用于「恢复默认」 */
export interface BiliPartBase {
    title?: string;
    album?: string;
    cid?: number | string;
}

export type BiliPartItem = IMusic.IMusicItem & {
    _biliPart?: BiliPartTag;
    _biliPartBase?: BiliPartBase;
};

/** 调用插件的自定义方法（不在标准协议内，单独放宽类型） */
type CustomPluginCall = (params: {
    platform: string;
    method: string;
    args: unknown[];
}) => Promise<unknown>;
const callPlugin = pluginManager.callPluginMethod as unknown as CustomPluginCall;

/** 读取视频的分P信息；失败返回 null */
export async function fetchBiliParts(item: IMusic.IMusicItem): Promise<BiliPartsInfo | null> {
    try {
        const info = (await callPlugin({
            platform: BILI_PLUGIN_PLATFORM,
            method: 'getVideoParts',
            args: [item],
        })) as BiliPartsInfo | null;
        return info ?? null;
    } catch {
        return null;
    }
}

/** 展示资料的基准（去掉分P后缀的那一份） */
export function biliPartBase(
    item: IMusic.IMusicItem,
    info?: BiliPartsInfo | null,
): BiliPartBase {
    const it = item as BiliPartItem;
    if (it._biliPartBase) return it._biliPartBase;
    return {
        title: info?.original?.title || item.title,
        album: info?.original?.album ?? item.album,
        cid: item.cid,
    };
}

/** 生成某个分P对应的条目：标题带分P信息，cid 指向该分P */
export function buildBiliPartItem(
    item: IMusic.IMusicItem,
    info: BiliPartsInfo,
    part: BiliPart,
): BiliPartItem {
    const base = biliPartBase(item, info);
    const total = info.parts.length;
    return {
        ...item,
        title: `${base.title || ''} · P${part.index}${part.title ? ` ${part.title}` : ''}`,
        album: `P${part.index}/${total}`,
        cid: part.cid,
        _biliPart: {
            bvid: info.bvid,
            cid: part.cid,
            index: part.index,
            total,
            title: part.title,
        },
        _biliPartBase: base,
    };
}

/** 还原成没选过分P的条目 */
export function buildBiliBaseItem(
    item: IMusic.IMusicItem,
    info?: BiliPartsInfo | null,
): BiliPartItem {
    const base = biliPartBase(item, info);
    const next: BiliPartItem = { ...item };
    delete next._biliPart;
    delete next._biliPartBase;
    if (base.title) next.title = base.title;
    if (base.album !== undefined) next.album = base.album;
    if (base.cid !== undefined) next.cid = base.cid as never;
    return next;
}

/** 把分P选择记进插件（播放器会精简队列条目，挂在条目上的标记会丢） */
export async function setBiliPartOverride(
    item: IMusic.IMusicItem,
    info: BiliPartsInfo,
    part: BiliPart,
): Promise<void> {
    const base = biliPartBase(item, info);
    await callPlugin({
        platform: BILI_PLUGIN_PLATFORM,
        method: 'setPartOverride',
        args: [
            {
                platform: item.platform,
                id: String(item.id),
                title: item.title,
                artist: item.artist,
                bvid: info.bvid,
                cid: part.cid,
                index: part.index,
                total: info.parts.length,
                partTitle: part.title,
                originalTitle: base.title,
                originalAlbum: base.album,
            },
        ],
    });
}

/** 清除分P选择，恢复默认（第一P） */
export async function clearBiliPartOverride(item: IMusic.IMusicItem): Promise<void> {
    await callPlugin({
        platform: BILI_PLUGIN_PLATFORM,
        method: 'clearPartOverride',
        args: [
            {
                platform: item.platform,
                id: String(item.id),
                title: item.title,
                artist: item.artist,
            },
        ],
    });
}

export interface BiliPartLyric {
    rawLrc?: string;
    translation?: string;
}

/**
 * 取某个分P的歌词（由本插件按分P自己的歌名去搜）。
 * 切分P时把歌词直接挂到条目上：应用取词是「关联歌词 → 条目 rawLrc → 本地文件 → 插件」的多步回退，
 * 挂在条目上能被第一步命中，官方 B 站插件（没有 getLyric）的条目也能拿到分P歌词。
 */
export async function fetchBiliPartLyric(
    item: IMusic.IMusicItem,
    info: BiliPartsInfo,
    part: BiliPart,
): Promise<BiliPartLyric | null> {
    try {
        const partItem = buildBiliPartItem(item, info, part);
        const res = (await callPlugin({
            platform: BILI_PLUGIN_PLATFORM,
            method: 'getLyric',
            args: [partItem],
        })) as { rawLrc?: string; translation?: string } | null;
        if (!res?.rawLrc) return null;
        return { rawLrc: res.rawLrc, translation: res.translation };
    } catch {
        return null;
    }
}
