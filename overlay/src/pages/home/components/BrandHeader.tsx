/**
 * 首页品牌头：奶绿底 AppBar（菜单 + 标题 + 搜索）+ Tab 栏（我的 / 收藏）
 * 布局参考 MusicLake：品牌色通栏头、Tab 选中项加粗带下划线；抽屉仍是原来的抽屉
 *
 * 品牌底上的文字不走设计系统 Text（它的颜色只认语义 token，而品牌底是自定义色），
 * 这里用 RN Text 显式着色；其余页面文字仍用语义 token
 */
import { DrawerActions, useNavigation } from '@react-navigation/native';
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/ui/IconButton';
import { layout, space } from '@/design';
import { useT } from '@/i18n';

import { MILKY_GREEN } from '../palette';

export type HomeTab = 'local' | 'discover' | 'topList' | 'starred';

/** 品牌底上的文字样式（不跟随系统字号缩放，与设计系统 Text 一致） */
const TITLE_TEXT = {
    fontSize: 20,
    fontWeight: '700',
} as const;
const TAB_TEXT = {
    fontSize: 15,
} as const;

export function BrandHeader({
    tab,
    onTab,
}: {
    tab: HomeTab;
    onTab: (tab: HomeTab) => void;
}) {
    const t = useT();
    const navigation = useNavigation();
    const insets = useSafeAreaInsets();
    const tabs: { key: HomeTab; label: string }[] = [
        { key: 'local', label: t('home.playlists.local') },
        // 「发现」上游没有对应文案 key，按需求直接用中文，不新增三语言 key
        { key: 'discover', label: '发现' },
        { key: 'topList', label: t('topList.title') },
        { key: 'starred', label: t('home.playlists.starred') },
    ];
    return (
        <View
            style={[
                styles.container,
                {
                    paddingTop: insets.top,
                    backgroundColor: MILKY_GREEN.brand,
                },
            ]}
        >
            <View style={styles.row}>
                <IconButton
                    icon="menu"
                    tone={MILKY_GREEN.onBrand}
                    accessibilityLabel={t('home.a11y.openDrawer')}
                    onPress={() =>
                        navigation.dispatch(DrawerActions.openDrawer())
                    }
                />
                <RNText
                    allowFontScaling={false}
                    numberOfLines={1}
                    style={[
                        styles.title,
                        TITLE_TEXT,
                        { color: MILKY_GREEN.onBrand },
                    ]}
                >
                    MusicFree
                </RNText>
                <IconButton
                    icon="search"
                    tone={MILKY_GREEN.onBrand}
                    accessibilityLabel={t('home.searchPrompt')}
                    onPress={() => navigation.navigate('SearchPage')}
                />
            </View>
            <View style={styles.tabs}>
                {tabs.map(item => {
                    const active = item.key === tab;
                    return (
                        <Pressable
                            key={item.key}
                            onPress={() => onTab(item.key)}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: active }}
                            accessibilityLabel={item.label}
                            style={styles.tab}
                        >
                            <RNText
                                allowFontScaling={false}
                                style={[
                                    TAB_TEXT,
                                    {
                                        color: active
                                            ? MILKY_GREEN.onBrand
                                            : MILKY_GREEN.onBrandMuted,
                                        fontWeight: active ? '700' : '400',
                                    },
                                ]}
                            >
                                {item.label}
                            </RNText>
                            <View
                                style={[
                                    styles.indicator,
                                    {
                                        backgroundColor: active
                                            ? MILKY_GREEN.accent
                                            : 'transparent',
                                    },
                                ]}
                            />
                        </Pressable>
                    );
                })}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        paddingBottom: space.xs,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        height: layout.appBarHeight,
        paddingHorizontal: space.sm,
    },
    title: {
        flex: 1,
        marginLeft: space.sm,
    },
    tabs: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xl,
        paddingHorizontal: layout.screenGutter,
    },
    tab: {
        alignItems: 'center',
        paddingVertical: space.sm,
        gap: space.xs,
    },
    indicator: {
        height: 3,
        width: '100%',
        borderRadius: 2,
    },
});
