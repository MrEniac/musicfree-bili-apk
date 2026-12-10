/**
 * 首页「发现」Tab：轮播 Banner（热门曲目封面）+ 三个圆形入口 + 热门曲目圆形封面横滑
 * 数据来自插件已有的 B站 榜单接口（getTopLists → getTopListDetail 第一页）
 */
import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';
import {
    Pressable,
    ScrollView,
    StyleSheet,
    Text as RNText,
    View,
} from 'react-native';

import { Icon } from '@/components/ui/Icon';
import { Loading } from '@/components/ui/Loading';
import { MediaCover } from '@/components/ui/MediaCover';
import { Text } from '@/components/ui/Text';
import { player } from '@/core/player';
import { layout, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

import {
    flattenTopLists,
    useBiliPlugin,
    useTopListGroups,
    useTopListSongs,
} from '../lib/useBiliSource';
import { MILKY_GREEN } from '../palette';

import type { IconName } from '@/components/ui/icons.generated';
import type { MusicItem } from '@/types';

const BANNER_WIDTH = 260;
const BANNER_HEIGHT = 132;
const HOT_SIZE = 64;

/** 三个圆形入口：榜单 / 推荐歌单 / 搜索（都是上游已有页面） */
function QuickEntries() {
    const t = useT();
    const navigation = useNavigation();
    const entries: { key: string; label: string; icon: IconName; go: () => void }[] =
        [
            {
                key: 'topList',
                label: t('topList.title'),
                icon: 'trophy',
                go: () => navigation.navigate('TopList'),
            },
            {
                key: 'recommend',
                label: t('recommendPlaylists.title'),
                icon: 'flame',
                go: () => navigation.navigate('RecommendPlaylists'),
            },
            {
                key: 'search',
                label: t('home.searchPrompt'),
                icon: 'search',
                go: () => navigation.navigate('SearchPage'),
            },
        ];
    return (
        <View style={styles.entries}>
            {entries.map(entry => (
                <Pressable
                    key={entry.key}
                    onPress={entry.go}
                    accessibilityRole="button"
                    accessibilityLabel={entry.label}
                    style={styles.entry}
                >
                    <View
                        style={[
                            styles.entryWell,
                            { backgroundColor: MILKY_GREEN.iconWell },
                        ]}
                    >
                        <Icon
                            name={entry.icon}
                            size="md"
                            color={MILKY_GREEN.onAccent}
                        />
                    </View>
                    <Text size="sm" color="textSecondary" numberOfLines={1}>
                        {entry.label}
                    </Text>
                </Pressable>
            ))}
        </View>
    );
}

export function DiscoverTab() {
    const t = useT();
    const colors = useColors();
    const plugin = useBiliPlugin();
    const { data: groups } = useTopListGroups(plugin);
    const first = useMemo(() => flattenTopLists(groups)[0], [groups]);
    const { data: detail, isLoading } = useTopListSongs(plugin, first);
    const songs = useMemo(() => detail?.musicList ?? [], [detail]);

    const play = (item: MusicItem) => {
        player.replaceQueueAndPlay(item, songs).catch(() => {});
    };

    if (isLoading && songs.length === 0) {
        return <Loading variant="fullscreen" />;
    }

    return (
        <View style={styles.page}>
            <QuickEntries />
            {songs.length > 0 ? (
                <>
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.bannerRow}
                    >
                        {songs.slice(0, 5).map((item, index) => (
                            <Pressable
                                key={`${item.id}-${index}`}
                                onPress={() => play(item)}
                                accessibilityRole="button"
                                accessibilityLabel={item.title}
                                style={styles.banner}
                            >
                                <MediaCover
                                    source={item.artwork}
                                    fallbackIcon="disc-3"
                                    size={BANNER_WIDTH}
                                    radius={radius.lg}
                                />
                                <View
                                    style={[
                                        styles.bannerCaption,
                                        { backgroundColor: colors.mask },
                                    ]}
                                >
                                    <RNText
                                        allowFontScaling={false}
                                        numberOfLines={1}
                                        style={[
                                            styles.bannerText,
                                            { color: MILKY_GREEN.onBrand },
                                        ]}
                                    >
                                        {item.title}
                                    </RNText>
                                </View>
                            </Pressable>
                        ))}
                    </ScrollView>
                    <View style={styles.sectionHead}>
                        <Text size="md" weight="bold">
                            {t('topList.title')}
                        </Text>
                    </View>
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.hotRow}
                    >
                        {songs.slice(0, 12).map((item, index) => (
                            <Pressable
                                key={`${item.id}-${index}`}
                                onPress={() => play(item)}
                                accessibilityRole="button"
                                accessibilityLabel={item.title}
                                style={styles.hot}
                            >
                                <MediaCover
                                    source={item.artwork}
                                    fallbackIcon="disc-3"
                                    size={HOT_SIZE}
                                    round
                                />
                                <Text
                                    size="xs"
                                    color="textSecondary"
                                    numberOfLines={1}
                                    style={styles.hotLabel}
                                >
                                    {item.title}
                                </Text>
                            </Pressable>
                        ))}
                    </ScrollView>
                </>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    page: {
        gap: space.lg,
        paddingHorizontal: layout.screenGutter,
    },
    entries: {
        flexDirection: 'row',
        justifyContent: 'space-around',
    },
    entry: {
        alignItems: 'center',
        gap: space.sm,
        width: 96,
    },
    entryWell: {
        width: 48,
        height: 48,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
    },
    bannerRow: {
        gap: space.md,
    },
    banner: {
        width: BANNER_WIDTH,
        height: BANNER_HEIGHT,
        borderRadius: radius.lg,
        overflow: 'hidden',
    },
    bannerCaption: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: space.sm,
        paddingVertical: space.xs,
    },
    bannerText: {
        fontSize: 13,
    },
    sectionHead: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    hotRow: {
        gap: space.md,
    },
    hot: {
        width: HOT_SIZE + 8,
        alignItems: 'center',
        gap: space.xs,
    },
    hotLabel: {
        textAlign: 'center',
    },
});
