/**
 * 首页「排行榜」Tab：把插件的榜单列表做成 MusicLake 那种大卡片（封面图 + 序号 + 名称 + 描述）
 * 榜单本身没有封面字段：取该榜单首页第一首的封面，卡片背景与详情页头部都用它
 * 点按进上游已有的榜单详情页（item 带上 artwork，详情页头部才有图）
 */
import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';
import {
    Pressable,
    StyleSheet,
    Text as RNText,
    View,
} from 'react-native';

import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Image } from '@/components/ui/Image';
import { Loading } from '@/components/ui/Loading';
import { layout, radius, space } from '@/design';
import { useT } from '@/i18n';
import { stash } from '@/infra/stash';
import { firstNonBlank } from '@/utils/text';

import {
    flattenTopLists,
    useBiliPlugin,
    useTopListCovers,
    useTopListGroups,
} from '../lib/useBiliSource';
import { MILKY_GREEN } from '../palette';

/** 卡片高度（dp）：够放两行文字，又不至于让四个榜单占满一屏 */
const CARD_HEIGHT = 96;

export function TopListTab() {
    const t = useT();
    const navigation = useNavigation();
    const plugin = useBiliPlugin();
    const { data, isLoading, isError, refetch } = useTopListGroups(plugin);
    const items = useMemo(() => flattenTopLists(data), [data]);
    const covers = useTopListCovers(plugin, items);

    if (isLoading) {
        return <Loading variant="fullscreen" />;
    }
    if (isError) {
        return (
            <ContentUnavailable
                icon="triangle-alert"
                title={t('topList.loadError')}
                action={{ label: t('common.retry'), onPress: () => refetch() }}
                style={styles.fill}
            />
        );
    }
    if (items.length === 0) {
        return (
            <ContentUnavailable
                icon="list-music"
                title={t('topList.empty')}
                style={styles.fill}
            />
        );
    }
    return (
        <View style={styles.list}>
            {items.map((item, index) => {
                const artwork = covers[index]?.data?.musicList?.[0]?.artwork;
                const title = firstNonBlank(item.title) ?? t('media.unknownTitle');
                const description = firstNonBlank(item.description);
                return (
                    <Pressable
                        key={String(item.id ?? index)}
                        onPress={() => {
                            // 榜单 DTO 存 stash、只传 ticket；补上 artwork，详情页头部才有封面
                            const ticket = stash(
                                artwork ? { ...item, artwork } : item,
                            );
                            navigation.navigate('TopListDetail', { ticket });
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={title}
                        style={({ pressed }) => [
                            styles.card,
                            { opacity: pressed ? 0.85 : 1 },
                        ]}
                    >
                        {artwork ? (
                            <Image
                                source={artwork}
                                style={StyleSheet.absoluteFill}
                            />
                        ) : null}
                        <View style={styles.scrim} />
                        <RNText
                            allowFontScaling={false}
                            style={[styles.rank, { color: MILKY_GREEN.accent }]}
                        >
                            {index + 1}
                        </RNText>
                        <View style={styles.texts}>
                            <RNText
                                allowFontScaling={false}
                                numberOfLines={1}
                                style={[
                                    styles.title,
                                    { color: MILKY_GREEN.onBrand },
                                ]}
                            >
                                {title}
                            </RNText>
                            {description ? (
                                <RNText
                                    allowFontScaling={false}
                                    numberOfLines={1}
                                    style={[
                                        styles.desc,
                                        { color: MILKY_GREEN.onBrand },
                                    ]}
                                >
                                    {description}
                                </RNText>
                            ) : null}
                        </View>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    fill: {
        paddingVertical: space['3xl'],
    },
    list: {
        gap: space.md,
        paddingHorizontal: layout.screenGutter,
    },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.lg,
        height: CARD_HEIGHT,
        paddingHorizontal: space.lg,
        borderRadius: radius.lg,
        backgroundColor: MILKY_GREEN.brand,
        overflow: 'hidden',
    },
    /** 图上压一层暗底，文字才读得清 */
    scrim: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.42)',
    },
    rank: {
        minWidth: 28,
        textAlign: 'center',
        fontSize: 18,
        fontWeight: '700',
    },
    texts: {
        flex: 1,
        gap: space.xs,
    },
    title: {
        fontSize: 15,
        fontWeight: '600',
    },
    desc: {
        fontSize: 13,
        opacity: 0.85,
    },
});
