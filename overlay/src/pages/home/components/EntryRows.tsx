/**
 * 首页「我的」入口卡片：本地歌曲 / 播放历史 / 我的收藏 / 我的下载
 * 布局参考 MusicLake：每行 = 圆形图标槽 + 名称 + 数量 + 圆形播放键（整行点按进对应页）
 * 数据全部走 core 的响应式 hook；播放键把该集合整张换成播放队列
 */
import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { isDownloadSupported, useDownloadedList } from '@/core/download';
import { useHistory } from '@/core/history';
import { useLocalMusicList } from '@/core/localMusic';
import { player } from '@/core/player';
import { FAVORITE_PLAYLIST_ID, playlist } from '@/core/playlist';
import { layout, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import { ENTRY_TINTS, MILKY_GREEN } from '../palette';

import type { IconName } from '@/components/ui/icons.generated';
import type { MusicItem } from '@/types';

interface EntryRow {
    key: string;
    label: string;
    icon: IconName;
    tint: string;
    items: readonly MusicItem[];
    onPress: () => void;
}

export function EntryRows() {
    const t = useT();
    const colors = useColors();
    const navigation = useNavigation();
    const local = useLocalMusicList();
    const history = useHistory();
    const downloaded = useDownloadedList();
    // 收藏没有现成 hook：订阅 core 的变更通知自行同步
    const [favorites, setFavorites] = useState<readonly MusicItem[]>(() =>
        playlist.getFavoriteMusic(),
    );
    useEffect(
        () =>
            playlist.subscribeFavoriteChange(() =>
                setFavorites(playlist.getFavoriteMusic()),
            ),
        [],
    );

    const rows: EntryRow[] = [];
    if (Platform.OS === 'android') {
        rows.push({
            key: 'localMusic',
            label: t('localMusic.title'),
            icon: 'folder-open',
            tint: ENTRY_TINTS.local,
            items: local,
            onPress: () => navigation.navigate('LocalMusic'),
        });
    }
    rows.push({
        key: 'history',
        label: t('history.title'),
        icon: 'history',
        tint: ENTRY_TINTS.history,
        items: history,
        onPress: () => navigation.navigate('History'),
    });
    rows.push({
        key: 'favorite',
        label: t('media.favoritePlaylist'),
        icon: 'heart',
        tint: ENTRY_TINTS.favorite,
        items: favorites,
        onPress: () =>
            navigation.navigate('PlaylistDetail', { id: FAVORITE_PLAYLIST_ID }),
    });
    if (isDownloadSupported) {
        rows.push({
            key: 'download',
            label: t('downloadManager.title'),
            icon: 'download',
            tint: ENTRY_TINTS.download,
            // 已下载条目存的是深冻结快照，取回播放只需按 MusicItem 读
            items: downloaded.map(entry => entry.item as unknown as MusicItem),
            onPress: () => navigation.navigate('DownloadManager'),
        });
    }

    return (
        <View
            style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
        >
            {rows.map((row, index) => (
                <View
                    key={row.key}
                    style={[
                        styles.row,
                        index > 0
                            ? { borderTopColor: colors.border, borderTopWidth: 1 }
                            : null,
                    ]}
                >
                    <Pressable
                        onPress={row.onPress}
                        accessibilityRole="button"
                        accessibilityLabel={`${row.label}，${t(
                            'media.songCount',
                            { count: row.items.length },
                        )}`}
                        style={styles.main}
                    >
                        <View
                            style={[
                                styles.well,
                                { backgroundColor: MILKY_GREEN.iconWell },
                            ]}
                        >
                            <Icon name={row.icon} size="md" color={row.tint} />
                        </View>
                        <Text size="md" numberOfLines={1} style={styles.label}>
                            {row.label}
                        </Text>
                        <Text size="sm" color="textSecondary">
                            {t('media.songCount', { count: row.items.length })}
                        </Text>
                    </Pressable>
                    <Pressable
                        onPress={() => {
                            const [first] = row.items;
                            if (first) {
                                // 整张集合替换播放队列，从第一首开始播
                                player
                                    .replaceQueueAndPlay(first, row.items)
                                    .catch(() => {});
                            }
                        }}
                        disabled={row.items.length === 0}
                        accessibilityRole="button"
                        accessibilityLabel={t('playAllBar.playAll')}
                        accessibilityState={{ disabled: row.items.length === 0 }}
                        style={[
                            styles.play,
                            {
                                backgroundColor: MILKY_GREEN.brand,
                                opacity: row.items.length === 0 ? 0.4 : 1,
                            },
                        ]}
                    >
                        <Icon name="play" size={16} color={MILKY_GREEN.onBrand} />
                    </Pressable>
                </View>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        marginHorizontal: layout.screenGutter,
        borderRadius: radius.lg,
        borderWidth: 1,
        overflow: 'hidden',
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        gap: space.sm,
    },
    main: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: layout.hitTarget,
    },
    well: {
        width: 36,
        height: 36,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
    },
    label: {
        flex: 1,
    },
    play: {
        width: 32,
        height: 32,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
