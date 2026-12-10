import { useState, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, Check, RotateCcw } from 'lucide-react';
import Modal from '@renderer/mainWindow/components/ui/Modal';
import { Input } from '@renderer/mainWindow/components/ui/Input';
import { Button } from '@renderer/mainWindow/components/ui/Button';
import { ScrollArea } from '@renderer/mainWindow/components/ui/ScrollArea';
import { StatusPlaceholder } from '@renderer/mainWindow/components/ui/StatusPlaceholder';
import { showToast } from '@renderer/mainWindow/components/ui/Toast';
import trackPlayer from '@renderer/mainWindow/core/trackPlayer';
import { useCurrentMusic } from '@renderer/mainWindow/core/trackPlayer/hooks';
import playlistManager from '@infra/playlist/renderer';
import pluginManager from '@infra/pluginManager/renderer';
import { isSameMedia } from '@common/mediaKey';
import { RequestStatus } from '@common/constant';
import './index.scss';

/** 提供 B 站音源的插件名 */
const BILI_PLUGIN_PLATFORM = 'PlaylistOut→B站';

interface BiliCandidate {
    bvid: string;
    aid?: number | null;
    title: string;
    author: string;
    duration: number;
    pic?: string;
    url: string;
}

interface BiliVideoOverride {
    bvid: string;
    cid?: number;
    videoTitle?: string;
    pageTitle?: string;
    duration?: number;
    pic?: string;
    /** 第一次指定前的原始展示资料，用于「恢复自动匹配」 */
    original?: { title?: string; artwork?: string; album?: string };
}

interface BiliSourcePickerModalProps {
    close: () => void;
    musicItem: IMusic.IMusicItem;
    /** 打开菜单时所在的歌单 ID；有值时把新的标题 / 封面写回歌单 */
    sheetId?: string;
}

/** 调用插件的自定义方法（不在标准协议内，单独放宽类型） */
type CustomPluginCall = (params: {
    platform: string;
    method: string;
    args: unknown[];
}) => Promise<unknown>;
const callPlugin = pluginManager.callPluginMethod as unknown as CustomPluginCall;

function formatDuration(seconds: number): string {
    const total = Math.max(0, Math.round(seconds || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/** 换视频后，之前选的分P就失效了 */
function stripPart(item: IMusic.IMusicItem): IMusic.IMusicItem {
    const next = { ...item } as IMusic.IMusicItem & {
        _biliPart?: unknown;
        _biliPartBase?: unknown;
    };
    delete next._biliPart;
    delete next._biliPartBase;
    return next;
}

/** 用所选视频的标题 / 封面替换歌曲的展示资料 */
function applyVideoInfo(
    item: IMusic.IMusicItem,
    entry: BiliVideoOverride | null,
): IMusic.IMusicItem {
    if (!entry || !entry.videoTitle) return item;
    return stripPart({
        ...item,
        title: entry.videoTitle,
        album: entry.pageTitle ? `${entry.videoTitle} · ${entry.pageTitle}` : entry.videoTitle,
        artwork: entry.pic || item.artwork,
    });
}

/** 用记录下来的原始资料还原歌曲展示 */
function restoreOriginalInfo(
    item: IMusic.IMusicItem,
    entry: BiliVideoOverride | null,
): IMusic.IMusicItem {
    const original = entry?.original;
    if (!original) return item;
    return stripPart({
        ...item,
        title: original.title || item.title,
        album: original.album || item.album,
        artwork: original.artwork || item.artwork,
    });
}

/**
 * BiliSourcePickerModal — 选择 B 站音源
 *
 * 通过 showModal('BiliSourcePickerModal', { musicItem }) 打开。
 * 搜索 B 站候选视频并指定给这首歌；正在播放该歌时立即重新播放以应用新音源。
 */
export default function BiliSourcePickerModal({
    close,
    musicItem,
    sheetId,
}: BiliSourcePickerModalProps) {
    const { t } = useTranslation();
    const currentMusic = useCurrentMusic();

    const defaultQuery = `${musicItem.title ?? ''}${musicItem.artist ? ` ${musicItem.artist}` : ''}`.trim();
    const [query, setQuery] = useState(defaultQuery);
    const [candidates, setCandidates] = useState<BiliCandidate[]>([]);
    const [status, setStatus] = useState(RequestStatus.Idle);
    const [current, setCurrent] = useState<BiliVideoOverride | null>(null);
    const [saving, setSaving] = useState(false);

    const searchIdRef = useRef(0);

    const doSearch = useCallback(
        async (searchQuery: string) => {
            if (!searchQuery.trim()) return;
            const searchId = ++searchIdRef.current;
            setStatus(RequestStatus.Pending);
            try {
                const result = (await callPlugin({
                    platform: BILI_PLUGIN_PLATFORM,
                    method: 'searchCandidates',
                    args: [{ title: searchQuery.trim(), artist: musicItem.artist ?? '' }],
                })) as BiliCandidate[] | undefined;
                if (searchIdRef.current !== searchId) return;
                setCandidates(Array.isArray(result) ? result : []);
                setStatus(RequestStatus.Done);
            } catch {
                if (searchIdRef.current !== searchId) return;
                setCandidates([]);
                setStatus(RequestStatus.Error);
            }
        },
        [musicItem.artist],
    );

    // 打开时读取当前指定，并自动搜索一次
    const initRef = useRef(false);
    useEffect(() => {
        if (initRef.current) return;
        initRef.current = true;
        callPlugin({
            platform: BILI_PLUGIN_PLATFORM,
            method: 'getVideoOverride',
            args: [
                {
                    title: musicItem.title,
                    artist: musicItem.artist,
                    platform: musicItem.platform,
                    id: String(musicItem.id),
                },
            ],
        })
            .then((result) => setCurrent((result as BiliVideoOverride | null) ?? null))
            .catch(() => setCurrent(null));
        if (defaultQuery) void doSearch(defaultQuery);
    }, [defaultQuery, doSearch, musicItem.title, musicItem.artist]);

    const handleUse = useCallback(
        async (candidate: BiliCandidate) => {
            if (saving) return;
            setSaving(true);
            try {
                const entry = (await callPlugin({
                    platform: BILI_PLUGIN_PLATFORM,
                    method: 'setVideoOverride',
                    args: [
                        {
                            title: musicItem.title,
                            artist: musicItem.artist,
                            platform: musicItem.platform,
                            id: String(musicItem.id),
                            bvid: candidate.bvid,
                            duration: musicItem.duration,
                            originalTitle: musicItem.title,
                            originalArtwork: musicItem.artwork,
                            originalAlbum: musicItem.album,
                        },
                    ],
                })) as BiliVideoOverride | null;
                setCurrent(entry ?? null);

                // 歌单里的标题 / 封面换成所选视频的
                const updated = applyVideoInfo(musicItem, entry);
                if (sheetId) {
                    await playlistManager.addMusicToPlaylist([updated], sheetId);
                }
                // 播放队列里同一首歌的资料同步更新；正在播放时原地重新取源并刷新显示
                trackPlayer.updateQueueItem(updated);
                if (currentMusic && isSameMedia(currentMusic, musicItem)) {
                    await trackPlayer.refreshCurrentMusic(updated);
                }
                showToast(t('media.bili_source_saved'), { type: 'success' });
                close();
            } catch {
                showToast(t('media.bili_source_failed'), { type: 'error' });
            } finally {
                setSaving(false);
            }
        },
        [saving, musicItem, sheetId, currentMusic, close, t],
    );

    const handleReset = useCallback(async () => {
        if (saving) return;
        setSaving(true);
        try {
            await callPlugin({
                platform: BILI_PLUGIN_PLATFORM,
                method: 'clearVideoOverride',
                args: [
                    {
                        title: musicItem.title,
                        artist: musicItem.artist,
                        platform: musicItem.platform,
                        id: String(musicItem.id),
                    },
                ],
            });
            const restored = restoreOriginalInfo(musicItem, current);
            setCurrent(null);
            if (sheetId) {
                await playlistManager.addMusicToPlaylist([restored], sheetId);
            }
            trackPlayer.updateQueueItem(restored);
            if (currentMusic && isSameMedia(currentMusic, musicItem)) {
                await trackPlayer.refreshCurrentMusic(restored);
            }
            showToast(t('media.bili_source_reset_done'), { type: 'success' });
        } catch {
            showToast(t('media.bili_source_failed'), { type: 'error' });
        } finally {
            setSaving(false);
        }
    }, [saving, musicItem, current, sheetId, currentMusic, t]);

    return (
        <Modal open onClose={close} title={t('media.choose_bili_source')} size="lg">
            <div className="b-bili-source-modal">
                <div className="b-bili-source-modal__search-bar">
                    <Input
                        prefix={<Search size={16} />}
                        placeholder={t('media.bili_source_placeholder')}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') void doSearch(query);
                        }}
                        allowClear
                        onClear={() => setQuery('')}
                        autoFocus
                    />
                </div>

                {current && (
                    <div className="b-bili-source-modal__current">
                        <span className="b-bili-source-modal__current-label">
                            {t('media.bili_source_current')}
                        </span>
                        <span className="b-bili-source-modal__current-title">
                            {current.videoTitle || current.bvid}
                        </span>
                        <Button
                            variant="ghost"
                            size="sm"
                            icon={<RotateCcw size={14} />}
                            disabled={saving}
                            onClick={handleReset}
                        >
                            {t('media.bili_source_reset')}
                        </Button>
                    </div>
                )}

                <ScrollArea className="b-bili-source-modal__results">
                    <StatusPlaceholder
                        status={status}
                        isEmpty={status === RequestStatus.Done && candidates.length === 0}
                        emptyTitle={t('media.bili_source_empty')}
                        errorTitle={t('media.bili_source_failed')}
                        onRetry={() => void doSearch(query)}
                    />
                    {status === RequestStatus.Done &&
                        candidates.map((candidate) => {
                            const isCurrent = current?.bvid === candidate.bvid;
                            return (
                                <div key={candidate.bvid} className="b-bili-source-modal__item">
                                    <div className="b-bili-source-modal__item-info">
                                        <div className="b-bili-source-modal__item-title">
                                            {candidate.title}
                                        </div>
                                        <div className="b-bili-source-modal__item-meta">
                                            {candidate.author} · {formatDuration(candidate.duration)} ·{' '}
                                            {candidate.bvid}
                                        </div>
                                    </div>
                                    <Button
                                        variant={isCurrent ? 'primary' : 'secondary'}
                                        size="sm"
                                        icon={isCurrent ? <Check size={14} /> : undefined}
                                        disabled={saving}
                                        onClick={() => void handleUse(candidate)}
                                    >
                                        {isCurrent
                                            ? t('media.bili_source_current')
                                            : t('media.bili_source_use')}
                                    </Button>
                                </div>
                            );
                        })}
                </ScrollArea>
            </div>
        </Modal>
    );
}
