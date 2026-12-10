/**
 * 单曲「更多」面板里的 B站分P 选择动作
 * 面板本体只挂一行入口，逻辑收在这里（面板文件有 600 行上限，不往里塞实现）
 *
 * 选中的分P写在 MusicItem 的 `_biliPart` 上、随歌单持久化：
 * 桌面版靠插件自己的 KV 存储，安卓沙箱没有那套存储，而插件取流 / 取词本来就认这个字段
 */
import { useCallback } from 'react';

import { showToast } from '@/components/overlay';
import { playlist } from '@/core/playlist';
import { mediaKey } from '@/utils/media';

import { showActionSheetPanel } from './ActionSheetPanel';
import { getPartsCapability, partLabel, readBiliPart, withBiliPart } from './biliPart';

import type { ActionSheetItem } from './ActionSheetPanel';
import type { BiliPart } from './biliPart';
import type { Plugin } from '@/core/plugin';
import type { MusicItem } from '@/types';

/**
 * 调用方传入的来源（结构上兼容 MusicItemOptionsSource，但不 import 它——那会形成循环依赖）
 * 只有「本地歌单」能持久化分P选择
 */
interface BiliPartSource {
    kind: string;
    playlistId?: string;
}

interface UseBiliPartActionInput {
    item: MusicItem;
    source: BiliPartSource;
    plugin: Plugin | undefined;
    /** 先关掉「更多」面板，再开分P选择（同一事件合批进一帧） */
    close: () => void;
    /** 统一失败提示 */
    onFailed: () => void;
}

export interface BiliPartAction {
    /** 插件支持分P列表才显示入口 */
    supportsParts: boolean;
    /** 当前选中的分P文案（没选则 undefined） */
    currentPartLabel: string | undefined;
    openBiliParts: () => void;
}

export function useBiliPartAction({
    item,
    source,
    plugin,
    close,
    onFailed,
}: UseBiliPartActionInput): BiliPartAction {
    const partsCapability = getPartsCapability(plugin);
    const currentPart = readBiliPart(item);

    const applyPart = useCallback(
        async (part: BiliPart | null) => {
            const playlistId = source.playlistId;
            if (source.kind !== 'localPlaylist' || !playlistId) {
                showToast('请在歌单里设置分P', { type: 'info' });
                return;
            }
            try {
                const detail = await playlist.loadLocalPlaylist(playlistId);
                if (!detail) {
                    onFailed();
                    return;
                }
                const key = mediaKey(item);
                await playlist.setLocalPlaylistMusic(
                    playlistId,
                    detail.musicList.map(entry =>
                        mediaKey(entry) === key
                            ? withBiliPart(entry, part)
                            : entry,
                    ),
                );
                showToast(
                    part
                        ? `已设为 P${part.index}，重新播放该曲生效`
                        : '已恢复默认，重新播放该曲生效',
                    { type: 'success' },
                );
            } catch {
                onFailed();
            }
        },
        [item, source, onFailed],
    );

    const openBiliParts = useCallback(() => {
        if (!partsCapability) {
            return;
        }
        close();
        partsCapability(item)
            .then(result => {
                const parts = result.parts ?? [];
                if (parts.length === 0) {
                    showToast('这个视频没有分P', { type: 'info' });
                    return;
                }
                const items: ActionSheetItem[] = parts.map(part => ({
                    label: partLabel(part) ?? `P${part.index}`,
                    selected:
                        currentPart != null &&
                        String(currentPart.cid) === String(part.cid),
                    onPress: () => {
                        applyPart(part).catch(() => undefined);
                    },
                }));
                if (currentPart) {
                    items.push({
                        label: '恢复默认（不指定分P）',
                        separatorBefore: true,
                        onPress: () => {
                            applyPart(null).catch(() => undefined);
                        },
                    });
                }
                showActionSheetPanel({
                    title: result.title
                        ? `选择分P · ${result.title}`
                        : '选择 B 站分P',
                    items,
                });
            })
            .catch(onFailed);
    }, [partsCapability, item, currentPart, applyPart, close, onFailed]);

    return {
        supportsParts: partsCapability !== null,
        currentPartLabel: partLabel(currentPart),
        openBiliParts,
    };
}
