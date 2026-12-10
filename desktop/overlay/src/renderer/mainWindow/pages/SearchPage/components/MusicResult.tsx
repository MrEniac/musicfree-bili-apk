/**
 * MusicResult — 搜索结果：音乐 Tab
 *
 * 默认使用 business/SongTable 展示；B 站插件（PlaylistOut→B站 / bilibili）
 * 改用卡片网格（BiliCardGrid），与「B站热歌」页保持一致的视觉。
 */

import { useCallback, useEffect, useRef, type MouseEvent } from 'react';
import { useAtomValue } from 'jotai/react';
import { useTranslation } from 'react-i18next';
import { RequestStatus } from '@common/constant';
import pluginManager from '@infra/pluginManager/renderer';
import trackPlayer from '@renderer/mainWindow/core/trackPlayer';
import { SongTable } from '../../../components/business/SongTable';
import { FavoriteButton } from '../../../components/business/FavoriteButton';
import { DownloadButton } from '../../../components/business/DownloadButton';
import { BiliCardGrid, type BiliCardItem } from '../../../components/business/BiliCard';
import { StatusPlaceholder } from '../../../components/ui/StatusPlaceholder';
import { searchResultsAtom, type SearchMediaType } from '../store';
import { useSearch } from '../useSearch';
import { showContextMenu } from '@renderer/mainWindow/components/ui/ContextMenu/contextMenuManager';

/** 使用卡片网格展示的 B 站插件 */
const BILI_PLUGIN_PLATFORMS = new Set(['PlaylistOut→B站', 'bilibili']);

interface MusicResultProps {
    pluginHash: string;
}

interface BiliMusicResultProps {
    data: BiliCardItem[];
    status: RequestStatus;
    isEnd: boolean;
    onRetry: () => void;
    onLoadMore: () => void;
}

/** B 站搜索结果：卡片网格 + 滚动加载更多 */
function BiliMusicResult({ data, status, isEnd, onRetry, onLoadMore }: BiliMusicResultProps) {
    const { t } = useTranslation();
    const sentinelRef = useRef<HTMLDivElement | null>(null);
    const loadingRef = useRef(false);

    useEffect(() => {
        const el = sentinelRef.current;
        if (!el || isEnd || status !== RequestStatus.Done) return;
        const root = document.querySelector<HTMLElement>('.l-app-shell__content');
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((entry) => entry.isIntersecting)) return;
                if (loadingRef.current) return;
                loadingRef.current = true;
                onLoadMore();
                // 等这次加载完成后再允许触发下一次
                window.setTimeout(() => {
                    loadingRef.current = false;
                }, 600);
            },
            { root: root ?? null, rootMargin: '240px' },
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [isEnd, status, onLoadMore, data.length]);

    const handlePlay = useCallback(
        (item: BiliCardItem) => {
            if (!data.length) return;
            void trackPlayer.playMusicWithReplaceQueue(data, { startItem: item });
        },
        [data],
    );

    const handleContextMenu = useCallback((e: MouseEvent, item: BiliCardItem) => {
        e.preventDefault();
        showContextMenu('MusicItemMenu', { x: e.clientX, y: e.clientY }, { musicItems: item });
    }, []);

    return (
        <>
            <StatusPlaceholder
                status={status}
                isEmpty={status === RequestStatus.Done && data.length === 0}
                emptyTitle={t('bili_hot.empty')}
                errorTitle={t('bili_hot.load_failed')}
                onRetry={onRetry}
            />
            {data.length > 0 && (
                <BiliCardGrid items={data} onPlay={handlePlay} onContextMenu={handleContextMenu} />
            )}
            {data.length > 0 && (
                <div className="p-search__bili-footer" ref={sentinelRef}>
                    {status === RequestStatus.Pending
                        ? t('bili_hot.loading')
                        : isEnd
                          ? t('bili_hot.no_more')
                          : t('bili_hot.load_more')}
                </div>
            )}
        </>
    );
}

export function MusicResult({ pluginHash }: MusicResultProps) {
    const results = useAtomValue(searchResultsAtom);
    const type: SearchMediaType = 'music';
    const record = results[type][pluginHash];
    const { search, loadMore } = useSearch();

    const data = record?.data ?? [];
    const status = record?.status ?? RequestStatus.Idle;
    const isEnd = record?.isEnd ?? false;

    const handleRetry = useCallback(() => {
        if (record?.query) {
            search(record.query, type, pluginHash);
        }
    }, [search, record?.query, pluginHash]);

    const handleLoadMore = useCallback(() => {
        loadMore(type, pluginHash);
    }, [loadMore, pluginHash]);

    const plugin = pluginManager.getPluginByHash(pluginHash);
    if (plugin && BILI_PLUGIN_PLATFORMS.has(plugin.platform)) {
        return (
            <BiliMusicResult
                data={data as BiliCardItem[]}
                status={status}
                isEnd={isEnd}
                onRetry={handleRetry}
                onLoadMore={handleLoadMore}
            />
        );
    }

    return (
        <SongTable
            data={data}
            requestStatus={status}
            statusColumn={(item) => (
                <>
                    <FavoriteButton musicItem={item} size="sm" />
                    <DownloadButton musicItem={item} size="sm" />
                </>
            )}
            doubleClickBehavior="normal"
            onRowContextMenu={({ selectedItems }, e) => {
                showContextMenu(
                    'MusicItemMenu',
                    {
                        x: e.clientX,
                        y: e.clientY,
                    },
                    {
                        musicItems: selectedItems as IMusic.IMusicItem[],
                    },
                );
            }}
            onRetry={handleRetry}
            enableLoadMore={!isEnd && status !== RequestStatus.Idle}
            loadMoreStatus={status === RequestStatus.Done ? RequestStatus.Idle : status}
            onLoadMore={handleLoadMore}
            onLoadMoreRetry={handleLoadMore}
        />
    );
}
