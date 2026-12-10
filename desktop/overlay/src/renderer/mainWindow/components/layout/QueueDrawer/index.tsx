// ============================================================================
// QueueDrawer — 播放队列抽屉
// ============================================================================
//
// 布局组件，从右侧滑入，展示当前播放队列。
// 使用 react-virtuoso 虚拟化列表以支持上万首歌曲。
// 打开时自动滚动到正在播放的歌曲。
// B 站多P视频的条目右侧有展开按钮，点开后在本条下方列出分P，直接点选播放。
//
// 状态驱动: jotai atom (queueDrawerState.ts)
// 基础组件: ui/Drawer (提供面板框架、动画、遮罩、键盘关闭)

import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAtomValue } from 'jotai/react';
import { Virtuoso } from 'react-virtuoso';
import { X, Play, ListMusic, ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@common/cn';
import { isSameMedia } from '@common/mediaKey';
import { RequestStatus } from '@common/constant';
import type { IMusicItemSlim } from '@appTypes/infra/playlist';
import playlistManager from '@infra/playlist/renderer';
import trackPlayer from '@renderer/mainWindow/core/trackPlayer';
import { useCurrentMusic, useMusicQueue } from '@renderer/mainWindow/core/trackPlayer/hooks';
import {
    BILI_PLUGIN_PLATFORM,
    buildBiliPartItem,
    fetchBiliParts,
    fetchBiliPartLyric,
    setBiliPartOverride,
    type BiliPart,
    type BiliPartsInfo,
} from '@renderer/mainWindow/core/biliParts';
import Drawer from '../../ui/Drawer';
import { queueDrawerOpenAtom, closeQueueDrawer } from './queueDrawerState';
import './index.scss';
import { showContextMenu } from '../../ui/ContextMenu/contextMenuManager';
import { PLAY_QUEUE_PLAYLIST_ID } from '@infra/playlist/common/constant';

// ────────────────────────────────────────────────────────────────────────────
// Constants
// ────────────────────────────────────────────────────────────────────────────

const ITEM_HEIGHT = 48;

/** 支持展开分P的来源：本插件与 B 站官方插件（两者取流都用条目上的 cid） */
const BILI_EXPAND_PLATFORMS = new Set([BILI_PLUGIN_PLATFORM, 'bilibili']);

/** 某个条目的分P加载状态 */
interface PartsState {
    status: RequestStatus;
    info?: BiliPartsInfo | null;
}

function itemKey(item: IMedia.IMediaBase): string {
    return `${item.platform}|${item.id}`;
}

function formatDuration(seconds: number): string {
    const total = Math.max(0, Math.round(seconds || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// ────────────────────────────────────────────────────────────────────────────
// QueueItemRow (memoized)
// ────────────────────────────────────────────────────────────────────────────

interface QueueItemRowProps {
    item: IMusicItemSlim;
    index: number;
    isActive: boolean;
    /** 是否展开了分P列表 */
    expanded: boolean;
    partsState?: PartsState;
    onPlay: (index: number) => void;
    onRemove: (item: IMusicItemSlim) => void;
    onContextMenu: (item: IMusicItemSlim, e: React.MouseEvent) => void;
    onToggleParts: (item: IMusicItemSlim) => void;
    onPickPart: (item: IMusicItemSlim, index: number, part: BiliPart) => void;
}

const QueueItemRow = React.memo(function QueueItemRow({
    item,
    index,
    isActive,
    expanded,
    partsState,
    onPlay,
    onRemove,
    onContextMenu,
    onToggleParts,
    onPickPart,
}: QueueItemRowProps) {
    const { t } = useTranslation();
    const handleDoubleClick = useCallback(() => onPlay(index), [onPlay, index]);

    const handleContextMenu = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            onContextMenu(item, e);
        },
        [onContextMenu, item],
    );

    const handleRemoveClick = useCallback(
        (e: React.MouseEvent) => {
            e.stopPropagation();
            onRemove(item);
        },
        [onRemove, item],
    );

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPlay(index);
            }
            if (e.key === 'Delete' || e.key === 'Backspace') {
                onRemove(item);
            }
        },
        [onPlay, onRemove, index, item],
    );

    /** 两种 B 站来源的条目都可以展开分P */
    const canExpand = BILI_EXPAND_PLATFORMS.has(item.platform);
    const parts = partsState?.info?.parts ?? [];
    const currentCid = partsState?.info?.part?.cid ?? partsState?.info?.currentCid ?? null;

    return (
        <div className="l-queue-drawer__row">
            <div
                className={cn('l-queue-drawer__item', isActive && 'is-active')}
                style={{ height: ITEM_HEIGHT }}
                onDoubleClick={handleDoubleClick}
                onContextMenu={handleContextMenu}
                onKeyDown={handleKeyDown}
                tabIndex={0}
                role="option"
                aria-selected={isActive}
            >
                {/* Active indicator bar */}
                {isActive && <div className="l-queue-drawer__active-bar" />}

                {/* Index / Equalizer */}
                <div className="l-queue-drawer__item-index">
                    {isActive ? (
                        <div className="l-queue-drawer__equalizer">
                            <span className="l-queue-drawer__eq-bar l-queue-drawer__eq-bar--1" />
                            <span className="l-queue-drawer__eq-bar l-queue-drawer__eq-bar--2" />
                            <span className="l-queue-drawer__eq-bar l-queue-drawer__eq-bar--3" />
                        </div>
                    ) : (
                        <>
                            <span className="l-queue-drawer__item-num">{index + 1}</span>
                            <Play size={12} className="l-queue-drawer__item-play" />
                        </>
                    )}
                </div>

                {/* Track info */}
                <div className="l-queue-drawer__item-info">
                    <div className="l-queue-drawer__item-title">{item.title}</div>
                    <div className="l-queue-drawer__item-meta">
                        <span className="l-queue-drawer__item-artist">{item.artist}</span>
                        <span className="l-queue-drawer__item-source">{item.platform}</span>
                    </div>
                </div>

                {/* 分P展开按钮 */}
                {canExpand && (
                    <button
                        className="l-queue-drawer__item-expand"
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleParts(item);
                        }}
                        title={expanded ? t('media.bili_part_collapse') : t('media.bili_part_expand')}
                        aria-label={expanded ? t('media.bili_part_collapse') : t('media.bili_part_expand')}
                        aria-expanded={expanded}
                        type="button"
                    >
                        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                )}

                {/* Remove button */}
                <button
                    className="l-queue-drawer__item-remove"
                    onClick={handleRemoveClick}
                    title={t('playback.remove_from_queue')}
                    aria-label={t('playback.remove_item', { title: item.title })}
                    type="button"
                >
                    <X size={12} />
                </button>
            </div>

            {/* 展开的分P列表 */}
            {canExpand && expanded && (
                <div className="l-queue-drawer__parts">
                    {partsState?.status === RequestStatus.Pending && (
                        <div className="l-queue-drawer__parts-hint">{t('bili_hot.loading')}</div>
                    )}
                    {partsState?.status === RequestStatus.Error && (
                        <div className="l-queue-drawer__parts-hint">
                            {t('media.bili_part_failed')}
                        </div>
                    )}
                    {partsState?.status === RequestStatus.Done && parts.length <= 1 && (
                        <div className="l-queue-drawer__parts-hint">
                            {t('media.bili_part_single')}
                        </div>
                    )}
                    {partsState?.status === RequestStatus.Done &&
                        parts.map((part) => {
                            const isCurrent = currentCid === part.cid;
                            return (
                                <div
                                    key={part.cid}
                                    className={cn('l-queue-drawer__part', isCurrent && 'is-active')}
                                    role="option"
                                    aria-selected={isCurrent}
                                    tabIndex={0}
                                    onClick={() => onPickPart(item, index, part)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            onPickPart(item, index, part);
                                        }
                                    }}
                                >
                                    <span className="l-queue-drawer__part-index">P{part.index}</span>
                                    <span className="l-queue-drawer__part-title">
                                        {part.title || `P${part.index}`}
                                    </span>
                                    <span className="l-queue-drawer__part-duration">
                                        {formatDuration(part.duration)}
                                    </span>
                                </div>
                            );
                        })}
                </div>
            )}
        </div>
    );
});

// ────────────────────────────────────────────────────────────────────────────
// Virtuoso 自定义 List 容器（避免裸 div 选择器耐合 Virtuoso 内部 DOM）
// ────────────────────────────────────────────────────────────────────────────

const VirtuosoList = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
    (props, ref) => (
        <div ref={ref} {...props} className={cn(props.className, 'l-queue-drawer__list-inner')} />
    ),
);
VirtuosoList.displayName = 'VirtuosoList';

const virtuosoComponents = { List: VirtuosoList };

// ────────────────────────────────────────────────────────────────────────────
// QueueDrawer
// ────────────────────────────────────────────────────────────────────────────

/**
 * QueueDrawer
 * @layer layout
 *
 * 右侧滑出的播放队列抽屉。
 * - 使用 Virtuoso 虚拟滚动渲染队列列表
 * - 高亮当前播放项并自动滚动到视口
 * - 支持单曲移除和清空队列操作
 * - B 站多P视频可在本条下方展开分P列表直接选集
 */
export default function QueueDrawer() {
    const { t } = useTranslation();
    const open = useAtomValue(queueDrawerOpenAtom);
    const queue = useMusicQueue();
    const currentMusic = useCurrentMusic();

    /** 当前展开分P的条目 key（一次只展开一条） */
    const [expandedKey, setExpandedKey] = useState<string | null>(null);
    const [partsMap, setPartsMap] = useState<Record<string, PartsState>>({});

    // 计算当前播放的索引
    const activeIndex = useMemo(() => {
        if (!currentMusic) return -1;
        return queue.findIndex((item) => isSameMedia(item, currentMusic));
    }, [queue, currentMusic]);

    // Drawer 使用 AnimatePresence，关闭时 Virtuoso 会卸载；
    // 重新打开时 Virtuoso 重新挂载，initialTopMostItemIndex 自然生效。
    const initialTopMostItemIndex = useMemo(
        () => (activeIndex >= 0 ? { index: activeIndex, align: 'center' as const } : 0),
        [activeIndex],
    );

    // ── Handlers ──
    const handlePlay = useCallback((index: number) => {
        trackPlayer.playIndex(index);
    }, []);

    const handleRemove = useCallback((item: IMusicItemSlim) => {
        trackPlayer.removeMusic(item);
    }, []);

    const handleContextMenu = useCallback((item: IMusicItemSlim, e: React.MouseEvent) => {
        showContextMenu(
            'MusicItemMenu',
            {
                x: e.clientX,
                y: e.clientY,
            },
            {
                musicItems: item,
                sheetId: PLAY_QUEUE_PLAYLIST_ID,
            },
        );
    }, []);

    const handleClear = useCallback(() => {
        trackPlayer.reset();
    }, []);

    /** 展开 / 收起某条的分P列表；首次展开时去插件读取分P */
    const handleToggleParts = useCallback(
        async (item: IMusicItemSlim) => {
            const key = itemKey(item);
            if (expandedKey === key) {
                setExpandedKey(null);
                return;
            }
            setExpandedKey(key);
            if (partsMap[key]?.status === RequestStatus.Done) return;

            setPartsMap((prev) => ({ ...prev, [key]: { status: RequestStatus.Pending } }));
            // 队列里是精简条目，没有 bvid：先从库里取完整条目
            const full = (await playlistManager.getRawMusicItem(item.platform, item.id)) ?? item;
            const info = await fetchBiliParts(full as IMusic.IMusicItem);
            setPartsMap((prev) => ({
                ...prev,
                [key]: { status: info ? RequestStatus.Done : RequestStatus.Error, info },
            }));
        },
        [expandedKey, partsMap],
    );

    /** 选中某个分P：记进插件 → 更新队列条目显示 → 播放这一条 */
    const handlePickPart = useCallback(
        async (item: IMusicItemSlim, index: number, part: BiliPart) => {
            const key = itemKey(item);
            const info = partsMap[key]?.info;
            if (!info) return;
            try {
                const full = ((await playlistManager.getRawMusicItem(item.platform, item.id)) ??
                    item) as IMusic.IMusicItem;
                await setBiliPartOverride(full, info, part);
                const updated = buildBiliPartItem(full, info, part) as IMusic.IMusicItem & {
                    rawLrc?: string;
                    translation?: string;
                };
                // 分P 的歌词直接挂在条目上：切换后歌词立刻跟着换，两种 B 站来源都生效
                const lyric = await fetchBiliPartLyric(full, info, part);
                if (lyric?.rawLrc) {
                    updated.rawLrc = lyric.rawLrc;
                    if (lyric.translation) updated.translation = lyric.translation;
                } else {
                    // 这个分P没找到歌词：清掉上一P留下的，避免显示旧歌词
                    delete updated.rawLrc;
                    delete updated.translation;
                }
                trackPlayer.updateQueueItem(updated);
                // 队列在库里也存一份，播放器重新读取时才是带分P的标题
                try {
                    await playlistManager.addMusicToPlaylist([updated], PLAY_QUEUE_PLAYLIST_ID);
                } catch {
                    /* 写库失败不影响播放 */
                }
                setPartsMap((prev) => ({
                    ...prev,
                    [key]: {
                        ...prev[key],
                        info: {
                            ...info,
                            currentCid: part.cid,
                            part: {
                                cid: part.cid,
                                index: part.index,
                                total: info.parts.length,
                                title: part.title,
                                bvid: info.bvid,
                            },
                        },
                    },
                }));
                if (currentMusic && isSameMedia(currentMusic, item)) {
                    // 正在播这一首：强制重新取源并从头播放（换分P等于换了一首歌，进度要归零）
                    await trackPlayer.playIndex(index, { restartOnSameMedia: true, forceReload: true });
                } else {
                    await trackPlayer.playIndex(index);
                }
            } catch {
                /* 失败就保持原样 */
            }
        },
        [partsMap, currentMusic],
    );

    // ── Virtuoso: itemContent ──
    const itemContent = useCallback(
        (index: number, item: IMusicItemSlim) => {
            const key = itemKey(item);
            return (
                <QueueItemRow
                    item={item}
                    index={index}
                    isActive={index === activeIndex}
                    expanded={expandedKey === key}
                    partsState={partsMap[key]}
                    onPlay={handlePlay}
                    onRemove={handleRemove}
                    onContextMenu={handleContextMenu}
                    onToggleParts={handleToggleParts}
                    onPickPart={handlePickPart}
                />
            );
        },
        [activeIndex, expandedKey, partsMap, handlePlay, handleRemove, handleContextMenu, handleToggleParts, handlePickPart],
    );

    // ── Header（覆盖 Drawer 默认 header） ──
    const header = useMemo(
        () => (
            <div className="l-queue-drawer__header">
                <div className="l-queue-drawer__header-left">
                    <h3 className="l-queue-drawer__title">{t('playback.queue_title')}</h3>
                    {queue.length > 0 && (
                        <span className="l-queue-drawer__count">
                            {t('playback.queue_count', { count: queue.length })}
                        </span>
                    )}
                </div>
                <div className="l-queue-drawer__header-right">
                    {queue.length > 0 && (
                        <button
                            className="l-queue-drawer__clear-btn"
                            onClick={handleClear}
                            type="button"
                        >
                            {t('playback.clear_queue')}
                        </button>
                    )}
                    <button
                        className="l-queue-drawer__close-btn"
                        onClick={closeQueueDrawer}
                        type="button"
                        aria-label={t('playback.close_queue')}
                    >
                        <X size={14} />
                    </button>
                </div>
            </div>
        ),
        [queue.length, handleClear],
    );

    return (
        <Drawer
            open={open}
            onClose={closeQueueDrawer}
            closable={false}
            showOverlay={false}
            closeOnClickOutside
            className="l-queue-drawer"
        >
            {/* Custom header — Drawer closable=false, 我们自己画 header */}
            {header}

            {/* Divider */}
            <div className="l-queue-drawer__divider" />

            {/* Body */}
            {queue.length === 0 ? (
                <div className="l-queue-drawer__empty">
                    <ListMusic size={48} strokeWidth={1.5} className="l-queue-drawer__empty-icon" />
                    <div className="l-queue-drawer__empty-title">
                        {t('playback.queue_empty_title')}
                    </div>
                    <div className="l-queue-drawer__empty-desc">
                        {t('playback.queue_empty_desc')}
                    </div>
                </div>
            ) : (
                <Virtuoso
                    data={queue}
                    initialTopMostItemIndex={initialTopMostItemIndex}
                    defaultItemHeight={ITEM_HEIGHT}
                    itemContent={itemContent}
                    components={virtuosoComponents}
                    className="l-queue-drawer__list"
                    role="listbox"
                    aria-label={t('playback.queue_list_label')}
                />
            )}
        </Drawer>
    );
}
