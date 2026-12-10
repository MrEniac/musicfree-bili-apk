/**
 * BiliCard — B 站视频卡片（封面 + 播放量 / 时长浮层 + 悬停播放按钮 + 标题 + UP 主）
 *
 * 「B站热歌」页与搜索页的 B 站结果共用。
 */

import { type MouseEvent } from 'react';
import { Play, Music2, User } from 'lucide-react';
import './index.scss';

export interface BiliCardItem extends IMusic.IMusicItem {
    /** 播放量 */
    playCount?: number;
    /** UP 主 mid */
    authorMid?: number;
    /** 发布日期（YYYY-MM-DD） */
    date?: string;
}

/** 播放量格式化：1.2万 / 3.4亿 */
export function formatBiliCount(count?: number): string {
    if (!count || count <= 0) return '';
    if (count >= 100000000) return `${(count / 100000000).toFixed(1)}亿`;
    if (count >= 10000) return `${(count / 10000).toFixed(1)}万`;
    return String(count);
}

/** 秒 → m:ss */
export function formatBiliDuration(seconds?: number): string {
    if (!seconds || seconds <= 0) return '';
    const total = Math.round(seconds);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export interface BiliCardProps {
    item: BiliCardItem;
    /** 方形封面（新歌速递用） */
    square?: boolean;
    /** 自定义播放量文案，不传则用 playCount */
    viewsText?: string;
    onPlay: (item: BiliCardItem) => void;
    onContextMenu: (e: MouseEvent, item: BiliCardItem) => void;
}

export function BiliCard({ item, square, viewsText, onPlay, onContextMenu }: BiliCardProps) {
    const views = viewsText ?? formatBiliCount(item.playCount);
    const duration = formatBiliDuration(item.duration);

    return (
        <div
            className="b-bili-card"
            role="button"
            tabIndex={0}
            onClick={() => onPlay(item)}
            onKeyDown={(e) => {
                if (e.key === 'Enter') onPlay(item);
            }}
            onContextMenu={(e) => onContextMenu(e, item)}
        >
            <div className={`b-bili-card__cover${square ? ' b-bili-card__cover--square' : ''}`}>
                {item.artwork ? (
                    <img
                        className="b-bili-card__cover-img"
                        src={item.artwork}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                    />
                ) : (
                    <div className="b-bili-card__cover-placeholder">
                        <Music2 size={28} />
                    </div>
                )}
                {(views || duration) && (
                    <div className="b-bili-card__cover-meta">
                        <span className="b-bili-card__cover-views">{views}</span>
                        <span className="b-bili-card__cover-duration">{duration}</span>
                    </div>
                )}
                <div className="b-bili-card__cover-play" aria-hidden="true">
                    <Play size={20} fill="currentColor" />
                </div>
            </div>
            <div className="b-bili-card__title">{item.title}</div>
            <div className="b-bili-card__author">
                <User size={12} />
                <span>
                    {item.artist}
                    {item.date ? ` · ${item.date}` : ''}
                </span>
            </div>
        </div>
    );
}

export interface BiliCardGridProps {
    items: BiliCardItem[];
    square?: boolean;
    /** 按条目生成播放量文案 */
    viewsText?: (item: BiliCardItem) => string | undefined;
    onPlay: (item: BiliCardItem) => void;
    onContextMenu: (e: MouseEvent, item: BiliCardItem) => void;
}

/** 响应式卡片网格 */
export function BiliCardGrid({ items, square, viewsText, onPlay, onContextMenu }: BiliCardGridProps) {
    return (
        <div className={`b-bili-card-grid${square ? ' b-bili-card-grid--square' : ''}`}>
            {items.map((item) => (
                <BiliCard
                    key={`${item.id}-${item.bvid ?? ''}`}
                    item={item}
                    square={square}
                    viewsText={viewsText?.(item)}
                    onPlay={onPlay}
                    onContextMenu={onContextMenu}
                />
            ))}
        </div>
    );
}
