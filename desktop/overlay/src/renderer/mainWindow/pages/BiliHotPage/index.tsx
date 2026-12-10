/**
 * BiliHotPage — B 站热歌页
 *
 * 路由: /bili-hot
 *
 * 参考 biu 的「音乐推荐」页：标签（音乐 / 鬼畜 / 流行）+ 全部播放 + 卡片网格；
 * 「流行」页顶部额外展示「新歌速递」。
 * 数据来自「PlaylistOut→B站」插件的 getBiliHot / getBiliNewMusic。
 */

import { useState, useCallback, useEffect, useRef, useMemo, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Play, ChevronLeft, ChevronRight, Music2 } from 'lucide-react';
import { RequestStatus } from '@common/constant';
import pluginManager from '@infra/pluginManager/renderer';
import trackPlayer from '@renderer/mainWindow/core/trackPlayer';
import { TabBar } from '../../components/ui/TabBar';
import { Button } from '../../components/ui/Button';
import { StatusPlaceholder } from '../../components/ui/StatusPlaceholder';
import { showContextMenu } from '../../components/ui/ContextMenu/contextMenuManager';
import {
    BiliCardGrid,
    formatBiliCount,
    type BiliCardItem,
} from '../../components/business/BiliCard';
import './index.scss';

/** 提供 B 站数据的插件名 */
const BILI_PLUGIN_PLATFORM = 'PlaylistOut→B站';

type TabKey = 'music' | 'guichu' | 'pop';

/** 带分P选择的条目（选过分P后由弹窗写回） */
type HotItem = BiliCardItem & { _biliPart?: { cid: number } };

/** 调用插件的自定义方法（不在标准协议内，单独放宽类型） */
type CustomPluginCall = (params: {
    platform: string;
    method: string;
    args: unknown[];
}) => Promise<unknown>;
const callPlugin = pluginManager.callPluginMethod as unknown as CustomPluginCall;

/** 新歌速递每页条数（两行） */
const NEW_MUSIC_PAGE_SIZE = 12;

export default function BiliHotPage() {
    const { t } = useTranslation();

    const [tab, setTab] = useState<TabKey>('music');
    const [items, setItems] = useState<HotItem[]>([]);
    const [status, setStatus] = useState(RequestStatus.Idle);
    const [hasMore, setHasMore] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);

    const [newMusic, setNewMusic] = useState<HotItem[]>([]);
    const [newStatus, setNewStatus] = useState(RequestStatus.Idle);
    const [newPage, setNewPage] = useState(1);

    const pageRef = useRef(1);
    const reqIdRef = useRef(0);
    const sentinelRef = useRef<HTMLDivElement | null>(null);

    const tabItems = useMemo(
        () => [
            { key: 'music', label: t('bili_hot.tab_music') },
            { key: 'guichu', label: t('bili_hot.tab_guichu') },
            { key: 'pop', label: t('bili_hot.tab_pop') },
        ],
        [t],
    );

    /** 拉取一页推荐流；append=false 时替换列表 */
    const fetchPage = useCallback(
        async (pn: number, append: boolean) => {
            const reqId = ++reqIdRef.current;
            if (!append) setStatus(RequestStatus.Pending);
            try {
                const res = (await callPlugin({
                    platform: BILI_PLUGIN_PLATFORM,
                    method: 'getBiliHot',
                    args: [{ tab, page: pn }],
                })) as { list?: BiliCardItem[]; isEnd?: boolean } | null;
                if (reqIdRef.current !== reqId) return;
                const list = res?.list ?? [];
                setItems((prev) => (append ? [...prev, ...list] : list));
                setHasMore(!res?.isEnd && list.length > 0);
                setStatus(RequestStatus.Done);
            } catch {
                if (reqIdRef.current !== reqId) return;
                if (!append) setStatus(RequestStatus.Error);
            } finally {
                if (reqIdRef.current === reqId) setLoadingMore(false);
            }
        },
        [tab],
    );

    // 切换标签：回到第一页重新拉取
    useEffect(() => {
        pageRef.current = 1;
        setItems([]);
        setHasMore(false);
        void fetchPage(1, false);
    }, [fetchPage]);

    // 「流行」页拉一次新歌速递
    useEffect(() => {
        if (tab !== 'pop') return;
        let cancelled = false;
        setNewStatus(RequestStatus.Pending);
        callPlugin({ platform: BILI_PLUGIN_PLATFORM, method: 'getBiliNewMusic', args: [] })
            .then((res) => {
                if (cancelled) return;
                const list = (res as { list?: BiliCardItem[] } | null)?.list ?? [];
                setNewMusic(list);
                setNewPage(1);
                setNewStatus(RequestStatus.Done);
            })
            .catch(() => {
                if (!cancelled) setNewStatus(RequestStatus.Error);
            });
        return () => {
            cancelled = true;
        };
    }, [tab]);

    // 滚动到底部自动加载更多
    useEffect(() => {
        const el = sentinelRef.current;
        if (!el || !hasMore || loadingMore || status !== RequestStatus.Done) return;
        const root = document.querySelector<HTMLElement>('.l-app-shell__content');
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((entry) => entry.isIntersecting)) return;
                setLoadingMore(true);
                pageRef.current += 1;
                void fetchPage(pageRef.current, true);
            },
            { root: root ?? null, rootMargin: '240px' },
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [hasMore, loadingMore, status, fetchPage]);

    const handlePlay = useCallback(
        (item: HotItem) => {
            if (!items.length) return;
            void trackPlayer.playMusicWithReplaceQueue(items, { startItem: item });
        },
        [items],
    );

    const handlePlaySingle = useCallback((item: HotItem) => {
        void trackPlayer.playMusic(item);
    }, []);

    const handlePlayAll = useCallback(() => {
        if (!items.length) return;
        void trackPlayer.playMusicWithReplaceQueue(items);
    }, [items]);

    const handleContextMenu = useCallback((e: MouseEvent, item: HotItem) => {
        e.preventDefault();
        showContextMenu('MusicItemMenu', { x: e.clientX, y: e.clientY }, { musicItems: item });
    }, []);

    const newTotalPages = Math.max(1, Math.ceil(newMusic.length / NEW_MUSIC_PAGE_SIZE));
    const newPageItems = newMusic.slice(
        (newPage - 1) * NEW_MUSIC_PAGE_SIZE,
        newPage * NEW_MUSIC_PAGE_SIZE,
    );

    return (
        <div className="p-bili-hot">
            <div className="p-bili-hot__header">
                <TabBar items={tabItems} activeKey={tab} onChange={(key) => setTab(key as TabKey)} />
                <Button
                    variant="primary"
                    size="md"
                    icon={<Play size={16} fill="currentColor" />}
                    disabled={items.length === 0}
                    onClick={handlePlayAll}
                >
                    {t('bili_hot.play_all')}
                </Button>
            </div>

            {tab === 'pop' && (
                <section className="p-bili-hot__new">
                    <div className="p-bili-hot__new-header">
                        <Music2 size={18} className="p-bili-hot__new-icon" />
                        <h2 className="p-bili-hot__new-title">{t('bili_hot.new_music')}</h2>
                        {newStatus === RequestStatus.Done && newTotalPages > 1 && (
                            <div className="p-bili-hot__new-pager">
                                <Button
                                    variant="ghost"
                                    size="sq"
                                    icon={<ChevronLeft size={16} />}
                                    disabled={newPage <= 1}
                                    onClick={() => setNewPage((p) => Math.max(1, p - 1))}
                                />
                                <span className="p-bili-hot__new-page">
                                    {newPage} / {newTotalPages}
                                </span>
                                <Button
                                    variant="ghost"
                                    size="sq"
                                    icon={<ChevronRight size={16} />}
                                    disabled={newPage >= newTotalPages}
                                    onClick={() => setNewPage((p) => Math.min(newTotalPages, p + 1))}
                                />
                            </div>
                        )}
                    </div>
                    {newStatus === RequestStatus.Pending ? (
                        <StatusPlaceholder status={RequestStatus.Pending} />
                    ) : newStatus === RequestStatus.Error || newPageItems.length === 0 ? (
                        <StatusPlaceholder
                            status={RequestStatus.Done}
                            isEmpty
                            emptyTitle={t('bili_hot.empty')}
                        />
                    ) : (
                        <BiliCardGrid
                            items={newPageItems}
                            square
                            viewsText={(item) =>
                                item.playCount
                                    ? t('bili_hot.play_count', {
                                          count: formatBiliCount(item.playCount),
                                      })
                                    : undefined
                            }
                            onPlay={handlePlaySingle}
                            onContextMenu={handleContextMenu}
                        />
                    )}
                </section>
            )}

            <StatusPlaceholder
                status={status}
                isEmpty={status === RequestStatus.Done && items.length === 0}
                emptyTitle={t('bili_hot.empty')}
                errorTitle={t('bili_hot.load_failed')}
                onRetry={() => void fetchPage(1, false)}
            />

            {items.length > 0 && (
                <BiliCardGrid
                    items={items}
                    onPlay={handlePlay}
                    onContextMenu={handleContextMenu}
                />
            )}

            {items.length > 0 && (
                <div className="p-bili-hot__footer" ref={sentinelRef}>
                    {loadingMore
                        ? t('bili_hot.loading')
                        : hasMore
                          ? t('bili_hot.load_more')
                          : t('bili_hot.no_more')}
                </div>
            )}
        </div>
    );
}
