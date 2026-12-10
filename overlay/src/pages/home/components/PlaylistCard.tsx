/**
 * 「我的歌单」卡片：标题行（新建 / 更多）+ 圆形封面歌单行
 * 布局参考 MusicLake：卡片内每行 = 圆形封面 + 名称 + 首数 + 右箭头
 */
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ListItem } from '@/components/ui/ListItem';
import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import { layout, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import type { LocalPlaylist } from '@/core/playlist';

const COVER_SIZE = 44;

function PlaylistRow({
    item,
    onPress,
}: {
    item: LocalPlaylist;
    onPress: () => void;
}) {
    const t = useT();
    const isFavorite = item.kind === 'favorite';
    const title = isFavorite
        ? t('media.favoritePlaylist')
        : item.title.trim() || t('media.unknownTitle');
    const subtitle = t('media.songCount', { count: item.musicCount });
    return (
        <ListItem
            onPress={onPress}
            accessibilityLabel={`${title}，${subtitle}`}
            leading={
                <MediaCover
                    source={item.artwork}
                    fallbackIcon={isFavorite ? 'heart' : 'list-music'}
                    size={COVER_SIZE}
                    round
                />
            }
            title={
                <Text size="md" numberOfLines={1}>
                    {title}
                </Text>
            }
            subtitle={
                <Text size="sm" color="textSecondary" numberOfLines={1}>
                    {subtitle}
                </Text>
            }
            trailing={
                <Icon name="chevron-right" size="md" color="textSecondary" />
            }
            trailingInline
        />
    );
}

export function PlaylistCard({
    items,
    onPressItem,
    onCreate,
    onMore,
}: {
    items: readonly LocalPlaylist[];
    onPressItem: (item: LocalPlaylist) => void;
    onCreate: () => void;
    onMore: () => void;
}) {
    const t = useT();
    const colors = useColors();
    return (
        <View
            style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
        >
            <View style={styles.head}>
                <Text size="md" weight="bold">
                    {t('home.playlists.local')}
                </Text>
                <View style={styles.actions}>
                    <IconButton
                        icon="plus"
                        compact
                        accessibilityLabel={t('home.a11y.createPlaylist')}
                        onPress={onCreate}
                    />
                    <IconButton
                        icon="ellipsis-vertical"
                        compact
                        accessibilityLabel={t('common.more')}
                        onPress={onMore}
                    />
                </View>
            </View>
            {items.length === 0 ? (
                <Text
                    size="sm"
                    color="textSecondary"
                    style={styles.empty}
                >
                    {t('home.playlists.empty')}
                </Text>
            ) : (
                items.map(item => (
                    <PlaylistRow
                        key={item.id}
                        item={item}
                        onPress={() => onPressItem(item)}
                    />
                ))
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        marginHorizontal: layout.screenGutter,
        borderRadius: radius.lg,
        borderWidth: 1,
        overflow: 'hidden',
        paddingBottom: space.xs,
    },
    head: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingLeft: space.md,
        paddingRight: space.xs,
        paddingTop: space.sm,
    },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    empty: {
        paddingHorizontal: space.md,
        paddingVertical: space.lg,
    },
});
