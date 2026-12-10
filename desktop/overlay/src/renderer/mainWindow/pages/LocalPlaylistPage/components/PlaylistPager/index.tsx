import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../../components/ui/Button';
import './index.scss';

export interface PlaylistPagerProps {
    /** 当前页码，从 1 开始 */
    page: number;
    /** 总页数 */
    totalPages: number;
    /** 页码变更回调 */
    onChange: (page: number) => void;
}

/**
 * PlaylistPager — 歌单分页控件
 *
 * 只有一页时不渲染。上一页 / 下一页为次要按钮，中间显示「第 N / M 页」。
 */
export function PlaylistPager({ page, totalPages, onChange }: PlaylistPagerProps) {
    const { t } = useTranslation();

    if (totalPages <= 1) return null;

    return (
        <div className="playlist-pager">
            <Button
                variant="secondary"
                size="sm"
                icon={<ChevronLeft size={16} />}
                disabled={page <= 1}
                onClick={() => onChange(page - 1)}
            >
                {t('playlist.prev_page')}
            </Button>
            <span className="playlist-pager__indicator">
                {t('playlist.page_indicator', { page, total: totalPages })}
            </span>
            <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => onChange(page + 1)}
            >
                {t('playlist.next_page')}
                <ChevronRight size={16} aria-hidden="true" />
            </Button>
        </div>
    );
}

export default PlaylistPager;
