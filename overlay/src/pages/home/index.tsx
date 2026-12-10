/**
 * 首页（MusicLake 布局）：奶绿品牌头（AppBar + Tab）→ 「我的」两张卡片（入口行 / 我的歌单）/「收藏」列表
 * 抽屉仍在 app/navigation/HomeDrawer 外包；底部 MusicBar 常驻
 */
import { useNavigation } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { Screen } from '@/components/layout/Screen';
import { showToast } from '@/components/overlay';
import { ContentUnavailable } from '@/components/ui/ContentUnavailable';
import {
    LOCAL_PLAYLIST_TITLE_MAX_LENGTH,
    playlist,
    useLocalPlaylists,
    useStarredPlaylists,
} from '@/core/playlist';
import { space } from '@/design';
import { useT } from '@/i18n';
import { stash } from '@/infra/stash';
import { mediaKey } from '@/utils/media';
import { MediaRow } from '@/widgets/MediaRow';
import { MusicBar } from '@/widgets/MusicBar';
import { showActionSheetPanel } from '@/widgets/overlays/ActionSheetPanel';
import { promptImportMediaFromPlugins } from '@/widgets/overlays/importMedia';
import { showTextPromptPanel } from '@/widgets/overlays/TextPromptPanel';

import { BrandHeader, type HomeTab } from './components/BrandHeader';
import { DiscoverTab } from './components/DiscoverTab';
import { EntryRows } from './components/EntryRows';
import { HomeBottomInset } from './components/HomeBottomInset';
import { PlaylistCard } from './components/PlaylistCard';
import { TopListTab } from './components/TopListTab';

export default function HomeScreen() {
    const t = useT();
    const navigation = useNavigation();
    const [tab, setTab] = useState<HomeTab>('local');
    const local = useLocalPlaylists();
    const starred = useStarredPlaylists();
    // 「我喜欢」已经在入口行里单独列出，歌单卡片只放用户自建歌单
    const userPlaylists = local.filter(item => item.kind === 'user');

    // 新建本地歌单：输入名 → createLocalPlaylist；失败留面板重试
    const createPlaylist = useCallback(() => {
        showTextPromptPanel<string>({
            title: t('home.playlists.createPlaylist'),
            placeholder: t('home.playlists.playlistName'),
            maxLength: LOCAL_PLAYLIST_TITLE_MAX_LENGTH,
            onSubmit: async name => {
                try {
                    const id = await playlist.createLocalPlaylist({
                        title: name.trim(),
                    });
                    return { ok: true, result: id };
                } catch {
                    showToast(t('feedback.operationFailed'), { type: 'error' });
                    return { ok: false };
                }
            },
        });
    }, [t]);

    // ⋮ 菜单：批量管理（进歌单管理页，带当前 tab）+ 导入
    const openOverflowMenu = useCallback(() => {
        showActionSheetPanel({
            items: [
                {
                    icon: 'list-checks',
                    label: t('home.playlists.batchManage'),
                    onPress: () =>
                        navigation.navigate('PlaylistEditor', {
                            // 歌单管理页只认 本地 / 收藏 两个 tab，其余 tab 落到本地
                            tab: tab === 'starred' ? 'starred' : 'local',
                        }),
                },
                {
                    icon: 'import',
                    label: t('importMedia.music'),
                    separatorBefore: true,
                    onPress: () => promptImportMediaFromPlugins('music'),
                },
                {
                    icon: 'import',
                    label: t('importMedia.playlist'),
                    onPress: () => promptImportMediaFromPlugins('playlist'),
                },
            ],
        });
    }, [t, tab, navigation]);

    return (
        <Screen edges={[]}>
            <BrandHeader tab={tab} onTab={setTab} />
            <ScrollView
                style={styles.list}
                contentContainerStyle={styles.content}
                showsVerticalScrollIndicator={false}
            >
                {tab === 'local' ? (
                    <>
                        <EntryRows />
                        <PlaylistCard
                            items={userPlaylists}
                            onPressItem={item =>
                                navigation.navigate('PlaylistDetail', {
                                    id: item.id,
                                })
                            }
                            onCreate={createPlaylist}
                            onMore={openOverflowMenu}
                        />
                    </>
                ) : tab === 'discover' ? (
                    <DiscoverTab />
                ) : tab === 'topList' ? (
                    <TopListTab />
                ) : starred.length === 0 ? (
                    <ContentUnavailable
                        icon="list-music"
                        title={t('home.playlists.empty')}
                        style={styles.empty}
                    />
                ) : (
                    starred.map(item => (
                        <MediaRow
                            key={mediaKey(item)}
                            type="playlist"
                            item={item}
                            onPress={() => {
                                // 收藏（远程）歌单 → 插件详情页：DTO 存 stash、只传 ticket
                                const ticket = stash(item);
                                navigation.navigate('PluginPlaylistDetail', {
                                    ticket,
                                });
                            }}
                        />
                    ))
                )}
                <HomeBottomInset />
            </ScrollView>
            <MusicBar />
        </Screen>
    );
}

const styles = StyleSheet.create({
    list: {
        flex: 1,
    },
    content: {
        paddingTop: space.lg,
        paddingBottom: space.xl,
        gap: space.lg,
    },
    empty: {
        paddingVertical: space['3xl'],
    },
});
