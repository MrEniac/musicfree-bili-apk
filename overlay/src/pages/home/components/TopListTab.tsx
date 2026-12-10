/**
 * 首页「排行榜」Tab：把插件的榜单列表做成 MusicLake 那种大卡片（序号 + 名称 + 描述）
 * 榜单本身没有封面，用品牌深绿做底、奶绿做序号；点按进上游已有的榜单详情页
 */
import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native';

import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import { Loading } from '@/components/ui/Loading';
import { layout, radius, space } from '@/design';
import { useT } from '@/i18n';
import { stash } from '@/infra/stash';
import { firstNonBlank } from '@/utils/text';

import { flattenTopLists, useBiliPlugin, useTopListGroups } from '../lib/useBiliSource';
import { MILKY_GREEN } from '../palette';

export function TopListTab() {
    const t = useT();
    const navigation = useNavigation();
    const plugin = useBiliPlugin();
    const { data, isLoading, isError, refetch } = useTopListGroups(plugin);
    const items = useMemo(() => flattenTopLists(data), [data]);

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
            {items.map((item, index) => (
                <Pressable
                    key={String(item.id ?? index)}
                    onPress={() => {
                        // 榜单 DTO 存 stash、只传 ticket（同上游榜单页）
                        const ticket = stash(item);
                        navigation.navigate('TopListDetail', { ticket });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={firstNonBlank(item.title) ?? ''}
                    style={({ pressed }) => [
                        styles.card,
                        { opacity: pressed ? 0.85 : 1 },
                    ]}
                >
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
                            style={[styles.title, { color: MILKY_GREEN.onBrand }]}
                        >
                            {firstNonBlank(item.title) ?? t('media.unknownTitle')}
                        </RNText>
                        {firstNonBlank(item.description) ? (
                            <RNText
                                allowFontScaling={false}
                                numberOfLines={1}
                                style={[
                                    styles.desc,
                                    { color: MILKY_GREEN.onBrandMuted },
                                ]}
                            >
                                {firstNonBlank(item.description)}
                            </RNText>
                        ) : null}
                    </View>
                </Pressable>
            ))}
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
        paddingHorizontal: space.lg,
        paddingVertical: space.lg,
        borderRadius: radius.lg,
        backgroundColor: MILKY_GREEN.brand,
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
        fontWeight: '500',
    },
    desc: {
        fontSize: 13,
    },
});
